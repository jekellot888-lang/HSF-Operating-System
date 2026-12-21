import { Hono } from 'hono';
import { fullNameOf, guessKind } from '../../shared/buyers';
import { Input, auditStmt, camel, fail, newId, nowIso, placeholders, today, type Ctx, type Env, type Vars } from '../core';

// The bids feed (what the sources brought in lately), the buyers register (procuring entities, with their
// marks and logos) and single-notification reads.

export const feed = new Hono<{ Bindings: Env; Variables: Vars }>();

export const BUYER_KINDS = ['ministry', 'agency', 'local', 'institution', 'other'] as const;
export type BuyerKind = (typeof BUYER_KINDS)[number];
const LOGO_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const MAX_LOGO = 2 * 1024 * 1024;

export { guessKind };
const key = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();

/** Notices this user may see: public ones, and supplier alerts for their own companies. */
const noticeScope = (ids: string[]) => `(private_company IS NULL OR private_company IN (${placeholders(ids.length)}))`;

feed.get('/feed', async (c) => {
  const a = c.get('access'), db = c.env.DB, ids = a.companyIds('opportunity.view');
  if (!ids.length) fail(403, 'forbidden', 'No tender access.');
  const since = new Date(Date.now() - 14 * 864e5).toISOString();
  const [notices, reviews, sources, morning] = await db.batch([
    db.prepare(`SELECT id, title, buyer, source, url, category, deadline, published, seen FROM watch_notices WHERE ${noticeScope(ids)} AND seen >= ? AND (deadline IS NULL OR deadline >= ?) ORDER BY seen DESC, published DESC LIMIT 40`).bind(...ids, since, today()),
    db.prepare(`SELECT notice_id, company_id, reason, status FROM watch_reviews WHERE company_id IN (${placeholders(ids.length)})`).bind(...ids),
    db.prepare(`SELECT source, checked, state, scanned, accepted, detail FROM watch_sources ORDER BY source`),
    db.prepare(`SELECT at FROM audit_logs WHERE action = 'digest.morning' ORDER BY seq DESC LIMIT 1`),
  ]);
  const R = reviews.results as { notice_id: string; company_id: string; reason: string; status: string }[];
  return c.json({
    notices: (notices.results as Record<string, unknown>[]).map((n) => ({ ...camel<Record<string, unknown>>(n), matches: R.filter((r) => r.notice_id === n.id).map((r) => ({ companyId: r.company_id, reason: r.reason, status: r.status })) })),
    sources: (sources.results as Record<string, unknown>[]).map((x) => camel(x)),
    morningAt: (morning.results[0] as { at?: string } | undefined)?.at ?? null,
  });
});

// ── buyers ──
type Agg = { name: string; names: Map<string, number>; bids: number; open: number; won: number; lost: number; companyIds: Set<string>; notices: number; latest: string | null; recent: Record<string, unknown>[] };

