import { getCookie } from 'hono/cookie';
import type { MiddlewareHandler } from 'hono';
import { Access, fail, newId, nowIso, type CompanyRow, type Env, type SessionUser, type Vars } from './core';

// Authentication answers one question: which provisioned user is this request?
//  · staging / production: Cloudflare Access sits in front of the app, signs the user in with the identity
//    provider (where MFA is enforced) and attaches a signed JWT. The Worker verifies that signature itself
//    on every request and maps the e-mail to a users row. Nothing the browser says about roles is trusted.
//  · local: a demo-account picker, available only when ENVIRONMENT is exactly "local".

export const devAuthEnabled = (env: Env) => env.ENVIRONMENT === 'local' && env.DEV_AUTH === '1';
export const DEV_COOKIE = 'hsf_dev_user';

/** Open view-only preview: staging only, a demo user only, and only up to and including VIEW_UNTIL (Kampala date).
 *  While it is on, nobody signs in, everyone sees VIEW_AS, and every change is refused (see csrf below). */
export function viewOnlyUntil(env: Env, now = new Date()): string | null {
  if (env.ENVIRONMENT !== 'staging' || !env.VIEW_AS || !/^\d{4}-\d{2}-\d{2}$/.test(env.VIEW_UNTIL ?? '')) return null;
  const today = new Date(now.getTime() + 3 * 3600_000).toISOString().slice(0, 10);
  return today <= env.VIEW_UNTIL! ? env.VIEW_UNTIL! : null;
}

interface Jwk { kid: string; kty: string; n: string; e: string; alg?: string }
let jwksCache: { domain: string; keys: Jwk[]; at: number } | null = null;

async function accessKeys(domain: string): Promise<Jwk[]> {
  if (jwksCache && jwksCache.domain === domain && Date.now() - jwksCache.at < 3600_000) return jwksCache.keys;
  const res = await fetch(`https://${domain}/cdn-cgi/access/certs`);
  if (!res.ok) throw new Error(`Access certs: ${res.status}`);
  const keys = ((await res.json()) as { keys: Jwk[] }).keys;
  jwksCache = { domain, keys, at: Date.now() };
  return keys;
}

const b64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '=')), (ch) => ch.charCodeAt(0));

/** Verifies a Cloudflare Access JWT (RS256): signature, issuer, audience and expiry. Returns the e-mail or null. */
export async function verifyAccessJwt(token: string, env: Env, keys?: Jwk[]): Promise<string | null> {
  const parts = token.split('.');
  if (parts.length !== 3 || !env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD) return null;
  try {
    const header = JSON.parse(new TextDecoder().decode(b64url(parts[0]))) as { kid?: string; alg?: string };
    const payload = JSON.parse(new TextDecoder().decode(b64url(parts[1]))) as { email?: string; aud?: string | string[]; iss?: string; exp?: number; nbf?: number };
    if (header.alg !== 'RS256') return null;
    const jwk = (keys ?? (await accessKeys(env.ACCESS_TEAM_DOMAIN))).find((k) => k.kid === header.kid);
    if (!jwk) return null;
    const key = await crypto.subtle.importKey('jwk', jwk as JsonWebKey, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64url(parts[2]), new TextEncoder().encode(`${parts[0]}.${parts[1]}`));
    const now = Math.floor(Date.now() / 1000);
    const aud = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
    if (!ok || payload.iss !== `https://${env.ACCESS_TEAM_DOMAIN}` || !aud.includes(env.ACCESS_AUD)) return null;
    if (!payload.exp || payload.exp < now || (payload.nbf && payload.nbf > now + 60)) return null;
    return typeof payload.email === 'string' ? payload.email.toLowerCase() : null;
  } catch {
    return null;
  }
}

interface UserRow { id: string; email: string | null; name: string; short_name: string; initials: string; job_title: string; status: string; is_demo: number; last_seen_at: string | null }
const toUser = (r: UserRow): SessionUser => ({ id: r.id, email: r.email, name: r.name, shortName: r.short_name, initials: r.initials, jobTitle: r.job_title, isDemo: !!r.is_demo });

export async function loadAccess(env: Env, row: UserRow): Promise<Access> {
  const [companies, grants] = await env.DB.batch([
    env.DB.prepare(`SELECT id, slug, name, mark, descriptor, accent, relationship, status FROM companies WHERE status != 'archived' ORDER BY sort_order`),
    env.DB.prepare(`SELECT m.company_id, m.role_id, rp.permission_id FROM memberships m LEFT JOIN role_permissions rp ON rp.role_id = m.role_id WHERE m.user_id = ?`).bind(row.id),
  ]);
  const groupWide = new Set<string>(), byCompany = new Map<string, Set<string>>(), roles = new Map<string, { roleId: string; companyId: string | null }>();
  for (const g of grants.results as { company_id: string | null; role_id: string; permission_id: string | null }[]) {
    roles.set(`${g.role_id}|${g.company_id ?? ''}`, { roleId: g.role_id, companyId: g.company_id });
    if (g.company_id === null) { if (g.permission_id) groupWide.add(g.permission_id); continue; }
    if (!byCompany.has(g.company_id)) byCompany.set(g.company_id, new Set());
    if (g.permission_id) byCompany.get(g.company_id)!.add(g.permission_id);
  }
  return new Access(toUser(row), companies.results as unknown as CompanyRow[], groupWide, byCompany, [...roles.values()]);
}

