import { Hono } from 'hono';
import { Input, activityStmt, auditStmt, camel, fail, newId, nowIso, placeholders, type Access, type Ctx, type Env, type Vars } from '../core';

// The contacts pad: organisations the group deals with (suppliers, partners, distributors…), their people,
// the portfolio companies that work with each, and their catalogues. Visibility follows those company links:
// anyone who can see a linked company's bids sees the organisation. Adding and editing follow the deal rule:
// bid creators, and whoever makes the Chairman's calls.
//
// Also the register of the portfolio companies' own mailboxes. Domains sit on cPanel and mail on Microsoft 365
// (Exchange); a mailbox is checked through Microsoft Graph with an app registration whose keys are Worker secrets.

export const directory = new Hono<{ Bindings: Env; Variables: Vars }>();

export const PARTY_KINDS = ['supplier', 'partner', 'distributor', 'client', 'advisor', 'other'] as const;
export const MAIL_PROVIDERS = ['exchange', 'cpanel', 'google', 'other'] as const;
export const GRAPH_SECRETS = ['MS_GRAPH_TENANT_ID', 'MS_GRAPH_CLIENT_ID', 'MS_GRAPH_CLIENT_SECRET'] as const;
/** Catalogue files: documents and pictures only, never anything a browser would run. */
const FILE_TYPES: Record<string, string> = {
  'application/pdf': 'pdf', 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'text/csv': 'csv',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx', 'application/vnd.ms-excel': 'xls',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx', 'application/msword': 'doc',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
};
const INLINE = new Set(['application/pdf', 'image/png', 'image/jpeg', 'image/webp']);
export const MAX_FILE = 25 * 1024 * 1024;

const EMAIL = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;
const PHONE = /^[+\d][\d\s()./-]{4,39}$/;

const canEdit = (a: Access, companyId: string) => a.can('opportunity.create', companyId) || a.can('approval.decide', companyId);
const canManageMail = (a: Access, companyId: string) => a.can('approval.decide', companyId) || a.can('system.admin', companyId);