async function buyerList(c: Ctx) {
  const a = c.get('access'), db = c.env.DB, ids = a.companyIds('opportunity.view');
  if (!ids.length) return [];
  const [opps, notices, extra] = await db.batch([
    db.prepare(`SELECT entity_name, company_id, stage_id, deadline_on FROM opportunities WHERE company_id IN (${placeholders(ids.length)}) AND discovery_status = 'active' AND trim(entity_name) != ''`).bind(...ids),
    db.prepare(`SELECT id, title, buyer, source, url, deadline, seen FROM watch_notices WHERE ${noticeScope(ids)} AND trim(buyer) != '' AND (deadline IS NULL OR deadline >= ?) ORDER BY seen DESC`).bind(...ids, today()),
    db.prepare(`SELECT * FROM buyers`),
  ]);
  const by = new Map<string, Agg>();
  const at = (name: string) => { const k = key(name); let g = by.get(k); if (!g) by.set(k, (g = { name: name.trim(), names: new Map(), bids: 0, open: 0, won: 0, lost: 0, companyIds: new Set(), notices: 0, latest: null, recent: [] })); g.names.set(name.trim(), (g.names.get(name.trim()) ?? 0) + 1); return g; };
  for (const o of opps.results as { entity_name: string; company_id: string; stage_id: string; deadline_on: string | null }[]) {
    const g = at(o.entity_name); g.bids++; g.companyIds.add(o.company_id);
    if (o.stage_id === 'won') g.won++; else if (o.stage_id === 'lost') g.lost++; else g.open++;
    if (o.deadline_on && (!g.latest || o.deadline_on > g.latest)) g.latest = o.deadline_on;
  }
  for (const n of notices.results as { id: string; title: string; buyer: string; source: string; url: string; deadline: string | null; seen: string }[]) {
    const g = at(n.buyer); g.notices++; if (g.recent.length < 5) g.recent.push(camel(n));
  }
  const over = new Map((extra.results as Record<string, unknown>[]).map((b) => [key(String(b.name)), b]));
  return [...by.entries()].map(([k, g]) => {
    const name = [...g.names.entries()].sort((x, y) => y[1] - x[1])[0][0], b = over.get(k);
    return {
      key: k, name, fullName: fullNameOf(name), id: (b?.id as string) ?? null, shortName: (b?.short_name as string) ?? '', kind: ((b?.kind as string) || guessKind(name)) as BuyerKind, kindSet: !!b?.kind,
      website: (b?.website as string) ?? '', logo: b?.logo_key ? `/api/buyers/${b.id}/logo?v=${encodeURIComponent(String(b.updated_at))}` : null,
      bids: g.bids, open: g.open, won: g.won, lost: g.lost, companyIds: [...g.companyIds], notices: g.notices, latestDeadline: g.latest, recent: g.recent,
    };
  }).sort((x, y) => y.bids + y.notices - (x.bids + x.notices) || x.name.localeCompare(y.name));
}

const canBrand = (c: Ctx) => { const a = c.get('access'); return a.canAnywhere('opportunity.create') || a.canAnywhere('approval.decide'); };

feed.get('/buyers', async (c) => {
  if (!c.get('access').canAnywhere('opportunity.view')) fail(403, 'forbidden', 'No tender access.');
  return c.json({ buyers: await buyerList(c), canEdit: canBrand(c) });
});

/** The buyer row for a name this user can see, created on first edit. */
async function ownBuyer(c: Ctx, name: string) {
  if (!canBrand(c)) fail(403, 'forbidden', 'Your role does not allow changing buyer details.');
  const list = await buyerList(c), found = list.find((b) => b.key === key(name));
  if (!found) fail(404, 'not_found', 'That buyer is not among your bids or notices.');
  let row = await c.env.DB.prepare(`SELECT * FROM buyers WHERE name = ?`).bind(found!.name).first<Record<string, unknown> & { id: string }>();
  if (!row) {
    const id = newId();
    await c.env.DB.prepare(`INSERT INTO buyers (id, name, updated_by) VALUES (?, ?, ?)`).bind(id, found!.name, c.get('access').user.id).run();
    row = { id, name: found!.name, short_name: '', kind: '', website: '', logo_key: null };
  }
  return row;
}

