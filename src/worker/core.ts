import type { Context } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { isCurrency, parseMinor, type Currency } from '../shared/money';
import { businessToday, isIsoDate } from '../shared/rules';

export interface Env {
  GMAIL_CLIENT_ID?: string;
  GMAIL_CLIENT_SECRET?: string;
  GMAIL_REFRESH_TOKEN?: string;
  EGP_COMPANY?: string;
  EGP_SENDERS?: string;
  MS_GRAPH_TENANT_ID?: string;     // Microsoft 365 app registration for the company mailboxes (Worker secrets)
  MS_GRAPH_CLIENT_ID?: string;
  MS_GRAPH_CLIENT_SECRET?: string;
  DB: D1Database;
  DOCS: R2Bucket;
  ASSETS: Fetcher;
  ENVIRONMENT: string;            // local | staging | production
  VIEW_AS?: string;               // open view-only preview: the demo user everyone sees (staging only, never production)
  VIEW_UNTIL?: string;            // last day (YYYY-MM-DD, Kampala) the open preview works; after it, sign-in is required again
  DEV_AUTH?: string;              // "1" enables the demo account picker. Honoured only when ENVIRONMENT is local.
  ACCESS_TEAM_DOMAIN?: string;    // <team>.cloudflareaccess.com
  ACCESS_AUD?: string;            // Access application audience tag
  BOOTSTRAP_ADMIN_EMAIL?: string; // first administrator, provisioned on first sign-in when no real admin exists
}

export interface SessionUser { id: string; email: string | null; name: string; shortName: string; initials: string; jobTitle: string; isDemo: boolean }
export interface CompanyRow { id: string; slug: string; name: string; mark: string; descriptor: string; accent: string; relationship: string; status: string }

/** Everything the request is allowed to do. Built once per request from the memberships table. */
export class Access {
  constructor(
    readonly user: SessionUser,
    readonly companies: CompanyRow[],
    private readonly groupWide: Set<string>,
    private readonly byCompany: Map<string, Set<string>>,
    readonly roles: { roleId: string; companyId: string | null }[],
  ) {}
  can(permission: string, companyId: string): boolean {
    return this.groupWide.has(permission) || (this.byCompany.get(companyId)?.has(permission) ?? false);
  }
  /** Companies in which the user holds this permission. Used as the WHERE scope of every list query. */
  companyIds(permission: string): string[] {
    return this.companies.filter((c) => this.can(permission, c.id)).map((c) => c.id);
  }
  canAnywhere(permission: string) { return this.companyIds(permission).length > 0; }
  /** Companies the user belongs to in any role. */
  visibleCompanies(): CompanyRow[] {
    const any = this.roles.some((r) => r.companyId === null);
    return any ? this.companies : this.companies.filter((c) => this.byCompany.has(c.id));
  }
  /** 403 when the record is visible but the action is not allowed. */
  require(permission: string, companyId: string) {
    if (!this.can(permission, companyId)) fail(403, 'forbidden', `Your role does not allow this (${permission}).`);
  }
  /** 404, not 403, so that guessing an id never confirms a record exists in another company. */
  requireVisible(permission: string, companyId: string | undefined | null) {
    if (!companyId || !this.can(permission, companyId)) fail(404, 'not_found', 'Record not found.');
  }
  permissionMap() {
    const out: Record<string, string[]> = {};
    for (const c of this.companies) {
      const set = new Set<string>([...this.groupWide, ...(this.byCompany.get(c.id) ?? [])]);
      if (set.size) out[c.id] = [...set].sort();
    }
    return out;
  }
}

export type Vars = { access: Access; requestId: string };
export type Ctx = Context<{ Bindings: Env; Variables: Vars }>;

export function fail(status: 400 | 401 | 403 | 404 | 409 | 422 | 503, code: string, message: string, extra: Record<string, unknown> = {}): never {
  throw new HTTPException(status, { res: Response.json({ error: { code, message, ...extra } }, { status }) });
}

export const newId = () => crypto.randomUUID();
export const nowIso = () => new Date().toISOString();
export const today = () => businessToday();
export const placeholders = (n: number) => Array.from({ length: n }, () => '?').join(', ');

/** snake_case row → camelCase object for the API. */
export function camel<T = Record<string, unknown>>(row: Record<string, unknown>): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) out[k.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase())] = v;
  return out as T;
}

