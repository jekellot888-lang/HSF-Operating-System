import { reminders } from '../watch';
import { Hono } from 'hono';
import { STAGES } from '../../shared/rules';
import { camel, fail, placeholders, type Ctx, type Env, type Vars } from '../core';
import { devAuthEnabled, viewOnlyUntil } from '../auth';

export const read = new Hono<{ Bindings: Env; Variables: Vars }>();

read.get('/session', async (c) => {
  const a = c.get('access');
  const org = await c.env.DB.prepare(`SELECT name FROM organizations ORDER BY created_at LIMIT 1`).first<{ name: string }>();
  return c.json({
    user: a.user,
    organization: { name: org?.name ?? '' },
    environment: c.env.ENVIRONMENT,
    viewOnlyUntil: viewOnlyUntil(c.env),
    devAuth: devAuthEnabled(c.env),
    companies: a.visibleCompanies(),
    permissions: a.permissionMap(),
    roles: a.roles,
    stages: STAGES,
  });
});

/** Cheap change cursor. Every write appends to audit_logs, so a new max(seq) means "something changed". */
read.get('/sync', async (c) => {
  const row = await c.env.DB.prepare(`SELECT ifnull(max(seq), 0) AS cursor FROM audit_logs`).first<{ cursor: number }>();
  return c.json({ cursor: row?.cursor ?? 0, serverTime: new Date().toISOString() });
});

const rows = (r: D1Result | undefined) => ((r?.results ?? []) as Record<string, unknown>[]).map((x) => camel(x));

/** One round trip with every record this user may see. Each list is scoped by its own permission. */
read.get('/bootstrap', async (c) => {
  const a = c.get('access'), db = c.env.DB;
  if(devAuthEnabled(c.env)) await reminders(c.env);
  const q: { key: string; stmt: D1PreparedStatement }[] = [];
  const scoped = (key: string, permission: string, sql: (inList: string) => string, extra: unknown[] = []) => {
    const ids = a.companyIds(permission);
    if (ids.length) q.push({ key, stmt: db.prepare(sql(placeholders(ids.length))).bind(...ids, ...extra) });
  };
  scoped('opportunities', 'opportunity.view', (i) => `SELECT * FROM opportunities WHERE company_id IN (${i}) AND discovery_status = 'active' ORDER BY deadline_on IS NULL, deadline_on`);
  scoped('requirements', 'opportunity.view', (i) => `SELECT * FROM procurement_requirements WHERE company_id IN (${i}) ORDER BY sort_order`);
  scoped('flags', 'opportunity.view', (i) => `SELECT * FROM data_quality_flags WHERE company_id IN (${i}) AND entity_type != 'finance' AND resolved_at IS NULL`);
  scoped('financeFlags', 'finance.view', (i) => `SELECT * FROM data_quality_flags WHERE company_id IN (${i}) AND entity_type = 'finance' AND resolved_at IS NULL`);
  scoped('tasks', 'task.view', (i) => `SELECT * FROM tasks WHERE company_id IN (${i}) ORDER BY opened_on`);
  scoped('taskComments', 'task.view', (i) => `SELECT * FROM comments WHERE company_id IN (${i}) AND entity_type = 'task' ORDER BY on_date, created_at`);
  scoped('taskAssignments', 'task.view', (i) => `SELECT ta.* FROM task_assignments ta JOIN tasks t ON t.id = ta.task_id WHERE t.company_id IN (${i}) AND ta.unassigned_at IS NULL`);
  scoped('approvals', 'approval.view', (i) => `SELECT * FROM approvals WHERE company_id IN (${i}) ORDER BY raised_on`);
  scoped('updates', 'update.view', (i) => `SELECT * FROM weekly_updates WHERE company_id IN (${i}) ORDER BY period_end DESC`);
  scoped('contracts', 'contract.view', (i) => `SELECT * FROM contracts WHERE company_id IN (${i}) ORDER BY start_on`);
  scoped('milestones', 'contract.view', (i) => `SELECT ms.* FROM contract_milestones ms JOIN contracts ct ON ct.id = ms.contract_id WHERE ct.company_id IN (${i}) ORDER BY ms.sort_order`);
  scoped('payments', 'finance.view', (i) => `SELECT * FROM payments WHERE company_id IN (${i}) ORDER BY received_on`);
  scoped('transactions', 'finance.view', (i) => `SELECT * FROM financial_transactions WHERE company_id IN (${i}) AND status != 'void' ORDER BY amount_minor DESC`);
  scoped('requests', 'task.view', (i) => `SELECT * FROM executive_requests WHERE company_id IN (${i})`);
  scoped('requestItems', 'task.view', (i) => `SELECT it.* FROM executive_request_items it JOIN executive_requests r ON r.id = it.request_id WHERE r.company_id IN (${i}) ORDER BY it.sort_order`);
  // Company file: the bid-ready kit is document material, so it follows document.view.
  scoped('compliance', 'document.view', (i) => `SELECT * FROM company_compliance WHERE company_id IN (${i})`);
  scoped('deals', 'opportunity.view', (i) => `SELECT * FROM deals WHERE company_id IN (${i}) ORDER BY came_in_on DESC, created_at DESC`);
  scoped('activity', 'opportunity.view', (i) => `SELECT * FROM activity_events WHERE company_id IN (${i}) ORDER BY at DESC LIMIT 400`);

  const vis = a.visibleCompanies().map((x) => x.id), groupMember = a.roles.some((r) => r.companyId === null);
  q.push({ key: 'complianceItems', stmt: db.prepare(`SELECT * FROM compliance_items ORDER BY sort_order`) });
  if (vis.length) {
    // Profiles hold only what a company publishes about itself (contacts, sector, licence needed), so anyone who can see the company sees its profile.
    q.push({ key: 'profiles', stmt: db.prepare(`SELECT * FROM company_profiles WHERE company_id IN (${placeholders(vis.length)})`).bind(...vis) });
    q.push({ key: 'projects', stmt: db.prepare(`SELECT * FROM projects WHERE company_id IN (${placeholders(vis.length)}) ${groupMember ? 'OR company_id IS NULL' : ''}`).bind(...vis) });
    q.push({ key: 'people', stmt: db.prepare(
      `SELECT u.id, u.email, u.name, u.short_name, u.initials, u.job_title, u.status, u.capacity, u.is_demo, m.company_id, m.role_id
       FROM users u JOIN memberships m ON m.user_id = u.id WHERE u.status != 'deactivated' AND (m.company_id IN (${placeholders(vis.length)}) OR m.company_id IS NULL)`).bind(...vis) });
  }
  q.push({ key: 'notifications', stmt: db.prepare(`SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 30`).bind(a.user.id) });
  q.push({ key: 'cursor', stmt: db.prepare(`SELECT ifnull(max(seq), 0) AS cursor FROM audit_logs`) });

  const res = await db.batch(q.map((x) => x.stmt));
  const get = (key: string) => rows(res[q.findIndex((x) => x.key === key)]);

  // Financial figures on a contract are shown only where the user holds finance.view for that company.
  const contracts = get('contracts').map((ct) => (a.can('finance.view', ct.companyId as string) ? ct : { ...ct, valueMinor: null, valueHidden: true }));
  const milestones = get('milestones').map((m) => ({ ...m, amountMinor: contracts.find((ct) => ct.id === m.contractId && !('valueHidden' in ct)) ? m.amountMinor : null }));

  // People: one entry per person, with the companies and roles the viewer is entitled to know about.
  const showEmail = a.canAnywhere('user.admin');
  const people = new Map<string, Record<string, unknown>>();
  for (const p of get('people')) {
    const e = people.get(p.id as string) ?? { id: p.id, name: p.name, shortName: p.shortName, initials: p.initials, jobTitle: p.jobTitle, status: p.status, capacity: p.capacity, isDemo: !!p.isDemo, email: showEmail ? p.email : undefined, companyIds: [] as string[], roleIds: [] as string[], groupWide: false };
    if (p.companyId) (e.companyIds as string[]).includes(p.companyId as string) || (e.companyIds as string[]).push(p.companyId as string); else e.groupWide = true;
    (e.roleIds as string[]).includes(p.roleId as string) || (e.roleIds as string[]).push(p.roleId as string);
    people.set(p.id as string, e);
  }

  return c.json({
    opportunities: get('opportunities').map(o => a.roles.some(r => r.roleId === 'oversight' && (!r.companyId || r.companyId === o.companyId)) && !a.can('finance.view',String(o.companyId)) ? {...o, estimatedValueMinor:null} : o), requirements: get('requirements'), flags: [...get('flags'), ...get('financeFlags')],
    tasks: get('tasks'), taskComments: get('taskComments'), taskAssignments: get('taskAssignments'),
    approvals: get('approvals'), updates: get('updates'), contracts, milestones, payments: get('payments'), transactions: get('transactions'),
    requests: get('requests').map((r) => ({ ...r, asks: JSON.parse(r.asksJson as string), source: JSON.parse(r.sourceJson as string), asksJson: undefined, sourceJson: undefined })),
    requestItems: get('requestItems'), activity: get('activity'), projects: get('projects'), deals: get('deals'), people: [...people.values()],
    profiles: get('profiles').map((p) => ({ ...p, onFile: JSON.parse(p.onFileJson as string), openPoints: JSON.parse(p.openPointsJson as string), onFileJson: undefined, openPointsJson: undefined })),
    complianceItems: get('complianceItems'), compliance: get('compliance'),
    notifications: get('notifications'), cursor: (get('cursor')[0]?.cursor as number) ?? 0, serverTime: new Date().toISOString(),
  });
});

