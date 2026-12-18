import { Hono } from 'hono';
import { Input, auditStmt, camel, fail, newId, nowIso, type Env, type Vars } from '../core';

// User provisioning. Holding user.admin lets an administrator manage accounts and roles; it does not give that
// administrator the roles they hand out. Every grant is audited (company_id NULL entries are visible to administrators).

export const admin = new Hono<{ Bindings: Env; Variables: Vars }>();

admin.use('*', async (c, next) => {
  if (!c.get('access').canAnywhere('user.admin')) fail(403, 'forbidden', 'Only a system administrator can manage accounts.');
  await next();
});

admin.get('/users', async (c) => {
  const db = c.env.DB;
  const [users, members, roles] = await db.batch([
    db.prepare(`SELECT id, email, name, short_name, initials, job_title, status, is_demo, last_seen_at, created_at FROM users ORDER BY name`),
    db.prepare(`SELECT id, user_id, company_id, role_id FROM memberships`),
    db.prepare(`SELECT id, name, description FROM roles`),
  ]);
  return c.json({ users: (users.results as Record<string, unknown>[]).map((u) => camel(u)), memberships: (members.results as Record<string, unknown>[]).map((m) => camel(m)), roles: roles.results });
});

admin.post('/users', async (c) => {
  const db = c.env.DB, a = c.get('access'), input = await Input.from(c);
  const email = input.text('email', { required: true, max: 200 }).toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) fail(422, 'invalid_email', 'Enter a valid e-mail address.', { field: 'email' });
  const name = input.text('name', { required: true, max: 120 });
  const roleId = input.text('roleId', { required: true, max: 40 }), companyId = input.id('companyId');
  if (!(await db.prepare(`SELECT 1 FROM roles WHERE id = ?`).bind(roleId).first())) fail(422, 'invalid_role', 'Unknown role.', { field: 'roleId' });
  if (companyId && !a.companies.some((x) => x.id === companyId)) fail(422, 'invalid_company', 'Unknown company.', { field: 'companyId' });
  if (!companyId && !['chairman', 'sysadmin', 'oversight'].includes(roleId)) fail(422, 'company_required', 'Choose a company for this role. Group roles include Chairman, Portfolio oversight and System Administrator.', { field: 'companyId' });
  if (await db.prepare(`SELECT 1 FROM users WHERE email = ?`).bind(email).first()) fail(409, 'exists', 'An account with this e-mail already exists.');
  const id = newId(), short = name.split(' ')[0], initials = name.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
  await db.batch([
    db.prepare(`INSERT INTO users (id, email, name, short_name, initials, job_title, status) VALUES (?,?,?,?,?,?,'invited')`).bind(id, email, name, short, initials, input.text('jobTitle', { max: 120 })),
    db.prepare(`INSERT INTO memberships (id, user_id, company_id, role_id, created_by) VALUES (?,?,?,?,?)`).bind(newId(), id, companyId, roleId, a.user.id),
    auditStmt(c, { action: 'user.invite', entityType: 'user', entityId: id, companyId: null, after: { email, name, roleId, companyId } }),
  ]);
  // The invitation itself is the Cloudflare Access policy: add this e-mail there. No password is created here.
  return c.json({ id, status: 'invited' }, 201);
});

admin.patch('/users/:id', async (c) => {
  const db = c.env.DB, a = c.get('access'), input = await Input.from(c);
  const u = await db.prepare(`SELECT id, status FROM users WHERE id = ?`).bind(c.req.param('id')).first<{ id: string; status: string }>();
  if (!u) fail(404, 'not_found', 'Record not found.');
  const status = input.oneOf('status', ['active', 'deactivated'] as const);
  if (u.id === a.user.id && status === 'deactivated') fail(409, 'self', 'You cannot deactivate your own account.');
  await db.batch([
    // Deactivation takes effect on the next request: the session check reads this row every time.
    db.prepare(`UPDATE users SET status = ?, deactivated_at = ? WHERE id = ?`).bind(status, status === 'deactivated' ? nowIso() : null, u.id),
    auditStmt(c, { action: `user.${status === 'active' ? 'activate' : 'deactivate'}`, entityType: 'user', entityId: u.id, companyId: null, before: { status: u.status }, after: { status }, reason: input.text('reason', { max: 500 }) }),
  ]);
  return c.json({ ok: true });
});

admin.post('/users/:id/memberships', async (c) => {
  const db = c.env.DB, a = c.get('access'), input = await Input.from(c);
  const userId = c.req.param('id'), roleId = input.text('roleId', { required: true, max: 40 }), companyId = input.id('companyId');
  if (!(await db.prepare(`SELECT 1 FROM users WHERE id = ?`).bind(userId).first())) fail(404, 'not_found', 'Record not found.');
  if (!(await db.prepare(`SELECT 1 FROM roles WHERE id = ?`).bind(roleId).first())) fail(422, 'invalid_role', 'Unknown role.', { field: 'roleId' });
  if (!companyId && !['chairman', 'sysadmin', 'oversight'].includes(roleId)) fail(422, 'company_required', 'Choose a company for this role.', { field: 'companyId' });
  const id = newId();
  try {
    await db.batch([
      db.prepare(`INSERT INTO memberships (id, user_id, company_id, role_id, created_by) VALUES (?,?,?,?,?)`).bind(id, userId, companyId, roleId, a.user.id),
      auditStmt(c, { action: 'membership.grant', entityType: 'user', entityId: userId, companyId: null, after: { roleId, companyId } }),
    ]);
  } catch (e) {
    if (String(e).includes('UNIQUE')) fail(409, 'exists', 'This person already has that role.');
    throw e;
  }
  return c.json({ id }, 201);
});

admin.delete('/memberships/:id', async (c) => {
  const db = c.env.DB;
  const m = await db.prepare(`SELECT * FROM memberships WHERE id = ?`).bind(c.req.param('id')).first<{ id: string; user_id: string; role_id: string; company_id: string | null }>();
  if (!m) fail(404, 'not_found', 'Record not found.');
  await db.batch([
    db.prepare(`DELETE FROM memberships WHERE id = ?`).bind(m.id),
    auditStmt(c, { action: 'membership.revoke', entityType: 'user', entityId: m.user_id, companyId: null, before: { roleId: m.role_id, companyId: m.company_id } }),
  ]);
  return c.json({ ok: true });
});