// ── input validation: every field is checked on the server, whatever the browser sent ──
export class Input {
  constructor(private readonly body: Record<string, unknown>) {}
  static async from(c: Ctx) {
    let body: unknown;
    try { body = await c.req.json(); } catch { fail(400, 'invalid_json', 'The request body must be JSON.'); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) fail(400, 'invalid_json', 'The request body must be a JSON object.');
    return new Input(body as Record<string, unknown>);
  }
  has(key: string) { return key in this.body && this.body[key] !== undefined; }
  /** The value as sent, unvalidated. For checks that inspect input before it is parsed. */
  raw(key: string): unknown { return this.body[key]; }
  text(key: string, opts: { required?: boolean; max?: number } = {}): string {
    const v = this.body[key];
    if (v === undefined || v === null || v === '') { if (opts.required) fail(422, 'required', `${key} is required.`, { field: key }); return ''; }
    if (typeof v !== 'string') fail(422, 'invalid', `${key} must be text.`, { field: key });
    const s = v.trim();
    if (opts.required && !s) fail(422, 'required', `${key} is required.`, { field: key });
    if (s.length > (opts.max ?? 2000)) fail(422, 'too_long', `${key} is too long.`, { field: key });
    return s;
  }
  date(key: string, opts: { required?: boolean } = {}): string | null {
    const v = this.body[key];
    if (v === undefined || v === null || v === '') { if (opts.required) fail(422, 'required', `${key} is required.`, { field: key }); return null; }
    if (!isIsoDate(v)) fail(422, 'invalid_date', `${key} must be a date (YYYY-MM-DD).`, { field: key });
    return v;
  }
  oneOf<T extends string>(key: string, allowed: readonly T[], fallback?: T): T {
    const v = this.body[key];
    if ((v === undefined || v === null || v === '') && fallback !== undefined) return fallback;
    if (typeof v !== 'string' || !allowed.includes(v as T)) fail(422, 'invalid_choice', `${key} must be one of: ${allowed.join(', ')}.`, { field: key });
    return v as T;
  }
  currency(key = 'currency'): Currency {
    const v = this.body[key] ?? 'UGX';
    if (!isCurrency(v)) fail(422, 'invalid_currency', `${key} is not a supported currency.`, { field: key });
    return v;
  }
  /** Integer minor units, or null when the amount is not recorded. Never a float. */
  money(key: string, currency: Currency, opts: { required?: boolean; positive?: boolean } = {}): number | null {
    const v = this.body[key];
    if (v === undefined || v === null || v === '') { if (opts.required) fail(422, 'required', `${key} is required.`, { field: key }); return null; }
    const minor = parseMinor(v, currency);
    if (minor === null) fail(422, 'invalid_amount', `${key} must be a whole amount in ${currency} minor units.`, { field: key });
    if (opts.positive && minor <= 0) fail(422, 'invalid_amount', `${key} must be greater than zero.`, { field: key });
    return minor;
  }
  int(key: string, opts: { required?: boolean; min?: number; max?: number } = {}): number | null {
    const v = this.body[key];
    if (v === undefined || v === null || v === '') { if (opts.required) fail(422, 'required', `${key} is required.`, { field: key }); return null; }
    if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < (opts.min ?? -Infinity) || v > (opts.max ?? Infinity)) fail(422, 'invalid', `${key} must be a whole number.`, { field: key });
    return v;
  }
  bool(key: string) { return this.body[key] === true; }
  id(key: string, opts: { required?: boolean } = {}): string | null {
    const v = this.body[key];
    if (v === undefined || v === null || v === '') { if (opts.required) fail(422, 'required', `${key} is required.`, { field: key }); return null; }
    if (typeof v !== 'string' || v.length > 64) fail(422, 'invalid', `${key} is not a valid id.`, { field: key });
    return v;
  }
}

// ── audit + activity. Returned as prepared statements so they commit in the same batch as the change. ──
export function auditStmt(c: Ctx, a: { action: string; entityType: string; entityId: string; companyId: string | null; before?: unknown; after?: unknown; reason?: string; origin?: 'manual' | 'automation' | 'import'; actorId?: string | null }) {
  return c.env.DB.prepare(
    `INSERT INTO audit_logs (id, actor_user_id, company_id, action, entity_type, entity_id, before_json, after_json, reason, origin, request_id, at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
  ).bind(newId(), a.actorId === undefined ? c.get('access').user.id : a.actorId, a.companyId, a.action, a.entityType, a.entityId,
    a.before === undefined ? null : JSON.stringify(a.before), a.after === undefined ? null : JSON.stringify(a.after), a.reason ?? '', a.origin ?? 'manual', c.get('requestId'), nowIso());
}

export function activityStmt(c: Ctx, e: { companyId: string; summary: string; entityType?: string; entityId?: string; kind?: string; origin?: 'manual' | 'automation' | 'import' }) {
  const u = c.get('access').user;
  return c.env.DB.prepare(
    `INSERT INTO activity_events (id, company_id, actor_user_id, actor_label, summary, entity_type, entity_id, kind, origin, at) VALUES (?,?,?,?,?,?,?,?,?,?)`,
  ).bind(newId(), e.companyId, u.id, u.shortName || u.name, e.summary, e.entityType ?? '', e.entityId ?? '', e.kind ?? 'bid', e.origin ?? 'manual', nowIso());
}

export function notifyStmt(c: Ctx, n: { userId: string; companyId: string; kind: string; title: string; body?: string; relatedType?: string; relatedId?: string }) {
  // Email delivery is not connected yet (Phase 4): the row records that honestly as 'skipped'.
  return c.env.DB.prepare(
    `INSERT INTO notifications (id, user_id, company_id, kind, title, body, related_type, related_id, email_status) VALUES (?,?,?,?,?,?,?,?,'skipped')`,
  ).bind(newId(), n.userId, n.companyId, n.kind, n.title, n.body ?? '', n.relatedType ?? '', n.relatedId ?? '');
}

/** Active users holding a permission in a company (for routing notifications). */
export async function usersWith(c: Ctx, permission: string, companyId: string): Promise<string[]> {
  const { results } = await c.env.DB.prepare(
    `SELECT DISTINCT u.id FROM users u JOIN memberships m ON m.user_id = u.id JOIN role_permissions rp ON rp.role_id = m.role_id
     WHERE u.status = 'active' AND rp.permission_id = ? AND (m.company_id IS NULL OR m.company_id = ?)`,
  ).bind(permission, companyId).all<{ id: string }>();
  return results.map((r) => r.id);
}

/** A user may be assigned work in a company only if they belong to it (or hold a group-wide role). */
export async function assertAssignable(c: Ctx, userId: string | null, companyId: string) {
  if (!userId) return;
  const row = await c.env.DB.prepare(
    `SELECT 1 FROM users u JOIN memberships m ON m.user_id = u.id WHERE u.id = ? AND u.status != 'deactivated' AND (m.company_id IS NULL OR m.company_id = ?) LIMIT 1`,
  ).bind(userId, companyId).first();
  if (!row) fail(422, 'invalid_owner', 'That person is not a member of this company.', { field: 'ownerUserId' });
}
