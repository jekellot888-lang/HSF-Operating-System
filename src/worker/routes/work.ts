import { Hono } from 'hono';
import { TASK_CATEGORIES } from '../../shared/rules';
import { Input, activityStmt, assertAssignable, auditStmt, fail, newId, notifyStmt, nowIso, today, usersWith, type Ctx, type Env, type Vars } from '../core';
import { changedGuard, runGuarded } from './opportunities';

export const work = new Hono<{ Bindings: Env; Variables: Vars }>();

type Row = Record<string, unknown> & { id: string; company_id: string };
const STATUSES = ['open', 'waiting', 'blocked', 'closed'] as const;
const PRIORITIES = ['routine', 'watch', 'critical'] as const;

// ───────────── tasks / action register ─────────────
work.post('/tasks', async (c) => {
  const a = c.get('access'), db = c.env.DB, input = await Input.from(c);
  const companyId = input.id('companyId', { required: true })!;
  a.requireVisible('task.view', companyId);
  a.require('task.create', companyId);
  const t = {
    id: newId(), company_id: companyId, title: input.text('title', { required: true, max: 240 }), description: input.text('description', { max: 4000 }),
    category: input.oneOf('category', TASK_CATEGORIES, 'Task'), counterpart: input.text('counterpart', { max: 160 }),
    related_type: input.text('relatedType', { max: 40 }), related_id: input.text('relatedId', { max: 64 }),
    owner_user_id: input.id('ownerUserId'), priority: input.oneOf('priority', PRIORITIES, 'watch'), status: input.oneOf('status', ['open', 'waiting', 'blocked'] as const, 'open'),
    opened_on: today(), due_on: input.date('dueOn'), created_by: a.user.id,
  };
  await assertAssignable(c, t.owner_user_id, companyId);
  const note = input.text('note', { max: 2000 });
  await db.batch([
    db.prepare(`INSERT INTO tasks (${Object.keys(t).join(', ')}) VALUES (${Object.keys(t).map(() => '?').join(', ')})`).bind(...Object.values(t)),
    ...(t.owner_user_id ? [db.prepare(`INSERT INTO task_assignments (id, task_id, user_id, role, assigned_by) VALUES (?,?,?,'owner',?)`).bind(newId(), t.id, t.owner_user_id, a.user.id)] : []),
    ...(t.owner_user_id && t.owner_user_id !== a.user.id ? [notifyStmt(c, { userId: t.owner_user_id, companyId, kind: 'task.assigned', title: `Assigned to you: ${t.title}`, relatedType: 'task', relatedId: t.id })] : []),
    ...(note ? [db.prepare(`INSERT INTO comments (id, company_id, entity_type, entity_id, author_user_id, author_label, body, on_date) VALUES (?,?,'task',?,?,?,?,?)`).bind(newId(), companyId, t.id, a.user.id, a.user.shortName, note, today())] : []),
    auditStmt(c, { action: 'task.create', entityType: 'task', entityId: t.id, companyId, after: t }),
    activityStmt(c, { companyId, summary: `opened: ${t.title}`, entityType: 'task', entityId: t.id, kind: 'upd' }),
  ]);
  return c.json({ id: t.id }, 201);
});

