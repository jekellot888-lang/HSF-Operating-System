import { beforeAll, describe, expect, it } from 'vitest';
import { verifyAccessJwt } from '../src/worker/auth';
import { all, call, env, newOpportunity, one, seedFixtures } from './helpers';

beforeAll(seedFixtures);

describe('authentication and sessions', () => {
  it('rejects requests with no session, an unknown user or a deactivated user', async () => {
    expect((await call(null, 'GET', '/session')).status).toBe(401);
    expect((await call('nobody', 'GET', '/session')).status).toBe(401);
    expect((await call('gone', 'GET', '/session')).status).toBe(401);
    expect((await call('chair', 'GET', '/session')).status).toBe(200);
  });
  it('never honours the demo sign-in outside local development', async () => {
    for (const ENVIRONMENT of ['staging', 'production']) {
      const prod = { ENVIRONMENT, DEV_AUTH: '1', ACCESS_TEAM_DOMAIN: 'team.cloudflareaccess.com', ACCESS_AUD: 'aud-123' };
      expect((await call('chair', 'GET', '/dev/users', undefined, { env: prod })).status).toBe(404);
      expect((await call('chair', 'POST', '/dev/login', { userId: 'chair' }, { env: prod })).status).toBe(404);
      expect((await call('chair', 'GET', '/session', undefined, { env: prod })).status).toBe(401); // the cookie means nothing here
      expect((await call(null, 'GET', '/session', undefined, { env: prod, headers: { 'Cf-Access-Jwt-Assertion': 'forged.token.value' } })).status).toBe(401);
    }
  });
  it('fails closed when sign-in is not configured', async () => {
    const r = await call('chair', 'GET', '/session', undefined, { env: { ENVIRONMENT: 'production', ACCESS_TEAM_DOMAIN: undefined, ACCESS_AUD: undefined } });
    expect(r.status).toBe(503);
  });
  it('verifies a Cloudflare Access token: signature, audience, issuer and expiry', async () => {
    const pair = (await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify'])) as CryptoKeyPair;
    const jwk = { ...((await crypto.subtle.exportKey('jwk', pair.publicKey)) as JsonWebKey), kid: 'k1' } as never;
    const b64 = (v: ArrayBuffer | string) => btoa(typeof v === 'string' ? v : String.fromCharCode(...new Uint8Array(v))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const sign = async (payload: Record<string, unknown>) => {
      const head = `${b64(JSON.stringify({ alg: 'RS256', kid: 'k1' }))}.${b64(JSON.stringify(payload))}`;
      return `${head}.${b64(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, new TextEncoder().encode(head)))}`;
    };
    const cfg = { ...env, ACCESS_TEAM_DOMAIN: 'team.cloudflareaccess.com', ACCESS_AUD: 'aud-123' };
    const now = Math.floor(Date.now() / 1000), base = { email: 'Chair@Test.Example', aud: ['aud-123'], iss: 'https://team.cloudflareaccess.com', exp: now + 600 };
    expect(await verifyAccessJwt(await sign(base), cfg, [jwk])).toBe('chair@test.example');
    expect(await verifyAccessJwt(await sign({ ...base, aud: ['another-app'] }), cfg, [jwk])).toBeNull();
    expect(await verifyAccessJwt(await sign({ ...base, iss: 'https://evil.example' }), cfg, [jwk])).toBeNull();
    expect(await verifyAccessJwt(await sign({ ...base, exp: now - 5 }), cfg, [jwk])).toBeNull();
    const good = await sign(base), [h, , s] = good.split('.');
    expect(await verifyAccessJwt(`${h}.${b64(JSON.stringify({ ...base, email: 'attacker@evil.example' }))}.${s}`, cfg, [jwk])).toBeNull(); // payload swapped
  });
  it('rejects state-changing requests that do not come from the app itself (CSRF)', async () => {
    expect((await call('bd-a', 'POST', '/opportunities', { companyId: 'co-a', title: 'x', entityName: 'y' }, { csrf: false })).status).toBe(403);
    expect((await call('bd-a', 'POST', '/opportunities', { companyId: 'co-a', title: 'x', entityName: 'y' }, { headers: { Origin: 'https://evil.example' } })).status).toBe(403);
  });
  it('ignores any role or company the browser claims for itself', async () => {
    const r = await call('staff-a', 'POST', '/opportunities', { companyId: 'co-a', title: 'x', entityName: 'y', role: 'chairman', permissions: ['opportunity.create'] }, { headers: { 'X-Role': 'chairman' } });
    expect(r.status).toBe(403);
  });
});

describe('role permissions', () => {
  it('lets Business Development create an opportunity and gives it a reference, a checklist and notifications', async () => {
    const opp = await newOpportunity('bd-a', 'co-a', { ownerUserId: 'staff-a' });
    expect(opp.code).toMatch(/^ALP-OPP-\d{4}$/);
    const reqs = await all('SELECT name, status FROM procurement_requirements WHERE opportunity_id = ?', opp.id);
    expect(reqs.length).toBe(14); // 10 common + 4 for works
    expect(reqs.every((r) => r.status === 'required')).toBe(true);
    const notified = (await all('SELECT user_id FROM notifications WHERE related_id = ?', opp.id)).map((n) => n.user_id).sort();
    expect(notified).toEqual(['proc-a', 'staff-a']); // procurement and the assigned owner; not the creator
    expect(await one(`SELECT status FROM automation_runs WHERE idempotency_key = ?`, `new-opportunity:${opp.id}`)).toEqual({ status: 'succeeded' });
  });
  it('stops General Staff, Finance and the System Administrator from creating opportunities', async () => {
    for (const u of ['staff-a', 'fin-a', 'admin', 'chair']) {
      expect((await call(u, 'POST', '/opportunities', { companyId: 'co-a', title: 'x', entityName: 'y' })).status, u).toBe(403);
    }
  });
  it('keeps financial figures from everyone without finance.view, including the System Administrator', async () => {
    const ct = await call('fin-a', 'POST', '/contracts', { companyId: 'co-a', title: 'Supply contract', clientName: 'Client', valueMinor: 780_000_000, currency: 'UGX' });
    expect(ct.status).toBe(201);
    await call('fin-a', 'POST', `/contracts/${ct.json.id}/payments`, { amountMinor: 65_000_000, currency: 'UGX', receivedOn: '2026-11-02', evidenceRef: 'BANK-REF-1' });
    const seen = async (u: string) => { const b = (await call(u, 'GET', '/bootstrap')).json; return { value: b.contracts.find((x: any) => x.id === ct.json.id)?.valueMinor, payments: b.payments.length }; };
    expect(await seen('fin-a')).toEqual({ value: 780_000_000, payments: 1 });
    expect(await seen('chair')).toEqual({ value: 780_000_000, payments: 1 });
    expect(await seen('bd-a')).toEqual({ value: null, payments: 0 });       // sees the contract exists, not its value
    expect(await seen('admin')).toEqual({ value: undefined, payments: 0 }); // no contract access at all
    const audit = (await call('admin', 'GET', '/audit')).json.entries as any[];
    expect(audit.some((e) => ['payment', 'contract'].includes(e.entityType))).toBe(false); // nor through the audit log
    expect((await call('chair', 'GET', '/audit?entityType=payment')).json.entries.length).toBe(1);
    expect((await call('bd-a', 'GET', '/audit')).status).toBe(403);
  });
});

describe('cross-company isolation', () => {
  it('shows each user only the companies they belong to', async () => {
    const oppA = await newOpportunity('bd-a', 'co-a');
    const b = (await call('staff-b', 'GET', '/bootstrap')).json;
    expect(b.opportunities.some((o: any) => o.id === oppA.id)).toBe(false);
    expect(b.opportunities.every((o: any) => o.companyId === 'co-b')).toBe(true);
    expect(b.people.some((p: any) => p.id === 'bd-a')).toBe(false);
    expect((await call('staff-b', 'GET', '/session')).json.companies.map((c: any) => c.id)).toEqual(['co-b']);
    expect((await call('chair', 'GET', '/bootstrap')).json.opportunities.some((o: any) => o.id === oppA.id)).toBe(true);
  });
  it("answers 404, not 403, for another company's record ids (no confirmation that they exist)", async () => {
    const oppA = await newOpportunity('bd-a', 'co-a');
    expect((await call('staff-b', 'GET', `/opportunities/${oppA.id}/history`)).status).toBe(404);
    expect((await call('staff-b', 'PATCH', `/opportunities/${oppA.id}`, { title: 'hijack', version: 1 })).status).toBe(404);
    expect((await call('staff-b', 'POST', `/opportunities/${oppA.id}/stage`, { to: 'prep', version: 1 })).status).toBe(404);
    const req = await one<{ id: string }>('SELECT id FROM procurement_requirements WHERE opportunity_id = ? LIMIT 1', oppA.id);
    expect((await call('staff-b', 'PATCH', `/opportunities/requirements/${req!.id}`, { status: 'verified' })).status).toBe(404);
    expect((await one('SELECT title FROM opportunities WHERE id = ?', oppA.id))!.title).not.toBe('hijack');
  });
  it('refuses to create records in, or assign people from, a company the user is not part of', async () => {
    expect((await call('staff-b', 'POST', '/opportunities', { companyId: 'co-a', title: 'x', entityName: 'y' })).status).toBe(404);
    expect((await call('bd-a', 'POST', '/opportunities', { companyId: 'co-b', title: 'x', entityName: 'y' })).status).toBe(404);
    expect((await call('bd-a', 'POST', '/tasks', { companyId: 'co-b', title: 'x' })).status).toBe(404);
    const r = await call('bd-a', 'POST', '/opportunities', { companyId: 'co-a', title: 'x', entityName: 'y', ownerUserId: 'staff-b' });
    expect(r.status).toBe(422);
    expect(r.json.error.code).toBe('invalid_owner');
  });
});

describe('opportunity stage changes', () => {
  it('rejects moves that skip stages and accepts the defined ones', async () => {
    const opp = await newOpportunity();
    const skip = await call('bd-a', 'POST', `/opportunities/${opp.id}/stage`, { to: 'won', version: 1 });
    expect(skip.status).toBe(409);
    expect(skip.json.error.code).toBe('invalid_transition');
    expect((await call('bd-a', 'POST', `/opportunities/${opp.id}/stage`, { to: 'prep', version: 1 })).status).toBe(200);
    expect((await call('staff-a', 'POST', `/opportunities/${opp.id}/stage`, { to: 'sub', version: 2, acknowledgeIncomplete: true })).status).toBe(403);
  });
  it('never marks checklist documents complete when a bid is submitted or awarded', async () => {
    const opp = await newOpportunity();
    await call('bd-a', 'POST', `/opportunities/${opp.id}/stage`, { to: 'prep', version: 1 });
    const blocked = await call('bd-a', 'POST', `/opportunities/${opp.id}/stage`, { to: 'sub', version: 2 });
    expect(blocked.status).toBe(409);
    expect(blocked.json.error.code).toBe('requirements_outstanding');
    expect(blocked.json.error.outstanding.length).toBe(14);
    expect((await call('bd-a', 'POST', `/opportunities/${opp.id}/stage`, { to: 'sub', version: 2, acknowledgeIncomplete: true })).status).toBe(200);
    await call('bd-a', 'POST', `/opportunities/${opp.id}/stage`, { to: 'eval', version: 3 });
    await call('bd-a', 'POST', `/opportunities/${opp.id}/stage`, { to: 'won', version: 4 });
    const statuses = (await all('SELECT DISTINCT status FROM procurement_requirements WHERE opportunity_id = ?', opp.id)).map((r) => r.status);
    expect(statuses).toEqual(['required']); // untouched by every stage move
    // An award raises a task for a person. It does not invent a contract or any financial figure.
    expect((await one('SELECT count(*) AS n FROM contracts WHERE opportunity_id = ?', opp.id))!.n).toBe(0);
    expect((await one(`SELECT category FROM tasks WHERE related_id = ?`, opp.id))!.category).toBe('Contract set-up');
  });
  it('lets only Procurement verify a document, and anyone with edit rights mark it uploaded', async () => {
    const opp = await newOpportunity();
    const req = await one<{ id: string }>('SELECT id FROM procurement_requirements WHERE opportunity_id = ? LIMIT 1', opp.id);
    expect((await call('bd-a', 'PATCH', `/opportunities/requirements/${req!.id}`, { status: 'uploaded' })).status).toBe(200);
    expect((await call('bd-a', 'PATCH', `/opportunities/requirements/${req!.id}`, { status: 'verified' })).status).toBe(403);
    expect((await call('proc-a', 'PATCH', `/opportunities/requirements/${req!.id}`, { status: 'verified' })).status).toBe(200);
    expect((await call('staff-a', 'PATCH', `/opportunities/requirements/${req!.id}`, { status: 'not_required' })).status).toBe(403);
  });
  it('requires a reason for a loss and records every move in the history and the audit log', async () => {
    const opp = await newOpportunity();
    expect((await call('bd-a', 'POST', `/opportunities/${opp.id}/stage`, { to: 'lost', version: 1 })).status).toBe(422);
    expect((await call('bd-a', 'POST', `/opportunities/${opp.id}/stage`, { to: 'lost', version: 1, reason: 'Portal closed before payment' })).status).toBe(200);
    const hist = (await call('bd-a', 'GET', `/opportunities/${opp.id}/history`)).json.history;
    expect(hist.map((h: any) => [h.fromStage, h.toStage])).toEqual([[null, 'opp'], ['opp', 'lost']]);
    const audit = await one<{ before_json: string; after_json: string; actor_user_id: string; reason: string }>(`SELECT * FROM audit_logs WHERE entity_id = ? AND action = 'opportunity.stage'`, opp.id);
    expect(JSON.parse(audit!.before_json)).toEqual({ stage_id: 'opp' });
    expect(JSON.parse(audit!.after_json).stage_id).toBe('lost');
    expect(audit!.actor_user_id).toBe('bd-a');
    expect(audit!.reason).toBe('Portal closed before payment');
  });
  it('refuses a change based on a stale copy of the record, and leaves no trace of it', async () => {
    const opp = await newOpportunity();
    expect((await call('bd-a', 'PATCH', `/opportunities/${opp.id}`, { notes: 'first', version: 1 })).status).toBe(200);
    const stale = await call('proc-a', 'PATCH', `/opportunities/${opp.id}`, { notes: 'second, from an old screen', version: 1 });
    expect(stale.status).toBe(409);
    expect(stale.json.error.code).toBe('stale');
    expect((await one('SELECT notes, version FROM opportunities WHERE id = ?', opp.id))).toEqual({ notes: 'first', version: 2 });
    expect((await one(`SELECT count(*) AS n FROM audit_logs WHERE entity_id = ? AND action = 'opportunity.update'`, opp.id))!.n).toBe(1);
  });
  it('validates input on the server', async () => {
    const bad = (body: Record<string, unknown>) => call('bd-a', 'POST', '/opportunities', { companyId: 'co-a', title: 'T', entityName: 'E', ...body });
    expect((await bad({ title: '' })).status).toBe(422);
    expect((await bad({ estimatedValueMinor: 1.5 })).json.error.code).toBe('invalid_amount');
    expect((await bad({ estimatedValueMinor: '12 billion' })).status).toBe(422);
    expect((await bad({ deadlineOn: '12/11/2026' })).json.error.code).toBe('invalid_date');
    expect((await bad({ currency: 'XXX' })).status).toBe(422);
    expect((await bad({ sourceUrl: 'javascript:alert(1)' })).status).toBe(422);
    expect((await bad({ stageId: 'won' })).status).toBe(422); // cannot be created already awarded
  });
});

describe('approval decisions', () => {
  const request = async (user = 'staff-a') => (await call(user, 'POST', '/approvals', { companyId: 'co-a', title: 'Laptops for the bids team', decisionType: 'expenditure' })).json.id as string;
  it('routes a request to the approver, saves the decision once and keeps the audit trail', async () => {
    const id = await request();
    expect((await one(`SELECT user_id FROM notifications WHERE related_id = ? AND kind = 'approval.requested'`, id))!.user_id).toBe('chair');
    expect((await call('chair', 'POST', `/approvals/${id}/decision`, { decision: 'approved', idempotencyKey: 'key-1' })).json).toEqual({ ok: true, status: 'approved' });
    const row = await one('SELECT status, decided_by FROM approvals WHERE id = ?', id);
    expect(row).toEqual({ status: 'approved', decided_by: 'chair' });
    expect((await one(`SELECT user_id FROM notifications WHERE related_id = ? AND kind = 'approval.decided'`, id))!.user_id).toBe('staff-a');
    const audit = await all(`SELECT action, actor_user_id FROM audit_logs WHERE entity_id = ? ORDER BY seq`, id);
    expect(audit).toEqual([{ action: 'approval.submit', actor_user_id: 'staff-a' }, { action: 'approval.decide', actor_user_id: 'chair' }]);
  });
  it('is protected against duplicate submissions', async () => {
    const id = await request();
    await call('chair', 'POST', `/approvals/${id}/decision`, { decision: 'approved', idempotencyKey: 'dup-1' });
    const replay = await call('chair', 'POST', `/approvals/${id}/decision`, { decision: 'approved', idempotencyKey: 'dup-1' });
    expect(replay.json).toEqual({ ok: true, status: 'approved', replayed: true });
    const second = await call('chair', 'POST', `/approvals/${id}/decision`, { decision: 'rejected', comment: 'changed my mind', idempotencyKey: 'dup-2' });
    expect(second.status).toBe(409);
    expect((await one(`SELECT count(*) AS n FROM audit_logs WHERE entity_id = ? AND action = 'approval.decide'`, id))!.n).toBe(1);
    expect((await one('SELECT status FROM approvals WHERE id = ?', id))!.status).toBe('approved');
  });
  it('lets only an authorised approver decide, never the requester, and needs a reason to refuse', async () => {
    const id = await request();
    for (const u of ['staff-a', 'bd-a', 'fin-a', 'admin']) expect((await call(u, 'POST', `/approvals/${id}/decision`, { decision: 'approved', idempotencyKey: `k-${u}` })).status, u).toBe(403);
    expect((await call('staff-b', 'POST', `/approvals/${id}/decision`, { decision: 'approved', idempotencyKey: 'k-b' })).status).toBe(404);
    expect((await call('chair', 'POST', `/approvals/${id}/decision`, { decision: 'rejected', idempotencyKey: 'k-c' })).status).toBe(422);
    expect((await call('chair', 'POST', `/approvals/${id}/decision`, { decision: 'returned', comment: 'Add three quotations', idempotencyKey: 'k-c' })).status).toBe(200);
  });
});

describe('contracts and payments', () => {
  const contract = async () => (await call('fin-a', 'POST', '/contracts', { companyId: 'co-a', title: 'Fleet maintenance', clientName: 'Ministry', valueMinor: 780_000_000, currency: 'UGX' })).json.id as string;
  it('needs Finance, evidence and the contract currency to record a payment', async () => {
    const id = await contract(), pay = { amountMinor: 65_000_000, currency: 'UGX', receivedOn: '2026-10-28', evidenceRef: 'TT-20261028-01' };
    expect((await call('bd-a', 'POST', `/contracts/${id}/payments`, pay)).status).toBe(403);
    expect((await call('chair', 'POST', `/contracts/${id}/payments`, pay)).status).toBe(403); // the Chairman reviews, Finance records
    expect((await call('fin-a', 'POST', `/contracts/${id}/payments`, { ...pay, evidenceRef: '' })).status).toBe(422);
    expect((await call('fin-a', 'POST', `/contracts/${id}/payments`, { ...pay, currency: 'USD' })).json.error.code).toBe('currency_mismatch');
    expect((await call('fin-a', 'POST', `/contracts/${id}/payments`, { ...pay, amountMinor: 0 })).status).toBe(422);
    expect((await call('fin-a', 'POST', `/contracts/${id}/payments`, pay)).status).toBe(201);
  });
  it('counts money as received only after Finance confirms it, exactly once', async () => {
    const id = await contract();
    const p = (await call('fin-a', 'POST', `/contracts/${id}/payments`, { amountMinor: 65_000_000, currency: 'UGX', receivedOn: '2026-10-28', evidenceRef: 'TT-1' })).json;
    expect(p.status).toBe('recorded');
    const received = async () => (await one(`SELECT ifnull(sum(amount_minor), 0) AS n FROM payments WHERE contract_id = ? AND status = 'confirmed'`, id))!.n;
    expect(await received()).toBe(0);
    expect((await call('bd-a', 'POST', `/payments/${p.id}/confirm`, {})).status).toBe(404); // cannot even see payments
    expect((await call('fin-a', 'POST', `/payments/${p.id}/confirm`, {})).status).toBe(200);
    expect(await received()).toBe(65_000_000);
    expect((await call('fin-a', 'POST', `/payments/${p.id}/confirm`, {})).status).toBe(409);
    const audit = (await all(`SELECT action FROM audit_logs WHERE entity_id = ? ORDER BY seq`, p.id)).map((a) => a.action);
    expect(audit).toEqual(['payment.record', 'payment.confirm']);
  });
  it('does not let a non-finance role set a contract value', async () => {
    expect((await call('bd-a', 'POST', '/contracts', { companyId: 'co-a', title: 'X', clientName: 'Y', valueMinor: 5 })).status).toBe(403);
  });
});

describe('task assignment', () => {
  it('assigns, notifies, reassigns with history, and limits General Staff to their own work', async () => {
    const id = (await call('bd-a', 'POST', '/tasks', { companyId: 'co-a', title: 'Get the BEB notice from the entity', category: 'Bid follow-up', ownerUserId: 'staff-a', dueOn: '2026-11-20' })).json.id as string;
    expect((await one(`SELECT user_id FROM notifications WHERE related_id = ?`, id))!.user_id).toBe('staff-a');
    expect((await call('staff-a', 'PATCH', `/tasks/${id}`, { status: 'waiting', note: 'Letter delivered to the PDU', version: 1 })).status).toBe(200);
    expect((await call('staff-a2', 'PATCH', `/tasks/${id}`, { status: 'closed', version: 2 })).status).toBe(403);   // not their task
    expect((await call('staff-a', 'PATCH', `/tasks/${id}`, { ownerUserId: 'staff-a2', version: 2 })).status).toBe(403); // cannot reassign
    expect((await call('bd-a', 'PATCH', `/tasks/${id}`, { ownerUserId: 'staff-a2', version: 2 })).status).toBe(200);
    const hist = await all(`SELECT user_id, unassigned_at IS NOT NULL AS ended FROM task_assignments WHERE task_id = ? ORDER BY assigned_at, rowid`, id);
    expect(hist).toEqual([{ user_id: 'staff-a', ended: 1 }, { user_id: 'staff-a2', ended: 0 }]);
    expect((await call('staff-a2', 'PATCH', `/tasks/${id}`, { status: 'closed', note: 'Notice received', version: 3 })).status).toBe(200);
    const t = await one('SELECT status, closed_on IS NOT NULL AS closed FROM tasks WHERE id = ?', id);
    expect(t).toEqual({ status: 'closed', closed: 1 });
    const notes = (await all(`SELECT body FROM comments WHERE entity_id = ? ORDER BY created_at, rowid`, id)).map((c) => c.body);
    expect(notes).toEqual(['Letter delivered to the PDU', 'Owner changed', 'Notice received']);
  });
});

describe('administration', () => {
  it('lets only a System Administrator provision accounts, and deactivation takes effect immediately', async () => {
    expect((await call('chair', 'GET', '/admin/users')).status).toBe(403);
    expect((await call('bd-a', 'POST', '/admin/users', { email: 'x@test.example', name: 'X', roleId: 'staff', companyId: 'co-a' })).status).toBe(403);
    const created = await call('admin', 'POST', '/admin/users', { email: 'New.Person@test.example', name: 'New Person', roleId: 'operations', companyId: 'co-a' });
    expect(created.status).toBe(201);
    expect((await call('admin', 'POST', '/admin/users', { email: 'new.person@test.example', name: 'Dup', roleId: 'staff', companyId: 'co-a' })).status).toBe(409);
    expect((await call('admin', 'POST', '/admin/users', { email: 'f@test.example', name: 'F', roleId: 'finance' })).json.error.code).toBe('company_required');
    expect((await call('staff-a2', 'GET', '/session')).status).toBe(200);
    expect((await call('admin', 'PATCH', '/admin/users/staff-a2', { status: 'deactivated', reason: 'Left the company' })).status).toBe(200);
    expect((await call('staff-a2', 'GET', '/session')).status).toBe(401);
    expect((await call('admin', 'PATCH', '/admin/users/admin', { status: 'deactivated' })).status).toBe(409);
    await call('admin', 'PATCH', '/admin/users/staff-a2', { status: 'active' });
  });
});

describe('end to end: opportunity to decision', () => {
  it('runs the whole sequence across users and leaves a complete audit trail', async () => {
    // 1–2. an employee signs in and creates an opportunity
    expect((await call('bd-a', 'GET', '/session')).json.user.id).toBe('bd-a');
    const opp = await newOpportunity('bd-a', 'co-a', { title: 'Solar street lighting phase III', ownerUserId: 'proc-a' });
    // 3. Procurement receives the assignment
    expect((await call('proc-a', 'GET', '/bootstrap')).json.notifications.some((n: any) => n.relatedId === opp.id)).toBe(true);
    // 4. documents are marked uploaded, then verified by Procurement
    for (const r of await all<{ id: string }>('SELECT id FROM procurement_requirements WHERE opportunity_id = ?', opp.id)) {
      await call('bd-a', 'PATCH', `/opportunities/requirements/${r.id}`, { status: 'uploaded' });
      expect((await call('proc-a', 'PATCH', `/opportunities/requirements/${r.id}`, { status: 'verified' })).status).toBe(200);
    }
    await call('proc-a', 'POST', `/opportunities/${opp.id}/stage`, { to: 'prep', version: 1 });
    // 5. the Chairman receives an approval request
    const apr = (await call('proc-a', 'POST', '/approvals', { companyId: 'co-a', title: 'Approve bid submission: Solar street lighting', decisionType: 'proposal_submission', relatedType: 'opportunity', relatedId: opp.id })).json.id;
    expect((await call('chair', 'GET', '/bootstrap')).json.approvals.find((a: any) => a.id === apr).status).toBe('submitted');
    // 6. the Chairman approves
    expect((await call('chair', 'POST', `/approvals/${apr}/decision`, { decision: 'approved', comment: 'Proceed', idempotencyKey: 'e2e-1' })).status).toBe(200);
    // 7. the workflow moves on (a person submits: approval alone submits nothing)
    expect((await one('SELECT stage_id FROM opportunities WHERE id = ?', opp.id))!.stage_id).toBe('prep');
    expect((await call('proc-a', 'POST', `/opportunities/${opp.id}/stage`, { to: 'sub', version: 2 })).status).toBe(200); // checklist verified: no acknowledgement needed
    // 8. every relevant user sees the new status; other companies see nothing
    for (const u of ['bd-a', 'proc-a', 'chair', 'staff-a']) expect((await call(u, 'GET', '/bootstrap')).json.opportunities.find((o: any) => o.id === opp.id).stageId, u).toBe('sub');
    expect((await call('staff-b', 'GET', '/bootstrap')).json.opportunities.find((o: any) => o.id === opp.id)).toBeUndefined();
    const before = (await call('bd-a', 'GET', '/sync')).json.cursor;
    await call('proc-a', 'PATCH', `/opportunities/${opp.id}`, { nextAction: 'Attend the public opening', version: 3 });
    expect((await call('bd-a', 'GET', '/sync')).json.cursor).toBeGreaterThan(before); // other users' screens learn something changed
    // 9. the audit trail holds the complete sequence, in order, with the right actors
    const trail = (await all(`SELECT action, actor_user_id FROM audit_logs WHERE entity_id IN (?, ?) ORDER BY seq`, opp.id, apr)).map((a) => `${a.actor_user_id}:${a.action}`);
    expect(trail).toEqual(['bd-a:opportunity.create', 'proc-a:opportunity.stage', 'proc-a:approval.submit', 'chair:approval.decide', 'proc-a:opportunity.stage', 'proc-a:opportunity.update']);
    expect((await one(`SELECT count(*) AS n FROM audit_logs WHERE action = 'requirement.update' AND actor_user_id = 'proc-a'`))!.n).toBeGreaterThanOrEqual(14);
    // 10. (scheduled reminders are Phase 4: the handler exists and is covered when automations are built)
  });
});