async function resolveUser(c: Parameters<MiddlewareHandler<{ Bindings: Env; Variables: Vars }>>[0]): Promise<UserRow> {
  const env = c.env;
  if (devAuthEnabled(env)) {
    const id = getCookie(c, DEV_COOKIE);
    const row = id ? await env.DB.prepare(`SELECT * FROM users WHERE id = ? AND status = 'active' AND is_demo = 1`).bind(id).first<UserRow>() : null;
    if (!row) fail(401, 'signed_out', 'Choose a demo account to sign in.');
    return row;
  }
  if (viewOnlyUntil(env)) {
    const row = await env.DB.prepare(`SELECT * FROM users WHERE id = ? AND status = 'active' AND is_demo = 1`).bind(env.VIEW_AS).first<UserRow>();
    if (!row) fail(503, 'auth_not_configured', 'The preview account is missing.');
    return row;
  }
  if (!env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD || env.ACCESS_AUD.startsWith('REPLACE')) fail(503, 'auth_not_configured', 'Sign-in is not configured for this environment.');
  const token = c.req.header('Cf-Access-Jwt-Assertion');
  const email = token ? await verifyAccessJwt(token, env) : null;
  if (!email) fail(401, 'signed_out', 'Your session has ended. Sign in again.');

  let row = await env.DB.prepare(`SELECT * FROM users WHERE email = ?`).bind(email).first<UserRow>();
  if (!row && env.BOOTSTRAP_ADMIN_EMAIL && email === env.BOOTSTRAP_ADMIN_EMAIL.toLowerCase()) {
    // First administrator: only while no real (non-demo) administrator exists.
    const existing = await env.DB.prepare(`SELECT 1 FROM users u JOIN memberships m ON m.user_id = u.id WHERE m.role_id = 'sysadmin' AND u.is_demo = 0 AND u.status = 'active' LIMIT 1`).first();
    if (!existing) {
      const id = newId(), name = email.split('@')[0];
      await env.DB.batch([
        env.DB.prepare(`INSERT INTO users (id, email, name, short_name, initials, job_title, status) VALUES (?,?,?,?,?,'System Administrator','active')`).bind(id, email, name, name, name.slice(0, 2).toUpperCase()),
        env.DB.prepare(`INSERT INTO memberships (id, user_id, company_id, role_id) VALUES (?,?,NULL,'sysadmin')`).bind(newId(), id),
        env.DB.prepare(`INSERT INTO audit_logs (id, actor_user_id, action, entity_type, entity_id, after_json, reason, origin, at) VALUES (?,?,?,?,?,?,?,?,?)`)
          .bind(newId(), id, 'user.bootstrap_admin', 'user', id, JSON.stringify({ email }), 'First administrator provisioned from BOOTSTRAP_ADMIN_EMAIL', 'automation', nowIso()),
      ]);
      row = await env.DB.prepare(`SELECT * FROM users WHERE id = ?`).bind(id).first<UserRow>();
    }
  }
  if (!row) fail(403, 'not_provisioned', 'This e-mail has not been given access. Ask the system administrator.');
  if (row.status === 'invited') { await env.DB.prepare(`UPDATE users SET status = 'active' WHERE id = ?`).bind(row.id).run(); row.status = 'active'; }
  if (row.status !== 'active') fail(403, 'deactivated', 'This account has been deactivated.');
  return row;
}

/** Every /api route except health and the local demo picker passes through here. */
export const authenticate: MiddlewareHandler<{ Bindings: Env; Variables: Vars }> = async (c, next) => {
  const row = await resolveUser(c);
  if (!viewOnlyUntil(c.env) && (!row.last_seen_at || Date.now() - Date.parse(row.last_seen_at) > 600_000)) {
    c.executionCtx.waitUntil(c.env.DB.prepare(`UPDATE users SET last_seen_at = ? WHERE id = ?`).bind(nowIso(), row.id).run());
  }
  c.set('access', await loadAccess(c.env, row));
  await next();
};

/** State-changing requests must come from this app's own pages (Access uses a cookie, so CSRF matters). */
export const csrf: MiddlewareHandler<{ Bindings: Env; Variables: Vars }> = async (c, next) => {
  if (!['GET', 'HEAD', 'OPTIONS'].includes(c.req.method)) {
    const until = viewOnlyUntil(c.env);
    if (until) fail(403, 'view_only', `This is a view-only preview (open until ${until}). Changes are not saved.`);
    const origin = c.req.header('Origin');
    if (c.req.header('X-HSF-Client') !== 'web' || (origin && new URL(origin).host !== new URL(c.req.url).host)) fail(403, 'csrf', 'Request rejected.');
  }
  await next();
};
