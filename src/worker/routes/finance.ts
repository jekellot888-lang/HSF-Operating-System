import { Hono } from 'hono';
import { Input, activityStmt, assertAssignable, auditStmt, fail, newId, nowIso, type Env, type Vars } from '../core';
import { changedGuard, runGuarded } from './opportunities';

// Contracts and money. Rules that hold everywhere in this file:
//  · an expected instalment is never treated as cash: only a payment row with status 'confirmed' counts as received;
//  · a payment needs evidence (a bank or receipt reference) and a Finance confirmation;
//  · every change is audited with before and after values and, where it matters, a reason.

export const finance = new Hono<{ Bindings: Env; Variables: Vars }>();
type Row = Record<string, unknown> & { id: string; company_id: string };

finance.post('/contracts', async (c) => {
  const a = c.get('access'), db = c.env.DB, input = await Input.from(c);
  const companyId = input.id('companyId', { required: true })!;
  a.requireVisible('contract.view', companyId);
  a.require('contract.edit', companyId);
  const currency = input.currency();
  const value = input.money('valueMinor', currency);
  if (value !== null) a.require('finance.edit', companyId); // only Finance may enter the signed value
  const opportunityId = input.id('opportunityId');
  if (opportunityId) {
    const opp = await db.prepare(`SELECT company_id FROM opportunities WHERE id = ?`).bind(opportunityId).first<{ company_id: string }>();
    if (!opp || opp.company_id !== companyId) fail(422, 'invalid', 'That opportunity does not belong to this company.', { field: 'opportunityId' });
  }
  const ct = {
    id: newId(), company_id: companyId, opportunity_id: opportunityId, reference: input.text('reference', { max: 120 }), title: input.text('title', { required: true, max: 240 }),
    client_name: input.text('clientName', { required: true, max: 160 }), value_minor: value, currency, start_on: input.date('startOn'), end_on: input.date('endOn'),
    manager_user_id: input.id('managerUserId'), location: input.text('location', { max: 80 }), status: value === null ? 'draft' : 'active', created_by: a.user.id,
  };
  await assertAssignable(c, ct.manager_user_id, companyId);
  await db.batch([
    db.prepare(`INSERT INTO contracts (${Object.keys(ct).join(', ')}) VALUES (${Object.keys(ct).map(() => '?').join(', ')})`).bind(...Object.values(ct)),
    auditStmt(c, { action: 'contract.create', entityType: 'contract', entityId: ct.id, companyId, after: ct }),
    activityStmt(c, { companyId, summary: `recorded the contract ${ct.title}`, entityType: 'contract', entityId: ct.id, kind: 'fin' }),
  ]);
  return c.json({ id: ct.id }, 201);
});

finance.post('/contracts/:id/payments', async (c) => {
  const a = c.get('access'), db = c.env.DB, input = await Input.from(c);
  const ct = await db.prepare(`SELECT * FROM contracts WHERE id = ?`).bind(c.req.param('id')).first<Row & { currency: string; title: string; client_name: string }>();
  a.requireVisible('contract.view', ct?.company_id);
  a.require('finance.edit', ct!.company_id);
  const currency = input.currency();
  if (currency !== ct!.currency) fail(422, 'currency_mismatch', `This contract is in ${ct!.currency}. Record the payment in the same currency.`, { field: 'currency' });
  const p = {
    id: newId(), company_id: ct!.company_id, contract_id: ct!.id, amount_minor: input.money('amountMinor', currency, { required: true, positive: true })!, currency,
    received_on: input.date('receivedOn', { required: true })!, evidence_ref: input.text('evidenceRef', { required: true, max: 160 }), note: input.text('note', { max: 500 }), status: 'recorded', recorded_by: a.user.id,
  };
  await db.batch([
    db.prepare(`INSERT INTO payments (${Object.keys(p).join(', ')}) VALUES (${Object.keys(p).map(() => '?').join(', ')})`).bind(...Object.values(p)),
    auditStmt(c, { action: 'payment.record', entityType: 'payment', entityId: p.id, companyId: ct!.company_id, after: p }),
    // The feed says that a payment was recorded, never how much: amounts stay behind finance.view.
    activityStmt(c, { companyId: ct!.company_id, summary: `recorded a payment from ${ct!.client_name}, awaiting confirmation`, entityType: 'contract', entityId: ct!.id, kind: 'fin' }),
  ]);
  return c.json({ id: p.id, status: 'recorded' }, 201);
});

