import { beforeAll, expect, it } from 'vitest';
import { all, call, one, seedFixtures } from './helpers';

beforeAll(seedFixtures);

it('logs a deal for a company, waiting on the Chairman, and audits it', async () => {
  const r = await call('bd-a', 'POST', '/deals', { companyId: 'co-a', title: 'Solar for district offices', counterpart: 'District council', source: 'Referred by a partner', value: '250000000', currency: 'UGX', ownerUserId: 'bd-a' });
  expect(r.status).toBe(201);
  const d = await one('SELECT * FROM deals WHERE id = ?', r.json.id);
  expect(d).toMatchObject({ company_id: 'co-a', chairman_call: 'waiting', stage: 'new', value_minor: 250000000, created_by: 'bd-a' });
  expect(d!.came_in_on).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  expect(await all(`SELECT action FROM audit_logs WHERE entity_id = ?`, r.json.id)).toEqual([{ action: 'deal.create' }]);
});

it("keeps one company's deals from another company's staff", async () => {
  const mine = await call('staff-b', 'GET', '/bootstrap');
  expect(mine.json.deals).toEqual([]);
  const chair = await call('chair', 'GET', '/bootstrap');
  expect(chair.json.deals.map((d: { title: string }) => d.title)).toContain('Solar for district offices');
  const r = await call('staff-b', 'POST', '/deals', { companyId: 'co-a', title: 'Not mine' });
  expect(r.status).toBe(404);
});

it('lets the Chairman log a deal he brought, but not staff without bid rights', async () => {
  expect((await call('chair', 'POST', '/deals', { companyId: 'co-a', title: 'Brought by the Chairman' })).status).toBe(201);
  expect((await call('staff-a', 'POST', '/deals', { companyId: 'co-a', title: 'Staff deal' })).status).toBe(403);
});

it("lets only a decider record the Chairman's call, and tells the deal's owner", async () => {
  const id = (await call('bd-a', 'POST', '/deals', { companyId: 'co-a', title: 'Fleet tracking', ownerUserId: 'bd-a' })).json.id;
  expect((await call('bd-a', 'PATCH', `/deals/${id}`, { call: 'taken' })).status).toBe(403);
  const r = await call('chair', 'PATCH', `/deals/${id}`, { call: 'taken', callNote: 'Go ahead; report back in two weeks.' });
  expect(r.status).toBe(200);
  expect(await one('SELECT chairman_call, chairman_note, called_by FROM deals WHERE id = ?', id)).toEqual({ chairman_call: 'taken', chairman_note: 'Go ahead; report back in two weeks.', called_by: 'chair' });
  expect(await one(`SELECT user_id, kind FROM notifications WHERE related_id = ?`, id)).toEqual({ user_id: 'bd-a', kind: 'deal.call' });
  expect((await call('chair', 'PATCH', `/deals/${id}`, { call: 'maybe' })).status).toBe(422);
});

it('lets the team move a deal along without touching the call', async () => {
  const id = (await call('bd-a', 'POST', '/deals', { companyId: 'co-a', title: 'Warehouse lease' })).json.id;
  expect((await call('staff-a', 'PATCH', `/deals/${id}`, { stage: 'talks' })).status).toBe(403);
  expect((await call('bd-a', 'PATCH', `/deals/${id}`, { stage: 'talks', nextStep: 'Site visit' })).status).toBe(200);
  expect(await one('SELECT stage, next_step, chairman_call FROM deals WHERE id = ?', id)).toEqual({ stage: 'talks', next_step: 'Site visit', chairman_call: 'waiting' });
});

it('limits connections to system administrators', async () => {
  expect((await call('chair', 'GET', '/connections')).status).toBe(403);
  const r = await call('admin', 'GET', '/connections');
  expect(r.status).toBe(200);
  expect(r.json.connections.find((x: { id: string }) => x.id === 'gmail')).toMatchObject({ builtIn: true, secretName: 'GMAIL_REFRESH_TOKEN' });
});

it('records an agent connection by secret name and reports whether the secret is set, never its value', async () => {
  const r = await call('admin', 'POST', '/connections', { name: 'Research agent', kind: 'agent', provider: 'Anthropic', baseUrl: 'https://api.anthropic.com', secretName: 'RESEARCH_AGENT_KEY' });
  expect(r.status).toBe(201);
  const off = await call('admin', 'GET', '/connections');
  expect(off.json.connections.find((x: { id: string }) => x.id === r.json.id)).toMatchObject({ secretPresent: false, status: 'configured' });
  const on = await call('admin', 'GET', '/connections', undefined, { env: { RESEARCH_AGENT_KEY: 'value-from-wrangler' } as never });
  expect(on.json.connections.find((x: { id: string }) => x.id === r.json.id).secretPresent).toBe(true);
  expect(JSON.stringify(on.json)).not.toContain('value-from-wrangler');
});

it('refuses anything that looks like a pasted key, and names that are not secret names', async () => {
  const key = await call('admin', 'POST', '/connections', { name: 'Agent', secretName: 'AGENT_KEY', notes: 'key is sk-ant-abcdefghijklmnopqrstuvwxyz0123' });
  expect(key.status).toBe(422);
  expect(key.json.error.code).toBe('looks_like_a_key');
  expect((await call('admin', 'POST', '/connections', { name: 'Agent', secretName: 'sk-ant-abcdefghijklmnopqrstuvwxyz0123' })).json.error.code).toBe('looks_like_a_key');
  expect((await call('admin', 'POST', '/connections', { name: 'Agent', secretName: 'my key' })).json.error.code).toBe('invalid_secret_name');
  expect((await call('admin', 'POST', '/connections', { name: 'Agent', secretName: 'DEV_AUTH' })).json.error.code).toBe('reserved_secret_name');
  expect((await call('admin', 'POST', '/connections', { name: 'Agent', secretName: 'AGENT_KEY', baseUrl: 'http://insecure.example' })).json.error.code).toBe('invalid_url');
});

it('switches connections off, removes custom ones and keeps built-in ones', async () => {
  const id = (await call('admin', 'POST', '/connections', { name: 'Webhook agent', secretName: 'WEBHOOK_TOKEN' })).json.id;
  expect((await call('admin', 'PATCH', `/connections/${id}`, { enabled: false })).status).toBe(200);
  expect(await one('SELECT status FROM integrations WHERE id = ?', id)).toEqual({ status: 'disabled' });
  expect((await call('admin', 'DELETE', `/connections/${id}`)).status).toBe(200);
  expect((await call('admin', 'DELETE', '/connections/gmail')).status).toBe(409);
  expect(await all(`SELECT action FROM audit_logs WHERE entity_id = ? ORDER BY seq`, id)).toEqual([{ action: 'connection.create' }, { action: 'connection.update' }, { action: 'connection.remove' }]);
});
