import { createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { beforeAll, expect, it } from 'vitest';
import worker from '../src/worker/index';
import type { Env } from '../src/worker/core';
import { digest } from '../src/worker/digest';
import { guessKind } from '../src/worker/routes/feed';
import { all, call, env, newOpportunity, one, seedFixtures } from './helpers';

async function raw(user: string, method: string, path: string, body?: BodyInit, headers: Record<string, string> = {}) {
  const ctx = createExecutionContext();
  const res = await worker.fetch(new Request(`http://hsf.test/api${path}`, { method, body, headers: { 'X-HSF-Client': 'web', Cookie: `hsf_dev_user=${user}`, ...headers } }) as never, env as Env, ctx);
  await waitOnExecutionContext(ctx);
  return res;
}
const notice = (id: string, buyer: string, extra: { private?: string; seen?: string; deadline?: string } = {}) =>
  env.DB.prepare(`INSERT INTO watch_notices (id, source, source_key, title, buyer, url, deadline, published, category, private_company, seen, changed) VALUES (?, 'PPDA', ?, ?, ?, 'https://gpp.ppda.go.ug/x', ?, NULL, 'works', ?, ?, ?)`)
    .bind(id, id, `Supply of transformers ${id}`, buyer, extra.deadline ?? '2027-03-01', extra.private ?? null, extra.seen ?? new Date().toISOString(), new Date().toISOString()).run();

beforeAll(async () => {
  await seedFixtures();
  await newOpportunity('bd-a', 'co-a', { entityName: 'Ministry of Energy and Mineral Development' });
  await newOpportunity('bd-a', 'co-a', { entityName: 'ministry of energy and mineral development ' });
  await env.DB.prepare(`INSERT INTO opportunities (id, company_id, code, title, entity_name, deadline_on) VALUES ('ob', 'co-b', 'BET-OPP-1', 'Road works', 'Wakiso District Local Government', '2027-01-15')`).run();
  await notice('n1', 'Uganda National Roads Authority');
  await notice('n2', 'Ministry of Energy and Mineral Development');
  await notice('n3', 'Beta private buyer', { private: 'co-b' });
  await notice('old', 'Old buyer', { seen: '2026-01-01T00:00:00.000Z' });
  await env.DB.prepare(`INSERT INTO watch_reviews (id, notice_id, company_id, department, reason, updated) VALUES ('r1', 'n1', 'co-a', 'procurement', 'transformers', ?)`).bind(new Date().toISOString()).run();
});

it('reads the kind of a buyer from its name until someone sets it', () => {
  expect(guessKind('Ministry of Health')).toBe('ministry');
  expect(guessKind('Kampala Capital City Authority')).toBe('local');
  expect(guessKind('Uganda National Roads Authority')).toBe('agency');
  expect(guessKind('Mulago National Referral Hospital')).toBe('institution');
  expect(guessKind('Acme Traders')).toBe('other');
  expect(guessKind('MEMD')).toBe('ministry');
  expect(guessKind('MoWT')).toBe('ministry');
  expect(guessKind('UEDCL')).toBe('agency');
  expect(guessKind('KCCA')).toBe('local');
  expect(guessKind('XYZQ')).toBe('other');
});

it('builds the buyers register from bids and notices, merging spellings, within the user’s companies', async () => {
  const r = await call('bd-a', 'GET', '/buyers');
  expect(r.status).toBe(200);
  const energy = r.json.buyers.find((b: { key: string }) => b.key === 'ministry of energy and mineral development');
  expect(energy).toMatchObject({ kind: 'ministry', bids: 2, open: 2, notices: 1, companyIds: ['co-a'], logo: null });
  const names = r.json.buyers.map((b: { name: string }) => b.name);
  expect(names).toContain('Uganda National Roads Authority');
  expect(names).not.toContain('Wakiso District Local Government');
  expect(names).not.toContain('Beta private buyer');
  expect((await call('staff-b', 'GET', '/buyers')).json.buyers.map((b: { name: string }) => b.name)).toContain('Beta private buyer');
});

it('lets bid editors brand a buyer, audited, and refuses others or unknown names', async () => {
  expect((await call('staff-a', 'PATCH', '/buyers', { name: 'Uganda National Roads Authority', shortName: 'UNRA' })).status).toBe(403);
  expect((await call('bd-a', 'PATCH', '/buyers', { name: 'Wakiso District Local Government', shortName: 'WDLG' })).status).toBe(404);
  expect((await call('bd-a', 'PATCH', '/buyers', { name: 'Uganda National Roads Authority', shortName: '<b>' })).status).toBe(422);
  expect((await call('bd-a', 'PATCH', '/buyers', { name: 'uganda national roads authority', shortName: 'UNRA', kind: 'agency', website: 'unra.go.ug' })).status).toBe(200);
  const b = (await call('bd-a', 'GET', '/buyers')).json.buyers.find((x: { key: string }) => x.key === 'uganda national roads authority');
  expect(b).toMatchObject({ shortName: 'UNRA', kind: 'agency', kindSet: true, website: 'unra.go.ug' });
  expect(await one(`SELECT count(*) AS n FROM audit_logs WHERE action = 'buyer.update'`)).toEqual({ n: 1 });
});

it('keeps an uploaded logo in R2 and refuses pictures a browser could run', async () => {
  const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3]);
  const name = encodeURIComponent('Ministry of Energy and Mineral Development');
  expect((await raw('bd-a', 'POST', `/buyers/logo?name=${name}`, '<svg onload="x()"/>', { 'Content-Type': 'image/svg+xml' })).status).toBe(422);
  expect((await raw('bd-a', 'POST', `/buyers/logo?name=${name}`, png, { 'Content-Type': 'image/png' })).status).toBe(201);
  const b = (await call('staff-a', 'GET', '/buyers')).json.buyers.find((x: { key: string }) => x.key === 'ministry of energy and mineral development');
  expect(b.logo).toMatch(/^\/api\/buyers\/.+\/logo\?v=/);
  const res = await raw('staff-a', 'GET', b.logo.replace('/api', ''));
  expect(res.status).toBe(200);
  expect(res.headers.get('Content-Type')).toBe('image/png');
  expect(new Uint8Array(await res.arrayBuffer())).toEqual(png);
  const key = (await one<{ logo_key: string }>(`SELECT logo_key FROM buyers WHERE id = ?`, b.id))!.logo_key;
  expect((await call('bd-a', 'DELETE', `/buyers/logo?name=${name}`)).status).toBe(200);
  expect(await env.DOCS.head(key)).toBeNull();
});

