import { createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import worker from '../src/worker/index';
import type { Env } from '../src/worker/core';
import { all, call, env, one, seedFixtures } from './helpers';

beforeAll(seedFixtures);
afterEach(() => vi.restoreAllMocks());

/** A raw (non-JSON) request, for file uploads and downloads. */
async function raw(user: string, method: string, path: string, body?: BodyInit, headers: Record<string, string> = {}) {
  const ctx = createExecutionContext();
  const res = await worker.fetch(new Request(`http://hsf.test/api${path}`, { method, body, headers: { 'X-HSF-Client': 'web', Cookie: `hsf_dev_user=${user}`, ...headers } }) as never, env as Env, ctx);
  await waitOnExecutionContext(ctx);
  return res;
}

const supplier = (extra: Record<string, unknown> = {}) => call('chair', 'POST', '/directory/parties', { name: 'Kampala Cables Ltd', kind: 'supplier', summary: 'Copper cable and switchgear', email: 'Sales@KampalaCables.example', phone: '+256 700 000 001', website: 'https://kampalacables.example/', companyIds: ['co-a'], ...extra });

it('lets the Chairman add a supplier for a company, audited, and shows it only to that company', async () => {
  const r = await supplier();
  expect(r.status).toBe(201);
  expect(await one('SELECT kind, email, website, created_by FROM parties WHERE id = ?', r.json.id)).toEqual({ kind: 'supplier', email: 'sales@kampalacables.example', website: 'https://kampalacables.example', created_by: 'chair' });
  expect(await all('SELECT action FROM audit_logs WHERE entity_id = ?', r.json.id)).toEqual([{ action: 'party.create' }]);
  const bd = await call('bd-a', 'GET', '/directory');
  expect(bd.json.parties.find((p: { id: string }) => p.id === r.json.id)).toMatchObject({ name: 'Kampala Cables Ltd', companyIds: ['co-a'], canEdit: true });
  expect((await call('staff-b', 'GET', '/directory')).json.parties).toEqual([]);
  expect((await call('staff-b', 'PATCH', `/directory/parties/${r.json.id}`, { notes: 'x' })).status).toBe(404);
});

it('refuses staff without bid rights, a company the user cannot edit, and bad details', async () => {
  expect((await call('staff-a', 'POST', '/directory/parties', { name: 'Not mine', companyIds: ['co-a'] })).status).toBe(403);
  expect((await call('bd-a', 'POST', '/directory/parties', { name: 'Other side', companyIds: ['co-b'] })).status).toBe(404);
  expect((await supplier({ email: 'not-an-email' })).status).toBe(422);
  expect((await supplier({ phone: 'call me' })).status).toBe(422);
  expect((await supplier({ companyIds: [] })).status).toBe(422);
  expect((await supplier({ kind: 'friend' })).status).toBe(422);
});

it('links a contact to another company only for someone who can edit both', async () => {
  const id = (await supplier()).json.id;
  expect((await call('bd-a', 'PATCH', `/directory/parties/${id}`, { companyIds: ['co-a', 'co-b'] })).status).toBe(403);
  expect((await call('chair', 'PATCH', `/directory/parties/${id}`, { companyIds: ['co-a', 'co-b'] })).status).toBe(200);
  expect((await call('staff-b', 'GET', '/directory')).json.parties.map((p: { id: string }) => p.id)).toContain(id);
  expect((await call('chair', 'PATCH', `/directory/parties/${id}`, { companyIds: [] })).status).toBe(422);
});

it('keeps the people at an organisation', async () => {
  const id = (await supplier()).json.id;
  const p = await call('bd-a', 'POST', `/directory/parties/${id}/people`, { name: 'Grace N.', role: 'Sales manager', email: 'grace@kampalacables.example', phone: '+256 701 000 002' });
  expect(p.status).toBe(201);
  expect((await call('bd-a', 'PATCH', `/directory/people/${p.json.id}`, { role: 'Head of sales' })).status).toBe(200);
  expect(await one('SELECT role FROM party_people WHERE id = ?', p.json.id)).toEqual({ role: 'Head of sales' });
  expect((await call('staff-a', 'DELETE', `/directory/people/${p.json.id}`)).status).toBe(403);
  expect((await call('bd-a', 'DELETE', `/directory/people/${p.json.id}`)).status).toBe(200);
  expect(await one('SELECT 1 FROM party_people WHERE id = ?', p.json.id)).toBeNull();
});

it('stores a catalogue in R2, serves it back, and refuses files a browser would run', async () => {
  const id = (await supplier()).json.id, pdf = new TextEncoder().encode('%PDF-1.4 test catalogue');
  const up = await raw('bd-a', 'POST', `/directory/parties/${id}/files?name=${encodeURIComponent('Price list 2026.pdf')}`, pdf, { 'Content-Type': 'application/pdf' });
  expect(up.status).toBe(201);
  const fid = ((await up.json()) as { id: string }).id;
  const f = await one<{ r2_key: string; size_bytes: number }>('SELECT r2_key, size_bytes FROM party_files WHERE id = ?', fid);
  expect(f!.size_bytes).toBe(pdf.byteLength);
  expect(await env.DOCS.head(f!.r2_key)).not.toBeNull();
  const down = await raw('staff-a', 'GET', `/directory/files/${fid}`);
  expect(down.status).toBe(200);
  expect(down.headers.get('Content-Type')).toBe('application/pdf');
  expect(down.headers.get('Content-Disposition')).toContain("Price%20list%202026.pdf");
  expect(new TextDecoder().decode(await down.arrayBuffer())).toBe('%PDF-1.4 test catalogue');
  expect((await raw('staff-b', 'GET', `/directory/files/${fid}`)).status).toBe(404);
  expect((await raw('bd-a', 'POST', `/directory/parties/${id}/files?name=x.html`, '<script>alert(1)</script>', { 'Content-Type': 'text/html' })).status).toBe(422);
  expect((await raw('staff-a', 'POST', `/directory/parties/${id}/files?name=a.pdf`, pdf, { 'Content-Type': 'application/pdf' })).status).toBe(403);
  expect((await call('bd-a', 'DELETE', `/directory/files/${fid}`)).status).toBe(200);
  expect(await env.DOCS.head(f!.r2_key)).toBeNull();
});

it('keeps the company mailboxes for the Chairman and administrators', async () => {
  const r = await call('chair', 'POST', '/mailboxes', { companyId: 'co-a', address: 'Tenders@Alpha.example', purpose: 'Tender correspondence' });
  expect(r.status).toBe(201);
  expect(await one('SELECT address, provider FROM mailboxes WHERE id = ?', r.json.id)).toEqual({ address: 'tenders@alpha.example', provider: 'exchange' });
  expect((await call('chair', 'POST', '/mailboxes', { companyId: 'co-a', address: 'tenders@alpha.example' })).status).toBe(409);
  expect((await call('bd-a', 'POST', '/mailboxes', { companyId: 'co-a', address: 'bd@alpha.example' })).status).toBe(403);
  expect((await call('admin', 'POST', '/mailboxes', { companyId: 'co-a', address: 'info@alpha.example', provider: 'cpanel' })).status).toBe(201);
  const d = await call('bd-a', 'GET', '/directory');
  expect(d.json.mailboxes.map((m: { address: string }) => m.address)).toEqual(['info@alpha.example', 'tenders@alpha.example']);
  expect(d.json.exchange).toEqual({ ready: false, missing: ['MS_GRAPH_TENANT_ID', 'MS_GRAPH_CLIENT_ID', 'MS_GRAPH_CLIENT_SECRET'] });
  expect((await call('staff-b', 'GET', '/directory')).json.mailboxes).toEqual([]);
});

it('checks an Exchange mailbox through Microsoft Graph only once the secrets are stored, and never returns them', async () => {
  const id = (await call('chair', 'POST', '/mailboxes', { companyId: 'co-a', address: 'ceo@alpha.example' })).json.id;
  expect((await call('chair', 'POST', `/mailboxes/${id}/check`)).status).toBe(503);
  const secrets = { MS_GRAPH_TENANT_ID: 'tenant.example', MS_GRAPH_CLIENT_ID: 'client-id', MS_GRAPH_CLIENT_SECRET: 'secret-from-wrangler' };
  const seen: string[] = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = String(input instanceof Request ? input.url : input);
    seen.push(url);
    if (url.startsWith('https://login.microsoftonline.com/tenant.example/')) return Response.json({ access_token: 'tok' });
    if (url.startsWith('https://graph.microsoft.com/v1.0/users/ceo%40alpha.example/mailFolders/inbox')) return Response.json({ unreadItemCount: 4 });
    return new Response('nope', { status: 404 });
  });
  const r = await call('chair', 'POST', `/mailboxes/${id}/check`, undefined, { env: secrets as never });
  expect(r.status).toBe(200);
  expect(r.json).toMatchObject({ status: 'ok', unreadCount: 4 });
  expect(seen).toHaveLength(2);
  expect(await one('SELECT last_status, unread_count FROM mailboxes WHERE id = ?', id)).toEqual({ last_status: 'ok', unread_count: 4 });
  const d = await call('chair', 'GET', '/directory', undefined, { env: secrets as never });
  expect(d.json.exchange.ready).toBe(true);
  expect(JSON.stringify(d.json)).not.toContain('secret-from-wrangler');
});