finance.post('/payments/:id/confirm', async (c) => {
  const a = c.get('access'), db = c.env.DB, input = await Input.from(c);
  const p = await db.prepare(`SELECT * FROM payments WHERE id = ?`).bind(c.req.param('id')).first<Row & { status: string; contract_id: string }>();
  a.requireVisible('finance.view', p?.company_id);
  a.require('finance.confirm', p!.company_id);
  const decision = input.oneOf('decision', ['confirmed', 'rejected'] as const, 'confirmed');
  const reason = input.text('reason', { max: 500 });
  if (decision === 'rejected' && !reason) fail(422, 'reason_required', 'Give a reason for rejecting the payment record.', { field: 'reason' });
  if (p!.status !== 'recorded') fail(409, 'already_decided', `This payment was already ${p!.status}.`);
  await runGuarded(c, [
    db.prepare(`UPDATE payments SET status = ?, confirmed_by = ?, confirmed_at = ?, note = CASE WHEN ? != '' THEN ? ELSE note END WHERE id = ? AND status = 'recorded'`).bind(decision, a.user.id, nowIso(), reason, reason, p!.id),
    changedGuard(c),
    auditStmt(c, { action: `payment.${decision === 'confirmed' ? 'confirm' : 'reject'}`, entityType: 'payment', entityId: p!.id, companyId: p!.company_id, before: { status: p!.status }, after: { status: decision }, reason }),
    activityStmt(c, { companyId: p!.company_id, summary: `${decision} a payment record`, entityType: 'contract', entityId: p!.contract_id, kind: 'fin' }),
  ], 'This payment record has already been decided.');
  return c.json({ ok: true, status: decision });
});

/** Obligations and expenditure: give each line a payee, an owner, a due date and a paid / unpaid status. */
finance.patch('/transactions/:id', async (c) => {
  const a = c.get('access'), db = c.env.DB, input = await Input.from(c);
  const t = await db.prepare(`SELECT * FROM financial_transactions WHERE id = ?`).bind(c.req.param('id')).first<Row & { status: string; description: string }>();
  a.requireVisible('finance.view', t?.company_id);
  a.require('finance.edit', t!.company_id);
  const f: Record<string, unknown> = {};
  if (input.has('payee')) f.payee = input.text('payee', { max: 160 });
  if (input.has('ownerUserId')) { f.owner_user_id = input.id('ownerUserId'); await assertAssignable(c, f.owner_user_id as string | null, t!.company_id); }
  if (input.has('dueOn')) f.due_on = input.date('dueOn');
  if (input.has('status')) f.status = input.oneOf('status', ['unpaid', 'paid', 'void'] as const);
  if (input.has('note')) f.note = input.text('note', { max: 500 });
  const reason = input.text('reason', { max: 500 });
  if (!Object.keys(f).length) fail(422, 'nothing_to_change', 'Nothing to update.');
  if (f.status && f.status !== t!.status && !reason) fail(422, 'reason_required', 'Give a reason or reference when changing the paid status.', { field: 'reason' });
  await db.batch([
    db.prepare(`UPDATE financial_transactions SET ${Object.keys(f).map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`).bind(...Object.values(f), nowIso(), t!.id),
    auditStmt(c, { action: 'transaction.update', entityType: 'financial_transaction', entityId: t!.id, companyId: t!.company_id, before: Object.fromEntries(Object.keys(f).map((k) => [k, t![k]])), after: f, reason }),
    activityStmt(c, { companyId: t!.company_id, summary: `updated an obligation line`, entityType: 'financial_transaction', entityId: t!.id, kind: 'fin' }),
  ]);
  return c.json({ ok: true });
});
