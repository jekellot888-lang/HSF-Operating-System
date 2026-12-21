import { Hono } from 'hono';
import { Input, activityStmt, assertAssignable, auditStmt, fail, newId, notifyStmt, nowIso, today, type Ctx, type Env, type Vars } from '../core';

// Deal tracking across the group. Anyone who can see a company's bids can see its deals; adding and editing
// follow the bid permissions, and whoever makes the Chairman's call can log a deal too (many deals start with him).
// The Chairman's call (take it on, hold, decline) needs approval.decide.

export const deals = new Hono<{ Bindings: Env; Variables: Vars }>();

export const DEAL_STAGES = ['new', 'talks', 'due_diligence', 'agreed', 'closed', 'dropped'] as const;
export const CALLS = ['waiting', 'taken', 'hold', 'declined'] as const;
const CALL_WORD: Record<(typeof CALLS)[number], string> = { waiting: 'put back to waiting', taken: 'took on', hold: 'put on hold', declined: 'declined' };

type Row = Record<string, unknown> & { id: string; company_id: string; title: string; owner_user_id: string | null };

deals.post('/deals', async (c: Ctx) => {
  const a = c.get('access'), db = c.env.DB, input = await Input.from(c);
  const companyId = input.id('companyId', { required: true })!;
  a.requireVisible('opportunity.view', companyId);
  if (!a.can('opportunity.create', companyId) && !a.can('approval.decide', companyId)) a.require('opportunity.create', companyId);
  const currency = input.currency();
  const d = {
    id: newId(), company_id: companyId, title: input.text('title', { required: true, max: 200 }),
    counterpart: input.text('counterpart', { max: 160 }), source: input.text('source', { max: 200 }),
    came_in_on: input.date('cameInOn') ?? today(), value_minor: input.money('value', currency, { positive: true }), currency,
    stage: input.oneOf('stage', DEAL_STAGES, 'new'), next_step: input.text('nextStep', { max: 400 }),
    owner_user_id: input.id('ownerUserId'), created_by: a.user.id,
  };
  await assertAssignable(c, d.owner_user_id, companyId);
  await db.batch([
    db.prepare(`INSERT INTO deals (${Object.keys(d).join(', ')}) VALUES (${Object.keys(d).map(() => '?').join(', ')})`).bind(...Object.values(d)),
    auditStmt(c, { action: 'deal.create', entityType: 'deal', entityId: d.id, companyId, after: d }),
    activityStmt(c, { companyId, summary: `logged a new deal: ${d.title}`, entityType: 'deal', entityId: d.id, kind: 'new' }),
  ]);
  return c.json({ id: d.id }, 201);
});

deals.patch('/deals/:id', async (c: Ctx) => {
  const a = c.get('access'), db = c.env.DB, input = await Input.from(c);
  const deal = await db.prepare(`SELECT * FROM deals WHERE id = ?`).bind(c.req.param('id')).first<Row>();
  a.requireVisible('opportunity.view', deal?.company_id);
  const d = deal!, f: Record<string, unknown> = {};

  const editing = ['title', 'counterpart', 'source', 'cameInOn', 'value', 'stage', 'nextStep', 'ownerUserId'].some((k) => input.has(k));
  if (editing) {
    a.require('opportunity.edit', d.company_id);
    if (input.has('title')) f.title = input.text('title', { required: true, max: 200 });
    if (input.has('counterpart')) f.counterpart = input.text('counterpart', { max: 160 });
    if (input.has('source')) f.source = input.text('source', { max: 200 });
    if (input.has('cameInOn')) f.came_in_on = input.date('cameInOn');
    if (input.has('value')) { const cur = input.currency(); f.currency = cur; f.value_minor = input.money('value', cur, { positive: true }); }
    if (input.has('stage')) f.stage = input.oneOf('stage', DEAL_STAGES);
    if (input.has('nextStep')) f.next_step = input.text('nextStep', { max: 400 });
    if (input.has('ownerUserId')) { f.owner_user_id = input.id('ownerUserId'); await assertAssignable(c, f.owner_user_id as string | null, d.company_id); }
  }
  const calling = input.has('call');
  if (calling) {
    a.require('approval.decide', d.company_id);
    f.chairman_call = input.oneOf('call', CALLS);
    f.chairman_note = input.text('callNote', { max: 1000 });
    f.called_on = f.chairman_call === 'waiting' ? null : today();
    f.called_by = f.chairman_call === 'waiting' ? null : a.user.id;
  }
  if (!Object.keys(f).length) fail(422, 'nothing_to_change', 'Nothing to update.');

  const owner = (f.owner_user_id as string | null | undefined) ?? d.owner_user_id;
  await db.batch([
    db.prepare(`UPDATE deals SET ${Object.keys(f).map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`).bind(...Object.values(f), nowIso(), d.id),
    auditStmt(c, { action: calling ? 'deal.call' : 'deal.update', entityType: 'deal', entityId: d.id, companyId: d.company_id, before: Object.fromEntries(Object.keys(f).map((k) => [k, d[k]])), after: f }),
    activityStmt(c, { companyId: d.company_id, summary: calling ? `${CALL_WORD[f.chairman_call as (typeof CALLS)[number]]} the deal: ${d.title}` : `updated the deal: ${d.title}`, entityType: 'deal', entityId: d.id, kind: calling ? 'dec' : 'upd' }),
    ...(calling && owner && owner !== a.user.id ? [notifyStmt(c, { userId: owner, companyId: d.company_id, kind: 'deal.call', title: `Chairman's call on ${d.title}: ${f.chairman_call === 'taken' ? 'taken on' : f.chairman_call}`, body: f.chairman_note as string, relatedType: 'deal', relatedId: d.id })] : []),
  ]);
  return c.json({ ok: true });
});
