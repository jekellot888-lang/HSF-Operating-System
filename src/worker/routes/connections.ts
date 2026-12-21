import { Hono } from 'hono';
import { Input, auditStmt, camel, fail, type Env, type Vars } from '../core';

// Connections to outside services and AI agents. This page records what is connected and where its key lives.
// Keys are never sent here or stored in the database: they are Worker secrets, set with `wrangler secret put`.
// The page only reports whether the named secret is present, never its value.

export const connections = new Hono<{ Bindings: Env; Variables: Vars }>();

export const KINDS = ['agent', 'data', 'mail', 'messaging', 'procurement', 'service'] as const;
const RESERVED = new Set(['DB', 'DOCS', 'ASSETS', 'ENVIRONMENT', 'DEV_AUTH', 'ACCESS_TEAM_DOMAIN', 'ACCESS_AUD', 'BOOTSTRAP_ADMIN_EMAIL', 'TEST_MIGRATIONS']);
/** Shapes of common API keys and tokens. A field that matches is refused: keys belong in Worker secrets. */
const KEY_SHAPE = /(sk-[A-Za-z0-9_-]{16,}|AIza[0-9A-Za-z_-]{20,}|xox[abpr]-[A-Za-z0-9-]{10,}|gh[pousr]_[A-Za-z0-9]{20,}|eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}|\b[A-Za-z0-9_-]{40,}\b)/;

connections.use('*', async (c, next) => {
  if (!c.get('access').canAnywhere('system.admin')) fail(403, 'forbidden', 'Only a system administrator can manage connections.');
  await next();
});

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);

function noKeys(input: Input, ...keys: string[]) {
  for (const k of keys) {
    const v = input.has(k) ? String(input.raw(k) ?? '') : '';
    if (KEY_SHAPE.test(v)) fail(422, 'looks_like_a_key', 'That looks like an API key. Keys are never pasted here: store them as a Worker secret and enter only the secret’s name.', { field: k });
  }
}

connections.get('/connections', async (c) => {
  const { results } = await c.env.DB.prepare(`SELECT * FROM integrations ORDER BY built_in DESC, name`).all<Record<string, unknown>>();
  const env = c.env as unknown as Record<string, unknown>;
  return c.json({
    connections: results.map((r) => {
      const name = String(r.secret_name ?? '');
      return { ...camel<Record<string, unknown>>(r), configJson: undefined, builtIn: !!r.built_in, secretPresent: name ? typeof env[name] === 'string' && (env[name] as string).length > 0 : null };
    }),
  });
});

connections.post('/connections', async (c) => {
  const db = c.env.DB, input = await Input.from(c);
  noKeys(input, 'name', 'provider', 'baseUrl', 'secretName', 'notes');
  const name = input.text('name', { required: true, max: 80 });
  const baseUrl = input.text('baseUrl', { max: 300 });
  if (baseUrl && !/^https:\/\/[^\s/?#]+(\/[^\s]*)?$/.test(baseUrl)) fail(422, 'invalid_url', 'Use the service’s https:// address.', { field: 'baseUrl' });
  const secretName = input.text('secretName', { required: true, max: 64 });
  if (!/^[A-Z][A-Z0-9_]{2,63}$/.test(secretName)) fail(422, 'invalid_secret_name', 'A secret name is capital letters, digits and underscores, such as AGENT_API_KEY.', { field: 'secretName' });
  if (RESERVED.has(secretName)) fail(422, 'reserved_secret_name', 'That name is used by the app itself. Choose another.', { field: 'secretName' });
  let id = slug(name) || 'connection';
  if (await db.prepare(`SELECT 1 FROM integrations WHERE id = ?`).bind(id).first()) id = `${id}-${Date.now().toString(36)}`;
  const row = { id, name, status: 'configured', kind: input.oneOf('kind', KINDS, 'agent'), provider: input.text('provider', { max: 80 }), base_url: baseUrl, secret_name: secretName, notes: input.text('notes', { max: 600 }), built_in: 0, created_by: c.get('access').user.id };
  await db.batch([
    db.prepare(`INSERT INTO integrations (${Object.keys(row).join(', ')}) VALUES (${Object.keys(row).map(() => '?').join(', ')})`).bind(...Object.values(row)),
    auditStmt(c, { action: 'connection.create', entityType: 'integration', entityId: id, companyId: null, after: row }),
  ]);
  return c.json({ id }, 201);
});

connections.patch('/connections/:id', async (c) => {
  const db = c.env.DB, input = await Input.from(c);
  const row = await db.prepare(`SELECT * FROM integrations WHERE id = ?`).bind(c.req.param('id')).first<Record<string, unknown>>();
  if (!row) fail(404, 'not_found', 'Record not found.');
  noKeys(input, 'notes');
  const f: Record<string, unknown> = {};
  if (input.has('enabled')) f.status = input.bool('enabled') ? 'configured' : 'disabled';
  if (input.has('notes')) f.notes = input.text('notes', { max: 600 });
  if (!Object.keys(f).length) fail(422, 'nothing_to_change', 'Nothing to update.');
  await db.batch([
    db.prepare(`UPDATE integrations SET ${Object.keys(f).map((k) => `${k} = ?`).join(', ')}, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`).bind(...Object.values(f), row!.id),
    auditStmt(c, { action: 'connection.update', entityType: 'integration', entityId: String(row!.id), companyId: null, before: Object.fromEntries(Object.keys(f).map((k) => [k, row![k]])), after: f }),
  ]);
  return c.json({ ok: true });
});

connections.delete('/connections/:id', async (c) => {
  const db = c.env.DB;
  const row = await db.prepare(`SELECT * FROM integrations WHERE id = ?`).bind(c.req.param('id')).first<Record<string, unknown>>();
  if (!row) fail(404, 'not_found', 'Record not found.');
  if (row!.built_in) fail(409, 'built_in', 'Built-in connections can be switched off but not removed.');
  await db.batch([
    db.prepare(`DELETE FROM integrations WHERE id = ?`).bind(row!.id),
    auditStmt(c, { action: 'connection.remove', entityType: 'integration', entityId: String(row!.id), companyId: null, before: row }),
  ]);
  return c.json({ ok: true });
});