function email(input: Input, key: string) {
  const v = input.text(key, { max: 160 });
  if (v && !EMAIL.test(v)) fail(422, 'invalid_email', 'That is not an email address.', { field: key });
  return v.toLowerCase();
}
function phone(input: Input, key: string) {
  const v = input.text(key, { max: 40 });
  if (v && !PHONE.test(v)) fail(422, 'invalid_phone', 'Use digits, spaces and an optional leading +, e.g. +256 700 000000.', { field: key });
  return v;
}
function website(input: Input) {
  const v = input.text('website', { max: 200 }).replace(/\/+$/, '');
  if (v && !/^(https?:\/\/)?[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i.test(v)) fail(422, 'invalid_url', 'Give the website address, e.g. example.co.ug.', { field: 'website' });
  return v;
}
function companyList(input: Input, key = 'companyIds') {
  const v = input.raw(key);
  if (!Array.isArray(v) || v.some((x) => typeof x !== 'string' || x.length > 64)) fail(422, 'invalid', 'Choose the companies that work with this organisation.', { field: key });
  return [...new Set(v as string[])];
}

type Party = Record<string, unknown> & { id: string; name: string; companyIds: string[] };

/** The organisation and its company links, or 404 when none of its companies is visible to this user. */
async function loadParty(c: Ctx, id: string): Promise<Party> {
  const a = c.get('access'), db = c.env.DB;
  const [p, links] = await db.batch([db.prepare(`SELECT * FROM parties WHERE id = ?`).bind(id), db.prepare(`SELECT company_id FROM party_companies WHERE party_id = ?`).bind(id)]);
  const row = (p.results as Record<string, unknown>[])[0], companyIds = (links.results as { company_id: string }[]).map((x) => x.company_id);
  if (!row || !companyIds.some((co) => a.can('opportunity.view', co))) fail(404, 'not_found', 'Record not found.');
  return { ...(row as Record<string, unknown>), id: String(row.id), name: String(row.name), companyIds };
}
function requireEdit(a: Access, p: Party) {
  if (!p.companyIds.some((co) => canEdit(a, co))) fail(403, 'forbidden', 'Your role does not allow editing this contact.');
}
const home = (a: Access, p: Party) => p.companyIds.find((co) => a.can('opportunity.view', co)) ?? p.companyIds[0];

// ── read ──
directory.get('/directory', async (c) => {
  const a = c.get('access'), db = c.env.DB, ids = a.companyIds('opportunity.view'), vis = a.visibleCompanies().map((x) => x.id);
  const env = c.env as unknown as Record<string, unknown>, missing = GRAPH_SECRETS.filter((k) => !(typeof env[k] === 'string' && (env[k] as string).length));
  const [parties, links, people, files, mail] = await db.batch([
    ids.length ? db.prepare(`SELECT DISTINCT p.* FROM parties p JOIN party_companies pc ON pc.party_id = p.id WHERE pc.company_id IN (${placeholders(ids.length)}) ORDER BY p.name COLLATE NOCASE`).bind(...ids) : db.prepare(`SELECT * FROM parties WHERE 0`),
    db.prepare(`SELECT * FROM party_companies`),
    db.prepare(`SELECT * FROM party_people ORDER BY created_at`),
    db.prepare(`SELECT id, party_id, name, content_type, size_bytes, uploaded_by, created_at FROM party_files ORDER BY created_at DESC`),
    vis.length ? db.prepare(`SELECT * FROM mailboxes WHERE company_id IN (${placeholders(vis.length)}) ORDER BY address`).bind(...vis) : db.prepare(`SELECT * FROM mailboxes WHERE 0`),
  ]);
  const P = parties.results as Record<string, unknown>[], seen = new Set(P.map((p) => p.id));
  const by = <T extends { party_id: string }>(rows: T[]) => { const m = new Map<string, Record<string, unknown>[]>(); rows.filter((r) => seen.has(r.party_id)).forEach((r) => m.set(r.party_id, [...(m.get(r.party_id) ?? []), camel(r)])); return m; };
  const L = by(links.results as { party_id: string }[]), Pe = by(people.results as { party_id: string }[]), F = by(files.results as { party_id: string }[]);
  return c.json({
    parties: P.map((p) => {
      const all = (L.get(p.id as string) ?? []).map((x) => x.companyId as string);
      return { ...camel<Record<string, unknown>>(p), companyIds: all.filter((co) => vis.includes(co)), people: Pe.get(p.id as string) ?? [], files: F.get(p.id as string) ?? [], canEdit: all.some((co) => canEdit(a, co)) };
    }),
    mailboxes: (mail.results as Record<string, unknown>[]).map((m) => camel(m)),
    exchange: { ready: missing.length === 0, missing },
    editCompanyIds: a.companies.filter((co) => canEdit(a, co.id)).map((co) => co.id),
    mailCompanyIds: a.companies.filter((co) => canManageMail(a, co.id)).map((co) => co.id),
  });
});

// ── organisations ──
function partyFields(input: Input, partial: boolean) {
  const f: Record<string, unknown> = {};
  const want = (k: string) => !partial || input.has(k);
  if (want('name')) f.name = input.text('name', { required: true, max: 160 });
  if (want('kind')) f.kind = input.oneOf('kind', PARTY_KINDS, partial ? undefined : 'supplier');
  if (want('summary')) f.summary = input.text('summary', { max: 2000 });
  if (want('offers')) f.offers = input.text('offers', { max: 2000 });
  if (want('location')) f.location = input.text('location', { max: 160 });
  if (want('website')) f.website = website(input);
  if (want('email')) f.email = email(input, 'email');
  if (want('phone')) f.phone = phone(input, 'phone');
  if (want('notes')) f.notes = input.text('notes', { max: 2000 });
  return f;
}

directory.post('/directory/parties', async (c: Ctx) => {
  const a = c.get('access'), db = c.env.DB, input = await Input.from(c);
  const cos = companyList(input);
  if (!cos.length) fail(422, 'required', 'Choose at least one company that works with this organisation.', { field: 'companyIds' });
  for (const co of cos) { a.requireVisible('opportunity.view', co); if (!canEdit(a, co)) fail(403, 'forbidden', 'Your role does not allow adding contacts for that company.'); }
  const row = { id: newId(), ...partyFields(input, false), created_by: a.user.id } as unknown as Record<string, unknown> & { id: string; name: string };
  await db.batch([
    db.prepare(`INSERT INTO parties (${Object.keys(row).join(', ')}) VALUES (${placeholders(Object.keys(row).length)})`).bind(...Object.values(row)),
    ...cos.map((co) => db.prepare(`INSERT INTO party_companies (party_id, company_id) VALUES (?, ?)`).bind(row.id, co)),
    auditStmt(c, { action: 'party.create', entityType: 'party', entityId: row.id, companyId: cos[0], after: { ...row, companyIds: cos } }),
    activityStmt(c, { companyId: cos[0], summary: `added ${row.name} to contacts`, entityType: 'party', entityId: row.id, kind: 'new' }),
  ]);
  return c.json({ id: row.id }, 201);
});

directory.patch('/directory/parties/:id', async (c: Ctx) => {
  const a = c.get('access'), db = c.env.DB, input = await Input.from(c), p = await loadParty(c, c.req.param('id')!);
  requireEdit(a, p);
  const f = partyFields(input, true);
  if (input.has('status')) f.status = input.oneOf('status', ['active', 'archived'] as const);
  const stmts: D1PreparedStatement[] = [];
  let after = p.companyIds;
  if (input.has('companyIds')) {
    const want = companyList(input), add = want.filter((x) => !p.companyIds.includes(x)), drop = p.companyIds.filter((x) => !want.includes(x));
    for (const co of [...add, ...drop]) if (!canEdit(a, co)) fail(403, 'forbidden', 'Your role does not allow changing which companies work with this contact.');
    after = want;
    if (!after.length) fail(422, 'required', 'Keep at least one company linked.', { field: 'companyIds' });
    stmts.push(...add.map((co) => db.prepare(`INSERT INTO party_companies (party_id, company_id) VALUES (?, ?)`).bind(p.id, co)), ...drop.map((co) => db.prepare(`DELETE FROM party_companies WHERE party_id = ? AND company_id = ?`).bind(p.id, co)));
  }
  if (!Object.keys(f).length && !stmts.length) fail(422, 'nothing_to_change', 'Nothing to update.');
  if (Object.keys(f).length) stmts.unshift(db.prepare(`UPDATE parties SET ${Object.keys(f).map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`).bind(...Object.values(f), nowIso(), p.id));
  await db.batch([...stmts, auditStmt(c, { action: f.status === 'archived' ? 'party.archive' : 'party.update', entityType: 'party', entityId: p.id, companyId: home(a, p), before: { ...Object.fromEntries(Object.keys(f).map((k) => [k, p[k]])), companyIds: p.companyIds }, after: { ...f, companyIds: after } })]);
  return c.json({ ok: true });
});

// ── people at an organisation ──
function personFields(input: Input, partial: boolean) {
  const f: Record<string, unknown> = {}, want = (k: string) => !partial || input.has(k);
  if (want('name')) f.name = input.text('name', { required: true, max: 120 });
  if (want('role')) f.role = input.text('role', { max: 120 });
  if (want('email')) f.email = email(input, 'email');
  if (want('phone')) f.phone = phone(input, 'phone');
  if (want('notes')) f.notes = input.text('notes', { max: 1000 });
  return f;
}

directory.post('/directory/parties/:id/people', async (c: Ctx) => {
  const a = c.get('access'), db = c.env.DB, input = await Input.from(c), p = await loadParty(c, c.req.param('id')!);
  requireEdit(a, p);
  const row = { id: newId(), party_id: p.id, ...personFields(input, false) };
  await db.batch([
    db.prepare(`INSERT INTO party_people (${Object.keys(row).join(', ')}) VALUES (${placeholders(Object.keys(row).length)})`).bind(...Object.values(row)),
    auditStmt(c, { action: 'party.person.add', entityType: 'party', entityId: p.id, companyId: home(a, p), after: row }),
  ]);
  return c.json({ id: row.id }, 201);
});

async function loadPerson(c: Ctx) {
  const row = await c.env.DB.prepare(`SELECT * FROM party_people WHERE id = ?`).bind(c.req.param('id')).first<Record<string, unknown> & { id: string; party_id: string }>();
  if (!row) fail(404, 'not_found', 'Record not found.');
  const p = await loadParty(c, row!.party_id);
  requireEdit(c.get('access'), p);
  return { row: row!, p };
}

directory.patch('/directory/people/:id', async (c: Ctx) => {
  const input = await Input.from(c), { row, p } = await loadPerson(c), db = c.env.DB, f = personFields(input, true);
  if (!Object.keys(f).length) fail(422, 'nothing_to_change', 'Nothing to update.');
  await db.batch([
    db.prepare(`UPDATE party_people SET ${Object.keys(f).map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).bind(...Object.values(f), row.id),
    auditStmt(c, { action: 'party.person.update', entityType: 'party', entityId: p.id, companyId: home(c.get('access'), p), before: Object.fromEntries(Object.keys(f).map((k) => [k, row[k]])), after: f }),
  ]);
  return c.json({ ok: true });
});

directory.delete('/directory/people/:id', async (c: Ctx) => {
  const { row, p } = await loadPerson(c), db = c.env.DB;
  await db.batch([db.prepare(`DELETE FROM party_people WHERE id = ?`).bind(row.id), auditStmt(c, { action: 'party.person.remove', entityType: 'party', entityId: p.id, companyId: home(c.get('access'), p), before: row })]);
  return c.json({ ok: true });
});

// ── catalogue files (R2) ──
directory.post('/directory/parties/:id/files', async (c: Ctx) => {
  const a = c.get('access'), db = c.env.DB, p = await loadParty(c, c.req.param('id')!);
  requireEdit(a, p);
  const type = (c.req.header('Content-Type') ?? '').split(';')[0].trim().toLowerCase();
  if (!FILE_TYPES[type]) fail(422, 'file_type', 'Upload a PDF, a picture (PNG, JPEG, WebP), or a Word, Excel, PowerPoint or CSV file.');
  const declared = Number(c.req.header('Content-Length') ?? '0');
  if (declared > MAX_FILE) fail(422, 'file_too_large', 'Files can be up to 25 MB.');
  const name = (c.req.query('name') ?? '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').trim().slice(0, 160) || `catalogue.${FILE_TYPES[type]}`;
  const body = await c.req.arrayBuffer();
  if (!body.byteLength) fail(422, 'empty_file', 'That file is empty.');
  if (body.byteLength > MAX_FILE) fail(422, 'file_too_large', 'Files can be up to 25 MB.');
  const id = newId(), key = `catalogue/${p.id}/${id}`;
  await c.env.DOCS.put(key, body, { httpMetadata: { contentType: type }, customMetadata: { name, partyId: p.id } });
  const row = { id, party_id: p.id, name, content_type: type, size_bytes: body.byteLength, r2_key: key, uploaded_by: a.user.id };
  try {
    await db.batch([
      db.prepare(`INSERT INTO party_files (${Object.keys(row).join(', ')}) VALUES (${placeholders(Object.keys(row).length)})`).bind(...Object.values(row)),
      auditStmt(c, { action: 'party.file.add', entityType: 'party', entityId: p.id, companyId: home(a, p), after: { id, name, contentType: type, sizeBytes: body.byteLength } }),
    ]);
  } catch (e) { await c.env.DOCS.delete(key); throw e; }
  return c.json({ id, name, sizeBytes: body.byteLength }, 201);
});

async function loadFile(c: Ctx) {
  const row = await c.env.DB.prepare(`SELECT * FROM party_files WHERE id = ?`).bind(c.req.param('id')).first<{ id: string; party_id: string; name: string; content_type: string; r2_key: string; size_bytes: number }>();
  if (!row) fail(404, 'not_found', 'Record not found.');
  return { row: row!, p: await loadParty(c, row!.party_id) };
}

directory.get('/directory/files/:id', async (c: Ctx) => {
  const { row } = await loadFile(c), obj = await c.env.DOCS.get(row.r2_key);
  if (!obj) fail(404, 'not_found', 'The file is missing from storage.');
  const disp = INLINE.has(row.content_type) && c.req.query('download') !== '1' ? 'inline' : 'attachment';
  return new Response(obj!.body, { headers: {
    'Content-Type': row.content_type, 'Content-Length': String(row.size_bytes), 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
    'Content-Disposition': `${disp}; filename*=UTF-8''${encodeURIComponent(row.name)}`,
  } });
});

directory.delete('/directory/files/:id', async (c: Ctx) => {
  const { row, p } = await loadFile(c), db = c.env.DB;
  requireEdit(c.get('access'), p);
  await db.batch([db.prepare(`DELETE FROM party_files WHERE id = ?`).bind(row.id), auditStmt(c, { action: 'party.file.remove', entityType: 'party', entityId: p.id, companyId: home(c.get('access'), p), before: { id: row.id, name: row.name } })]);
  await c.env.DOCS.delete(row.r2_key);
  return c.json({ ok: true });
});

// ── the portfolio companies' mailboxes ──
async function loadMailbox(c: Ctx) {
  const row = await c.env.DB.prepare(`SELECT * FROM mailboxes WHERE id = ?`).bind(c.req.param('id')).first<Record<string, unknown> & { id: string; company_id: string; address: string; provider: string }>();
  const a = c.get('access');
  if (!row || !a.visibleCompanies().some((co) => co.id === row.company_id)) fail(404, 'not_found', 'Record not found.');
  if (!canManageMail(a, row!.company_id)) fail(403, 'forbidden', 'Only the Chairman or a system administrator manages company mailboxes.');
  return row!;
}

directory.post('/mailboxes', async (c: Ctx) => {
  const a = c.get('access'), db = c.env.DB, input = await Input.from(c);
  const companyId = input.id('companyId', { required: true })!;
  if (!a.visibleCompanies().some((co) => co.id === companyId)) fail(404, 'not_found', 'Record not found.');
  if (!canManageMail(a, companyId)) fail(403, 'forbidden', 'Only the Chairman or a system administrator manages company mailboxes.');
  const address = email(input, 'address');
  if (!address) fail(422, 'required', 'address is required.', { field: 'address' });
  if (await db.prepare(`SELECT 1 FROM mailboxes WHERE address = ?`).bind(address).first()) fail(409, 'duplicate', 'That mailbox is already on the register.', { field: 'address' });
  const row = { id: newId(), company_id: companyId, address, purpose: input.text('purpose', { max: 160 }), provider: input.oneOf('provider', MAIL_PROVIDERS, 'exchange'), created_by: a.user.id };
  await db.batch([
    db.prepare(`INSERT INTO mailboxes (${Object.keys(row).join(', ')}) VALUES (${placeholders(Object.keys(row).length)})`).bind(...Object.values(row)),
    auditStmt(c, { action: 'mailbox.create', entityType: 'mailbox', entityId: row.id, companyId, after: row }),
  ]);
  return c.json({ id: row.id }, 201);
});

directory.patch('/mailboxes/:id', async (c: Ctx) => {
  const row = await loadMailbox(c), db = c.env.DB, input = await Input.from(c), f: Record<string, unknown> = {};
  if (input.has('purpose')) f.purpose = input.text('purpose', { max: 160 });
  if (input.has('provider')) { f.provider = input.oneOf('provider', MAIL_PROVIDERS); f.last_status = ''; f.unread_count = null; f.last_checked_at = null; }
  if (!Object.keys(f).length) fail(422, 'nothing_to_change', 'Nothing to update.');
  await db.batch([
    db.prepare(`UPDATE mailboxes SET ${Object.keys(f).map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`).bind(...Object.values(f), nowIso(), row.id),
    auditStmt(c, { action: 'mailbox.update', entityType: 'mailbox', entityId: row.id, companyId: row.company_id, before: Object.fromEntries(Object.keys(f).map((k) => [k, row[k]])), after: f }),
  ]);
  return c.json({ ok: true });
});

directory.delete('/mailboxes/:id', async (c: Ctx) => {
  const row = await loadMailbox(c), db = c.env.DB;
  await db.batch([db.prepare(`DELETE FROM mailboxes WHERE id = ?`).bind(row.id), auditStmt(c, { action: 'mailbox.remove', entityType: 'mailbox', entityId: row.id, companyId: row.company_id, before: row })]);
  return c.json({ ok: true });
});

/** Reaches a Microsoft 365 mailbox through Graph and records whether it answered and how much is unread. Reads no mail. */
directory.post('/mailboxes/:id/check', async (c: Ctx) => {
  const row = await loadMailbox(c), db = c.env.DB, env = c.env as unknown as Record<string, string | undefined>;
  if (row.provider !== 'exchange') fail(422, 'not_exchange', 'Only Microsoft 365 (Exchange) mailboxes can be checked from here.');
  const missing = GRAPH_SECRETS.filter((k) => !env[k]);
  if (missing.length) fail(503, 'not_connected', `Microsoft 365 is not connected yet. Store ${missing.join(', ')} as Worker secrets.`, { missing });
  let status = 'ok', unread: number | null = null;
  try {
    const tok = await fetch(`https://login.microsoftonline.com/${encodeURIComponent(env.MS_GRAPH_TENANT_ID!)}/oauth2/v2.0/token`, {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: env.MS_GRAPH_CLIENT_ID!, client_secret: env.MS_GRAPH_CLIENT_SECRET!, scope: 'https://graph.microsoft.com/.default', grant_type: 'client_credentials' }),
    });
    if (!tok.ok) status = 'Microsoft refused the app sign-in: check the tenant, client id and secret';
    else {
      const token = ((await tok.json()) as { access_token?: string }).access_token;
      const r = await fetch(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(row.address)}/mailFolders/inbox?$select=unreadItemCount`, { headers: { Authorization: `Bearer ${token}` } });
      if (r.ok) unread = ((await r.json()) as { unreadItemCount?: number }).unreadItemCount ?? null;
      else status = r.status === 404 ? 'No such mailbox in Microsoft 365' : r.status === 403 ? 'The app lacks Mail.ReadBasic.All permission or admin consent' : `Microsoft answered ${r.status}`;
    }
  } catch { status = 'Could not reach Microsoft'; }
  const at = nowIso();
  await db.batch([
    db.prepare(`UPDATE mailboxes SET last_checked_at = ?, last_status = ?, unread_count = ?, updated_at = ? WHERE id = ?`).bind(at, status, unread, at, row.id),
    auditStmt(c, { action: 'mailbox.check', entityType: 'mailbox', entityId: row.id, companyId: row.company_id, after: { status, unread } }),
  ]);
  return c.json({ status, unreadCount: unread, checkedAt: at });
});