const FINANCE_ENTITIES = ['payment', 'financial_transaction', 'contract', 'invoice', 'budget'];

/** Audit trail for one record or one company. Financial entries need finance.view as well as audit.view. */
read.get('/audit', async (c: Ctx) => {
  const a = c.get('access');
  const ids = a.companyIds('audit.view');
  if (!ids.length) fail(403, 'forbidden', 'Your role does not allow reading the audit log.');
  const entityType = c.req.query('entityType') ?? '', entityId = c.req.query('entityId') ?? '';
  const where = [`(company_id IN (${placeholders(ids.length)}) ${a.canAnywhere('user.admin') ? 'OR company_id IS NULL' : ''})`];
  const binds: unknown[] = [...ids];
  if (entityType) { where.push('entity_type = ?'); binds.push(entityType); }
  if (entityId) { where.push('entity_id = ?'); binds.push(entityId); }
  const { results } = await c.env.DB.prepare(
    `SELECT al.*, u.name AS actor_name FROM audit_logs al LEFT JOIN users u ON u.id = al.actor_user_id WHERE ${where.join(' AND ')} ORDER BY al.seq DESC LIMIT 200`,
  ).bind(...binds).all<Record<string, unknown>>();
  const visible = results.filter((r) => !FINANCE_ENTITIES.includes(r.entity_type as string) || (r.company_id && a.can('finance.view', r.company_id as string)));
  return c.json({ entries: visible.map((r) => ({ ...camel<Record<string, unknown>>(r), before: r.before_json ? JSON.parse(r.before_json as string) : null, after: r.after_json ? JSON.parse(r.after_json as string) : null, beforeJson: undefined, afterJson: undefined })) });
});