work.patch('/tasks/:id', async (c) => {
  const a = c.get('access'), db = c.env.DB, input = await Input.from(c);
  const task = await db.prepare(`SELECT * FROM tasks WHERE id = ?`).bind(c.req.param('id')).first<Row & { version: number; owner_user_id: string | null; status: string; title: string }>();
  a.requireVisible('task.view', task?.company_id);
  a.require('task.edit', task!.company_id);
  // General staff may update only the work assigned to them.
  if (!a.can('task.create', task!.company_id)) {
    const mine = await db.prepare(`SELECT 1 FROM task_assignments WHERE task_id = ? AND user_id = ? AND unassigned_at IS NULL`).bind(task!.id, a.user.id).first();
    if (!mine && task!.owner_user_id !== a.user.id) fail(403, 'not_assigned', 'You can update only the tasks assigned to you.');
    if (input.has('ownerUserId')) fail(403, 'forbidden', 'Your role cannot reassign tasks.');
  }
  const version = input.int('version', { required: true })!;
  const f: Record<string, unknown> = {};
  if (input.has('title')) f.title = input.text('title', { required: true, max: 240 });
  if (input.has('category')) f.category = input.oneOf('category', TASK_CATEGORIES);
  if (input.has('counterpart')) f.counterpart = input.text('counterpart', { max: 160 });
  if (input.has('ownerUserId')) { f.owner_user_id = input.id('ownerUserId'); f.owner_label = ''; }
  if (input.has('dueOn')) f.due_on = input.date('dueOn');
  if (input.has('status')) f.status = input.oneOf('status', STATUSES);
  if (input.has('priority')) f.priority = input.oneOf('priority', PRIORITIES);
  const note = input.text('note', { max: 2000 });
  if (!Object.keys(f).length && !note) fail(422, 'nothing_to_change', 'Nothing to update.');
  if ('owner_user_id' in f) await assertAssignable(c, f.owner_user_id as string | null, task!.company_id);
  if (f.status === 'closed' && task!.status !== 'closed') f.closed_on = today();
  if (f.status && f.status !== 'closed') f.closed_on = null;

  const stmts: D1PreparedStatement[] = [];
  const reassigned = 'owner_user_id' in f && f.owner_user_id !== task!.owner_user_id;
  if (reassigned) {
    stmts.push(db.prepare(`UPDATE task_assignments SET unassigned_at = ? WHERE task_id = ? AND role = 'owner' AND unassigned_at IS NULL`).bind(nowIso(), task!.id));
    if (f.owner_user_id) {
      stmts.push(db.prepare(`INSERT INTO task_assignments (id, task_id, user_id, role, assigned_by) VALUES (?,?,?,'owner',?)`).bind(newId(), task!.id, f.owner_user_id, a.user.id));
      if (f.owner_user_id !== a.user.id) stmts.push(notifyStmt(c, { userId: f.owner_user_id as string, companyId: task!.company_id, kind: 'task.assigned', title: `Assigned to you: ${task!.title}`, relatedType: 'task', relatedId: task!.id }));
    }
  }
  const body = note || (f.status && f.status !== task!.status ? `Status: ${f.status}` : reassigned ? 'Owner changed' : '');
  if (body) stmts.push(db.prepare(`INSERT INTO comments (id, company_id, entity_type, entity_id, author_user_id, author_label, body, on_date) VALUES (?,?,'task',?,?,?,?,?)`).bind(newId(), task!.company_id, task!.id, a.user.id, a.user.shortName, body, today()));
  const sets = Object.keys(f).map((k) => `${k} = ?, `).join('');
  await runGuarded(c, [
    db.prepare(`UPDATE tasks SET ${sets}version = version + 1, updated_at = ? WHERE id = ? AND version = ?`).bind(...Object.values(f), nowIso(), task!.id, version),
    changedGuard(c),
    ...stmts,
    auditStmt(c, { action: 'task.update', entityType: 'task', entityId: task!.id, companyId: task!.company_id, before: Object.fromEntries(Object.keys(f).map((k) => [k, task![k]])), after: { ...f, note: note || undefined } }),
    activityStmt(c, { companyId: task!.company_id, summary: `${f.status === 'closed' ? 'closed' : 'updated'}: ${task!.title}`, entityType: 'task', entityId: task!.id, kind: 'upd' }),
  ]);
  return c.json({ ok: true, version: version + 1 });
});

// ───────────── approvals ─────────────
const DECISION_TYPES = ['bid_no_bid', 'proposal_submission', 'budget', 'expenditure', 'contract_change', 'milestone', 'operational'] as const;

