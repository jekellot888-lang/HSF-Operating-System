import { Hono } from 'hono';
import { EVAL_STEPS, PROCUREMENT_TYPES, REQUIREMENT_STATUSES, STAGES, canTransition, isOutstanding, stageOf } from '../../shared/rules';
import { Input, activityStmt, assertAssignable, auditStmt, camel, fail, newId, notifyStmt, nowIso, today, usersWith, type Ctx, type Env, type Vars } from '../core';

export const opportunities = new Hono<{ Bindings: Env; Variables: Vars }>();

type Opp = Record<string, unknown> & { id: string; company_id: string; stage_id: string; version: number; title: string; owner_user_id: string | null };
const TYPES = Object.keys(PROCUREMENT_TYPES) as (keyof typeof PROCUREMENT_TYPES)[];

async function loadOpp(c: Ctx, id: string): Promise<Opp> {
  const row = await c.env.DB.prepare(`SELECT * FROM opportunities WHERE id = ?`).bind(id).first<Opp>();
  c.get('access').requireVisible('opportunity.view', row?.company_id);
  return row!;
}

/** Runs a write batch whose guard statements roll everything back when the record changed underneath us. */
export async function runGuarded(c: Ctx, stmts: D1PreparedStatement[], message = 'Someone else changed this record. Reload and try again.') {
  try {
    return await c.env.DB.batch([...stmts, c.env.DB.prepare(`DELETE FROM write_guards`)]);
  } catch (e) {
    if (String(e).includes('CHECK constraint failed')) fail(409, 'stale', message);
    throw e;
  }
}
/** Place directly after a conditional UPDATE: aborts the batch unless that UPDATE changed exactly one row. */
export const changedGuard = (c: Ctx) => c.env.DB.prepare(`INSERT INTO write_guards (ok) SELECT CASE WHEN changes() = 1 THEN 1 ELSE 0 END`);

