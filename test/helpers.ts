import { createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { env as rawEnv } from 'cloudflare:workers';
import worker from '../src/worker/index';
import type { Env } from '../src/worker/core';

export const env = rawEnv as unknown as Env;

/** Two unrelated companies and one user per role: enough to prove every boundary. */
export async function seedFixtures() {
  const sql = `
  INSERT OR IGNORE INTO organizations (id, name) VALUES ('org', 'Test Group');
  INSERT OR IGNORE INTO companies (id, organization_id, slug, name, mark, sort_order) VALUES ('co-a','org','alpha','Alpha Ltd','ALP',1), ('co-b','org','beta','Beta Ltd','BET',2);
  INSERT OR IGNORE INTO users (id, email, name, short_name, initials, status, is_demo) VALUES
    ('chair','chair@test.example','Chair','Chair','CH','active',1), ('admin','admin@test.example','Admin','Admin','AD','active',1),
    ('fin-a','fin@test.example','Fin A','Fin','FA','active',1), ('bd-a','bd@test.example','Biz A','Biz','BA','active',1),
    ('proc-a','proc@test.example','Proc A','Proc','PA','active',1), ('staff-a','sa@test.example','Staff A','StaffA','SA','active',1),
    ('staff-a2','sa2@test.example','Staff A2','StaffA2','S2','active',1), ('staff-b','sb@test.example','Staff B','StaffB','SB','active',1),
    ('gone','gone@test.example','Gone','Gone','GO','deactivated',1);
  INSERT OR IGNORE INTO memberships (id, user_id, company_id, role_id) VALUES
    ('m1','chair',NULL,'chairman'), ('m2','admin',NULL,'sysadmin'), ('m3','fin-a','co-a','finance'), ('m4','bd-a','co-a','bizdev'),
    ('m5','proc-a','co-a','procurement'), ('m6','staff-a','co-a','staff'), ('m7','staff-b','co-b','staff'), ('m8','gone','co-a','staff'), ('m9','staff-a2','co-a','staff');`;
  for (const stmt of sql.split(';').map((s) => s.trim()).filter(Boolean)) await env.DB.prepare(stmt).run();
}

export async function call(user: string | null, method: string, path: string, body?: unknown, opts: { env?: Partial<Env>; headers?: Record<string, string>; csrf?: boolean } = {}) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json', ...(opts.csrf === false ? {} : { 'X-HSF-Client': 'web' }), ...(user ? { Cookie: `hsf_dev_user=${user}` } : {}), ...opts.headers };
  const ctx = createExecutionContext();
  const res = await worker.fetch(new Request(`http://hsf.test/api${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }) as never, { ...env, ...opts.env } as Env, ctx);
  await waitOnExecutionContext(ctx);
  const json = (await res.json().catch(() => ({}))) as Record<string, any>;
  return { status: res.status, json };
}

export async function newOpportunity(user = 'bd-a', companyId = 'co-a', extra: Record<string, unknown> = {}) {
  const r = await call(user, 'POST', '/opportunities', { companyId, title: `Tender ${crypto.randomUUID().slice(0, 6)}`, entityName: 'Test Entity', procurementType: 'works', estimatedValueMinor: 1_250_000_000, deadlineOn: '2027-01-15', ...extra });
  if (r.status !== 201) throw new Error(`fixture opportunity failed: ${JSON.stringify(r)}`);
  return r.json.opportunity as { id: string; code: string; version?: number };
}
export const one = <T = Record<string, any>>(sql: string, ...binds: unknown[]) => env.DB.prepare(sql).bind(...binds).first<T>();
export const all = async <T = Record<string, any>>(sql: string, ...binds: unknown[]) => (await env.DB.prepare(sql).bind(...binds).all<T>()).results;