work.post('/approvals', async (c) => {
  const a = c.get('access'), db = c.env.DB, input = await Input.from(c);
  const companyId = input.id('companyId', { required: true })!;
  a.requireVisible('approval.view', companyId);
  a.require('approval.request', companyId);
  const r = {
    id: newId(), company_id: companyId, title: input.text('title', { required: true, max: 240 }), decision_type: input.oneOf('decisionType', DECISION_TYPES, 'operational'),
    supporting_info: input.text('supportingInfo', { max: 4000 }), related_type: input.text('relatedType', { max: 40 }), related_id: input.text('relatedId', { max: 64 }),
    requester_user_id: a.user.id, status: 'submitted', raised_on: today(), due_on: input.date('dueOn'), submitted_at: nowIso(),
  };
  if (r.related_type || r.related_id) {
    if (r.related_type !== 'opportunity' || !r.related_id) fail(422, 'invalid_link', 'Choose an opportunity.');
    a.requireVisible('opportunity.view', companyId);
    const match = await db.prepare("SELECT 1 FROM opportunities WHERE id=? AND company_id=? AND discovery_status='active'").bind(r.related_id,companyId).first();
    if (!match) fail(404,'not_found','Opportunity unavailable for this company.');
  }
  const deciders = (await usersWith(c, 'approval.decide', companyId)).filter((u) => u !== a.user.id);
  await db.batch([
    db.prepare(`INSERT INTO approvals (${Object.keys(r).join(', ')}) VALUES (${Object.keys(r).map(() => '?').join(', ')})`).bind(...Object.values(r)),
    ...deciders.map((userId) => notifyStmt(c, { userId, companyId, kind: 'approval.requested', title: `Decision needed: ${r.title}`, relatedType: 'approval', relatedId: r.id })),
    auditStmt(c, { action: 'approval.submit', entityType: 'approval', entityId: r.id, companyId, after: r }),
    activityStmt(c, { companyId, summary: `asked for a decision: ${r.title}`, entityType: 'approval', entityId: r.id, kind: 'upd' }),
  ]);
  return c.json({ id: r.id }, 201);
});

/** Final decision. Applied exactly once: a retry with the same key returns the stored result, anything else is refused. */
work.post('/approvals/:id/decision', async (c) => {
  const a = c.get('access'), db = c.env.DB, input = await Input.from(c);
  const apr = await db.prepare(`SELECT * FROM approvals WHERE id = ?`).bind(c.req.param('id')).first<Row & { status: string; idempotency_key: string | null; title: string; requester_user_id: string | null }>();
  a.requireVisible('approval.view', apr?.company_id);
  a.require('approval.decide', apr!.company_id);
  const decision = input.oneOf('decision', ['approved', 'rejected', 'returned'] as const);
  const comment = input.text('comment', { max: 2000 });
  const key = input.text('idempotencyKey', { required: true, max: 80 });
  if (apr!.idempotency_key === key) return c.json({ ok: true, status: apr!.status, replayed: true });
  if (!['submitted', 'under_review'].includes(apr!.status)) fail(409, 'already_decided', `This request was already ${apr!.status}.`);
  if (decision !== 'approved' && !comment) fail(422, 'comment_required', 'Give a reason when rejecting or returning a request.', { field: 'comment' });
  if (apr!.requester_user_id === a.user.id) fail(403, 'self_approval', 'You cannot decide your own request.');
  if(apr!.related_type==='watch' && decision==='approved'){
    const current=await db.prepare("SELECT r.confirmed_deadline,n.changed,n.deadline FROM watch_reviews r JOIN watch_notices n ON r.notice_id=n.id WHERE r.id=? AND r.approval_id=? AND r.status='submitted' AND r.updated>=n.changed").bind(apr!.related_id,apr!.id).first<{confirmed_deadline:string;deadline:string|null}>();
    if(!current||current.confirmed_deadline<today()||(current.deadline&&current.deadline!==current.confirmed_deadline))fail(409,'changed','The notice changed or closed. Return it for fresh review.');
  }
  const ts = nowIso();
  await runGuarded(c, [
    db.prepare(`UPDATE approvals SET status = ?, decision_comment = ?, decided_by = ?, decided_at = ?, idempotency_key = ? WHERE id = ? AND status IN ('submitted','under_review')`).bind(decision, comment, a.user.id, ts, key, apr!.id),
    changedGuard(c),
    ...(apr!.requester_user_id ? [notifyStmt(c, { userId: apr!.requester_user_id, companyId: apr!.company_id, kind: 'approval.decided', title: `${decision[0].toUpperCase() + decision.slice(1)}: ${apr!.title}`, body: comment, relatedType: 'approval', relatedId: apr!.id })] : []),
    auditStmt(c, { action: 'approval.decide', entityType: 'approval', entityId: apr!.id, companyId: apr!.company_id, before: { status: apr!.status }, after: { status: decision, decision_comment: comment }, reason: comment }),
    activityStmt(c, { companyId: apr!.company_id, summary: `${decision}: ${apr!.title}`, entityType: 'approval', entityId: apr!.id, kind: 'upd' }),
  ], 'This request has just been decided by someone else.');
  // Deliberately nothing else happens here: an approval never pays money or submits a bid by itself.
  return c.json({ ok: true, status: decision });
});

