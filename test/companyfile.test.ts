import { beforeAll, expect, it } from 'vitest';
import { call, env, seedFixtures } from './helpers';

beforeAll(async () => {
  await seedFixtures();
  for (const sql of [
    `INSERT INTO company_profiles (company_id, legal_name, stage, summary, on_file_json, open_points_json) VALUES ('co-a','Alpha Limited','operating','Alpha summary','["Profile v1"]','["Street address"]')`,
    `INSERT INTO company_profiles (company_id, stage, summary) VALUES ('co-b','proposed','Beta summary')`,
    `INSERT INTO company_compliance (company_id, item_id, status, evidence) VALUES ('co-a','web','on_file','alpha.example live')`,
    `INSERT INTO company_compliance (company_id, item_id, status) VALUES ('co-b','tin','in_progress')`,
  ]) await env.DB.prepare(sql).run();
});

it('ships the fifteen-item bid-ready kit as reference data', async () => {
  const r = await call('chair', 'GET', '/bootstrap');
  expect(r.status).toBe(200);
  expect(r.json.complianceItems).toHaveLength(15);
  expect(r.json.complianceItems.map((i: { id: string }) => i.id)).toContain('ppda');
});

it('returns profiles with their lists parsed, for the companies the user can see', async () => {
  const r = await call('chair', 'GET', '/bootstrap');
  const a = r.json.profiles.find((p: { companyId: string }) => p.companyId === 'co-a');
  expect(a).toMatchObject({ legalName: 'Alpha Limited', stage: 'operating', onFile: ['Profile v1'], openPoints: ['Street address'] });
  expect(a.onFileJson).toBeUndefined();
  expect(r.json.compliance).toHaveLength(2);
});

it("keeps one company's file away from another company's staff", async () => {
  const r = await call('staff-b', 'GET', '/bootstrap');
  expect(r.json.profiles.map((p: { companyId: string }) => p.companyId)).toEqual(['co-b']);
  expect(r.json.compliance.every((l: { companyId: string }) => l.companyId === 'co-b')).toBe(true);
  expect(JSON.stringify(r.json)).not.toContain('alpha.example');
});

it('names the holding organisation in the session', async () => {
  const r = await call('chair', 'GET', '/session');
  expect(r.json.organization).toEqual({ name: 'Test Group' });
});