it('feeds the last fortnight of notices with the companies they matched', async () => {
  const r = await call('bd-a', 'GET', '/feed');
  expect(r.status).toBe(200);
  const ids = r.json.notices.map((n: { id: string }) => n.id);
  expect(ids).toEqual(expect.arrayContaining(['n1', 'n2']));
  expect(ids).not.toContain('n3');
  expect(ids).not.toContain('old');
  expect(r.json.notices.find((n: { id: string }) => n.id === 'n1').matches).toEqual([{ companyId: 'co-a', reason: 'transformers', status: 'matched' }]);
  expect((await call('staff-a', 'GET', '/feed')).status).toBe(200);
});

it('leaves one morning brief per person per day, saying what came out and what closes', async () => {
  expect(await digest(env, '2027-01-12')).toBeGreaterThan(0);
  await digest(env, '2027-01-12');
  const mine = await all(`SELECT title, body, kind, related_type FROM notifications WHERE user_id = 'bd-a' AND kind = 'digest.morning'`);
  expect(mine).toHaveLength(1);
  expect(mine[0].title).toBe('Morning brief · Tue 12 Jan');
  expect(mine[0].body).toBe('2 new notices since yesterday · 1 matches your companies · 2 bids close this week');
  expect((await one(`SELECT body FROM notifications WHERE user_id = 'staff-b' AND kind = 'digest.morning'`))!.body).toBe('3 new notices since yesterday · 1 bid closes this week');
  expect(await one(`SELECT 1 AS x FROM notifications WHERE user_id = 'gone' AND kind = 'digest.morning'`)).toBeNull();
});

it('marks a single notification read, only for its owner', async () => {
  const id = 'digest:2027-01-12:bd-a';
  expect((await call('staff-a', 'POST', `/notifications/${encodeURIComponent(id)}/read`)).status).toBe(200);
  expect((await one<{ read_at: string | null }>(`SELECT read_at FROM notifications WHERE id = ?`, id))!.read_at).toBeNull();
  expect((await call('bd-a', 'POST', `/notifications/${encodeURIComponent(id)}/read`)).status).toBe(200);
  expect((await one<{ read_at: string | null }>(`SELECT read_at FROM notifications WHERE id = ?`, id))!.read_at).not.toBeNull();
});