// ───────────── weekly updates ─────────────
work.post('/updates', async (c) => {
  const a = c.get('access'), input = await Input.from(c);
  const companyId = input.id('companyId', { required: true })!;
  a.requireVisible('update.view', companyId);
  a.require('update.submit', companyId);
  const u = {
    id: newId(), company_id: companyId, period_label: input.text('periodLabel', { required: true, max: 40 }), period_end: input.date('periodEnd', { required: true })!,
    author_user_id: a.user.id, author_label: a.user.name, progress: input.text('progress', { required: true, max: 4000 }), issues: input.text('issues', { max: 4000 }), next_steps: input.text('nextSteps', { max: 4000 }), source: 'form',
  };
  await c.env.DB.batch([
    c.env.DB.prepare(`INSERT INTO weekly_updates (${Object.keys(u).join(', ')}) VALUES (${Object.keys(u).map(() => '?').join(', ')})`).bind(...Object.values(u)),
    auditStmt(c, { action: 'update.submit', entityType: 'weekly_update', entityId: u.id, companyId, after: u }),
    activityStmt(c, { companyId, summary: `submitted the weekly update for ${u.period_label}`, entityType: 'weekly_update', entityId: u.id, kind: 'upd' }),
  ]);
  return c.json({ id: u.id }, 201);
});

// ───────────── executive requests (the "dossier") ─────────────
work.patch('/request-items/:id', async (c: Ctx) => {
  const a = c.get('access'), db = c.env.DB, input = await Input.from(c);
  const item = await db.prepare(`SELECT it.*, r.company_id, r.title AS request_title FROM executive_request_items it JOIN executive_requests r ON r.id = it.request_id WHERE it.id = ?`).bind(c.req.param('id')).first<Row & { request_id: string; counterpart: string }>();
  a.requireVisible('task.view', item?.company_id);
  a.require('task.create', item!.company_id);
  const f: Record<string, unknown> = {};
  for (const [key, col] of [['submission', 'submission'], ['currentStatus', 'current_status'], ['responses', 'responses'], ['outstanding', 'outstanding'], ['nextSteps', 'next_steps']] as const) if (input.has(key)) f[col] = input.text(key, { max: 2000 });
  if (input.has('ownerUserId')) { f.owner_user_id = input.id('ownerUserId'); await assertAssignable(c, f.owner_user_id as string | null, item!.company_id); }
  const stmts: D1PreparedStatement[] = [];
  if (Object.keys(f).length) stmts.push(db.prepare(`UPDATE executive_request_items SET ${Object.keys(f).map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`).bind(...Object.values(f), nowIso(), item!.id));
  if (input.has('answered')) stmts.push(db.prepare(`UPDATE executive_requests SET answered_at = ? WHERE id = ?`).bind(input.bool('answered') ? nowIso() : null, item!.request_id));
  if (!stmts.length) fail(422, 'nothing_to_change', 'Nothing to update.');
  await db.batch([...stmts,
    auditStmt(c, { action: 'request_item.update', entityType: 'request_item', entityId: item!.id, companyId: item!.company_id, before: Object.fromEntries(Object.keys(f).map((k) => [k, item![k]])), after: { ...f, answered: input.has('answered') ? input.bool('answered') : undefined } }),
    activityStmt(c, { companyId: item!.company_id, summary: `updated the ${item!.counterpart} dossier`, entityType: 'request_item', entityId: item!.id, kind: 'upd' }),
  ]);
  return c.json({ ok: true });
});

work.post('/notifications/read', async (c) => {
  await c.env.DB.prepare(`UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL`).bind(nowIso(), c.get('access').user.id).run();
  return c.json({ ok: true });
});