feed.patch('/buyers', async (c: Ctx) => {
  const input = await Input.from(c), row = await ownBuyer(c, input.text('name', { required: true, max: 200 })), f: Record<string, unknown> = {};
  if (input.has('shortName')) { f.short_name = input.text('shortName', { max: 12 }); if (f.short_name && !/^[\p{L}\p{N}&.\- ]+$/u.test(f.short_name as string)) fail(422, 'invalid', 'Use letters and numbers for the short name.', { field: 'shortName' }); }
  if (input.has('kind')) f.kind = input.oneOf('kind', ['', ...BUYER_KINDS] as const, '');
  if (input.has('website')) { const w = input.text('website', { max: 200 }).replace(/\/+$/, ''); if (w && !/^(https?:\/\/)?[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i.test(w)) fail(422, 'invalid_url', 'Give the website address, e.g. health.go.ug.', { field: 'website' }); f.website = w; }
  if (!Object.keys(f).length) fail(422, 'nothing_to_change', 'Nothing to update.');
  await c.env.DB.batch([
    c.env.DB.prepare(`UPDATE buyers SET ${Object.keys(f).map((k) => `${k} = ?`).join(', ')}, updated_by = ?, updated_at = ? WHERE id = ?`).bind(...Object.values(f), c.get('access').user.id, nowIso(), row.id),
    auditStmt(c, { action: 'buyer.update', entityType: 'buyer', entityId: row.id, companyId: null, before: Object.fromEntries(Object.keys(f).map((k) => [k, row[k]])), after: f }),
  ]);
  return c.json({ ok: true });
});

feed.post('/buyers/logo', async (c: Ctx) => {
  const row = await ownBuyer(c, c.req.query('name') ?? '');
  const type = (c.req.header('Content-Type') ?? '').split(';')[0].trim().toLowerCase();
  if (!LOGO_TYPES.has(type)) fail(422, 'file_type', 'Upload the logo as a PNG, JPEG or WebP picture.');
  if (Number(c.req.header('Content-Length') ?? '0') > MAX_LOGO) fail(422, 'file_too_large', 'Logos can be up to 2 MB.');
  const body = await c.req.arrayBuffer();
  if (!body.byteLength) fail(422, 'empty_file', 'That file is empty.');
  if (body.byteLength > MAX_LOGO) fail(422, 'file_too_large', 'Logos can be up to 2 MB.');
  const k = `buyers/${row.id}/${newId()}`;
  await c.env.DOCS.put(k, body, { httpMetadata: { contentType: type } });
  await c.env.DB.batch([
    c.env.DB.prepare(`UPDATE buyers SET logo_key = ?, logo_type = ?, updated_by = ?, updated_at = ? WHERE id = ?`).bind(k, type, c.get('access').user.id, nowIso(), row.id),
    auditStmt(c, { action: 'buyer.logo', entityType: 'buyer', entityId: row.id, companyId: null, after: { sizeBytes: body.byteLength, contentType: type } }),
  ]);
  if (row.logo_key) await c.env.DOCS.delete(String(row.logo_key));
  return c.json({ ok: true }, 201);
});

feed.delete('/buyers/logo', async (c: Ctx) => {
  const row = await ownBuyer(c, c.req.query('name') ?? '');
  if (!row.logo_key) return c.json({ ok: true });
  await c.env.DB.batch([
    c.env.DB.prepare(`UPDATE buyers SET logo_key = NULL, logo_type = NULL, updated_by = ?, updated_at = ? WHERE id = ?`).bind(c.get('access').user.id, nowIso(), row.id),
    auditStmt(c, { action: 'buyer.logo.remove', entityType: 'buyer', entityId: row.id, companyId: null }),
  ]);
  await c.env.DOCS.delete(String(row.logo_key));
  return c.json({ ok: true });
});

feed.get('/buyers/:id/logo', async (c: Ctx) => {
  if (!c.get('access').canAnywhere('opportunity.view')) fail(404, 'not_found', 'Record not found.');
  const row = await c.env.DB.prepare(`SELECT logo_key, logo_type FROM buyers WHERE id = ?`).bind(c.req.param('id')).first<{ logo_key: string | null; logo_type: string }>();
  const obj = row?.logo_key ? await c.env.DOCS.get(row.logo_key) : null;
  if (!obj) fail(404, 'not_found', 'No logo on file.');
  return new Response(obj!.body, { headers: { 'Content-Type': row!.logo_type, 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'" } });
});

// ── one notification read ──
feed.post('/notifications/:id/read', async (c) => {
  await c.env.DB.prepare(`UPDATE notifications SET read_at = ? WHERE id = ? AND user_id = ? AND read_at IS NULL`).bind(nowIso(), c.req.param('id'), c.get('access').user.id).run();
  return c.json({ ok: true });
});