function readFields(input: Input, partial: boolean) {
  const f: Record<string, unknown> = {};
  const set = (key: string, col: string, fn: () => unknown) => { if (!partial || input.has(key)) f[col] = fn(); };
  const currency = input.currency();
  set('title', 'title', () => input.text('title', { required: true, max: 240 }));
  set('entityName', 'entity_name', () => input.text('entityName', { required: true, max: 160 }));
  set('procurementRef', 'procurement_ref', () => input.text('procurementRef', { max: 120 }));
  set('estimatedValueMinor', 'estimated_value_minor', () => input.money('estimatedValueMinor', currency));
  if (!partial || input.has('currency')) f.currency = currency;
  set('source', 'source', () => input.text('source', { max: 200 }));
  set('sourceUrl', 'source_url', () => { const u = input.text('sourceUrl', { max: 500 }); if (u && !/^https:\/\//.test(u)) fail(422, 'invalid', 'sourceUrl must start with https://', { field: 'sourceUrl' }); return u; });
  set('publishedOn', 'published_on', () => input.date('publishedOn'));
  set('deadlineOn', 'deadline_on', () => input.date('deadlineOn'));
  set('prebidOn', 'prebid_on', () => input.date('prebidOn'));
  set('ownerUserId', 'owner_user_id', () => input.id('ownerUserId'));
  set('location', 'location', () => input.text('location', { max: 80 }));
  set('priority', 'priority', () => input.oneOf('priority', ['low', 'normal', 'high'] as const, 'normal'));
  set('procurementType', 'procurement_type', () => input.oneOf('procurementType', TYPES, 'supplies'));
  set('method', 'method', () => input.text('method', { max: 8 }) || 'UNK');
  set('funding', 'funding', () => input.text('funding', { max: 8 }) || 'GoU');
  set('evaluationDays', 'evaluation_days', () => input.int('evaluationDays', { min: 1, max: 365 }) ?? 20);
  set('notes', 'notes', () => input.text('notes', { max: 4000 }));
  set('nextAction', 'next_action', () => input.text('nextAction', { max: 500 }));
  return f;
}

// ── create: reference number, checklist from the templates, notifications (automation A) ──
opportunities.post('/', async (c) => {
  const a = c.get('access'), db = c.env.DB, input = await Input.from(c);
  const companyId = input.id('companyId', { required: true })!;
  a.requireVisible('opportunity.view', companyId);
  a.require('opportunity.create', companyId);
  const f = readFields(input, false);
  const reviewId=input.id('reviewId');
  if(reviewId){
    const review=await db.prepare("SELECT n.url,n.source,r.confirmed_deadline,r.confirmed_buyer FROM watch_reviews r JOIN watch_notices n ON n.id=r.notice_id WHERE r.id=? AND r.company_id=? AND r.status='approved' AND r.updated>=n.changed").bind(reviewId,companyId).first<{url:string;source:string;confirmed_deadline:string;confirmed_buyer:string}>();
    if(!review||review.confirmed_deadline<today()||review.url!==f.source_url||review.source!==f.source||review.confirmed_deadline!==f.deadline_on||review.confirmed_buyer!==f.entity_name)fail(409,'review','Use the approved notice, buyer and closing date for this company.');
  } else if(f.source_url && await db.prepare("SELECT 1 FROM watch_reviews r JOIN watch_notices n ON r.notice_id=n.id WHERE r.company_id=? AND n.url=? AND n.source!='eGP 2.0'").bind(companyId,f.source_url).first())fail(409,'review','Open the approved review in Tender watch to create this opportunity.');
  await assertAssignable(c, f.owner_user_id as string | null, companyId);
  const stage = input.oneOf('stageId', ['opp', 'prep'] as const, 'opp'); // later stages are reached by moving, with their checks

  const company = a.companies.find((x) => x.id === companyId)!;
  const templates = (await db.prepare(`SELECT name, category, sort_order FROM requirement_templates WHERE procurement_type IN ('all', ?) ORDER BY sort_order`).bind(f.procurement_type).all<{ name: string; category: string; sort_order: number }>()).results;
  const notifyIds = new Set(await usersWith(c, 'requirement.verify', companyId));
  if (f.owner_user_id) notifyIds.add(f.owner_user_id as string);
  notifyIds.delete(a.user.id);

  const id = newId(), ts = nowIso();
  const { n } = (await db.prepare(`SELECT count(*) AS n FROM opportunities WHERE company_id = ?`).bind(companyId).first<{ n: number }>())!;
  for (let attempt = 1; ; attempt++) {
    const code = `${company.mark}-OPP-${String(n + attempt).padStart(4, '0')}`;
    const cols = { id, company_id: companyId, code, stage_id: stage, created_by: a.user.id, created_at: ts, updated_at: ts, ...f };
    try {
      await runGuarded(c,[
        db.prepare(`INSERT INTO opportunities (${Object.keys(cols).join(', ')}) VALUES (${Object.keys(cols).map(() => '?').join(', ')})`).bind(...Object.values(cols)),
        ...(reviewId?[db.prepare("UPDATE watch_reviews SET status='tracked',opportunity_id=?,updated=?,version=version+1 WHERE id=? AND status='approved' AND company_id=?").bind(id,ts,reviewId,companyId),changedGuard(c)]:[]),
        db.prepare(`INSERT INTO opportunity_stage_history (id, opportunity_id, from_stage, to_stage, actor_user_id, reason) VALUES (?,?,NULL,?,?,'Created')`).bind(newId(), id, stage, a.user.id),
        ...templates.map((t) => db.prepare(`INSERT INTO procurement_requirements (id, opportunity_id, company_id, name, category, status, sort_order, updated_by) VALUES (?,?,?,?,?,'required',?,?)`).bind(newId(), id, companyId, t.name, t.category, t.sort_order, a.user.id)),
        ...[...notifyIds].map((userId) => notifyStmt(c, { userId, companyId, kind: 'opportunity.created', title: `New opportunity: ${f.title}`, body: `${f.entity_name} · ${code}`, relatedType: 'opportunity', relatedId: id })),
        db.prepare(`INSERT INTO automation_runs (id, rule_id, idempotency_key, status, summary_json, finished_at) VALUES (?, 'new-opportunity', ?, 'succeeded', ?, ?)`).bind(newId(), `new-opportunity:${id}`, JSON.stringify({ checklist: templates.length, notified: notifyIds.size }), ts),
        auditStmt(c, { action: 'opportunity.create', entityType: 'opportunity', entityId: id, companyId, after: cols }),
        activityStmt(c, { companyId, summary: `added ${f.title} for ${f.entity_name}`, entityType: 'opportunity', entityId: id }),
      ]);
      return c.json({ opportunity: camel(cols) }, 201);
    } catch (e) {
      if(String(e).includes('notice requires approved review'))fail(409,'review','The notice requires approval.');
      if (String(e).includes('UNIQUE') && String(e).includes('source_url')) fail(409,'duplicate','This company already tracks this PPDA notice.');
      if (attempt < 5 && String(e).includes('UNIQUE') && String(e).includes('code')) continue; // another user took that number
      throw e;
    }
  }
});

opportunities.patch('/:id', async (c) => {
  const a = c.get('access'), input = await Input.from(c);
  const opp = await loadOpp(c, c.req.param('id'));
  a.require('opportunity.edit', opp.company_id);
  const version = input.int('version', { required: true })!;
  const f = readFields(input, true);
  if (input.has('evalStep')) f.eval_step = input.oneOf('evalStep', ['', ...EVAL_STEPS] as const, '');
  if (!Object.keys(f).length) fail(422, 'nothing_to_change', 'No editable fields were sent.');
  if ('owner_user_id' in f) await assertAssignable(c, f.owner_user_id as string | null, opp.company_id);
  const before = Object.fromEntries(Object.keys(f).map((k) => [k, opp[k]]));
  const sets = Object.keys(f).map((k) => `${k} = ?`).join(', ');
  await runGuarded(c, [
    c.env.DB.prepare(`UPDATE opportunities SET ${sets}, version = version + 1, updated_at = ? WHERE id = ? AND version = ?`).bind(...Object.values(f), nowIso(), opp.id, version),
    changedGuard(c),
    auditStmt(c, { action: 'opportunity.update', entityType: 'opportunity', entityId: opp.id, companyId: opp.company_id, before, after: f }),
    activityStmt(c, { companyId: opp.company_id, summary: `edited ${f.title ?? opp.title}`, entityType: 'opportunity', entityId: opp.id }),
  ]);
  return c.json({ ok: true, version: version + 1 });
});

// ── stage moves: validated here, never trusted from the browser, and always written to the history ──
opportunities.post('/:id/stage', async (c) => {
  const a = c.get('access'), db = c.env.DB, input = await Input.from(c);
  const opp = await loadOpp(c, c.req.param('id'));
  a.require('opportunity.move', opp.company_id);
  const to = input.oneOf('to', STAGES.map((s) => s.id));
  const version = input.int('version', { required: true })!;
  const reason = input.text('reason', { max: 500 });
  if (opp.stage_id === to) fail(409, 'no_change', 'The opportunity is already at that stage.');
  if (!canTransition(opp.stage_id, to)) fail(409, 'invalid_transition', `An opportunity cannot move from ${stageOf(opp.stage_id).name} to ${stageOf(to).name}.`, { from: opp.stage_id, to });
  if (to === 'lost' && !reason) fail(422, 'reason_required', 'Record why the bid was lost or not pursued.', { field: 'reason' });

  const extra: D1PreparedStatement[] = [];
  const sets: Record<string, unknown> = { stage_id: to };
  if (to === 'sub') {
    // A submission with checklist gaps is allowed only when the user says so explicitly. Nothing is ticked for them.
    const reqs = (await db.prepare(`SELECT name, status FROM procurement_requirements WHERE opportunity_id = ?`).bind(opp.id).all<{ name: string; status: string }>()).results;
    const outstanding = reqs.filter((r) => isOutstanding(r.status));
    if (outstanding.length && !input.bool('acknowledgeIncomplete')) {
      fail(409, 'requirements_outstanding', `${outstanding.length} checklist item${outstanding.length === 1 ? ' is' : 's are'} not verified.`, { outstanding: outstanding.map((r) => r.name) });
    }
    sets.submitted = 1;
  }
  if (to === 'eval' && !opp.eval_step) sets.eval_step = 'prelim';
  if (to === 'lost') { sets.outcome = 'Lost'; sets.outcome_reason = reason; }
  if (to === 'won') {
    // An award never creates financial figures by itself. It raises a task for a person to enter the signed contract.
    sets.outcome = 'Awarded';
    const taskId = newId();
    extra.push(db.prepare(`INSERT INTO tasks (id, company_id, title, category, counterpart, related_type, related_id, owner_user_id, priority, status, opened_on, created_by) VALUES (?,?,?,?,?,?,?,?,'watch','open',?,?)`)
      .bind(taskId, opp.company_id, `Set up the contract record: ${opp.title}`, 'Contract set-up', opp.entity_name, 'opportunity', opp.id, opp.owner_user_id, today(), a.user.id));
    for (const userId of await usersWith(c, 'finance.edit', opp.company_id)) extra.push(notifyStmt(c, { userId, companyId: opp.company_id, kind: 'opportunity.awarded', title: `Awarded: ${opp.title}`, body: 'Enter the signed contract value and payment schedule.', relatedType: 'opportunity', relatedId: opp.id }));
  }
  const cols = Object.keys(sets).map((k) => `${k} = ?`).join(', ');
  await runGuarded(c, [
    db.prepare(`UPDATE opportunities SET ${cols}, version = version + 1, updated_at = ? WHERE id = ? AND version = ?`).bind(...Object.values(sets), nowIso(), opp.id, version),
    changedGuard(c),
    db.prepare(`INSERT INTO opportunity_stage_history (id, opportunity_id, from_stage, to_stage, actor_user_id, reason) VALUES (?,?,?,?,?,?)`).bind(newId(), opp.id, opp.stage_id, to, a.user.id, reason),
    ...extra,
    auditStmt(c, { action: 'opportunity.stage', entityType: 'opportunity', entityId: opp.id, companyId: opp.company_id, before: { stage_id: opp.stage_id }, after: sets, reason }),
    activityStmt(c, { companyId: opp.company_id, summary: `moved ${opp.title} to ${stageOf(to).name}`, entityType: 'opportunity', entityId: opp.id }),
  ]);
  return c.json({ ok: true, stageId: to, version: version + 1 });
});

// ── checklist: each line is set by a person. Verifying or rejecting needs the procurement permission. ──
opportunities.patch('/requirements/:id', async (c) => {
  const a = c.get('access'), db = c.env.DB, input = await Input.from(c);
  const req = await db.prepare(`SELECT * FROM procurement_requirements WHERE id = ?`).bind(c.req.param('id')).first<Record<string, string>>();
  a.requireVisible('opportunity.view', req?.company_id);
  const status = input.oneOf('status', REQUIREMENT_STATUSES);
  a.require(status === 'verified' || status === 'rejected' ? 'requirement.verify' : 'opportunity.edit', req!.company_id);
  const note = input.has('note') ? input.text('note', { max: 500 }) : req!.note;
  const expiresOn = input.has('expiresOn') ? input.date('expiresOn') : req!.expires_on;
  await db.batch([
    db.prepare(`UPDATE procurement_requirements SET status = ?, note = ?, expires_on = ?, updated_by = ?, updated_at = ? WHERE id = ?`).bind(status, note, expiresOn, a.user.id, nowIso(), req!.id),
    auditStmt(c, { action: 'requirement.update', entityType: 'requirement', entityId: req!.id, companyId: req!.company_id, before: { status: req!.status, note: req!.note }, after: { status, note, expires_on: expiresOn } }),
    activityStmt(c, { companyId: req!.company_id, summary: `set ${req!.name} to ${status.replace('_', ' ')}`, entityType: 'opportunity', entityId: req!.opportunity_id, kind: 'doc' }),
  ]);
  return c.json({ ok: true });
});

opportunities.post('/:id/requirements', async (c) => {
  const a = c.get('access'), input = await Input.from(c);
  const opp = await loadOpp(c, c.req.param('id'));
  a.require('opportunity.edit', opp.company_id);
  const name = input.text('name', { required: true, max: 120 }), category = input.oneOf('category', ['company', 'tender'] as const, 'tender'), id = newId();
  await c.env.DB.batch([
    c.env.DB.prepare(`INSERT INTO procurement_requirements (id, opportunity_id, company_id, name, category, status, sort_order, updated_by) VALUES (?,?,?,?,?,'required',900,?)`).bind(id, opp.id, opp.company_id, name, category, a.user.id),
    auditStmt(c, { action: 'requirement.create', entityType: 'requirement', entityId: id, companyId: opp.company_id, after: { name, category } }),
  ]);
  return c.json({ id }, 201);
});

opportunities.get('/:id/history', async (c) => {
  const opp = await loadOpp(c, c.req.param('id'));
  const { results } = await c.env.DB.prepare(`SELECT h.*, u.name AS actor_name FROM opportunity_stage_history h LEFT JOIN users u ON u.id = h.actor_user_id WHERE h.opportunity_id = ? ORDER BY h.at`).bind(opp.id).all<Record<string, unknown>>();
  return c.json({ history: results.map((r) => camel(r)) });
});
