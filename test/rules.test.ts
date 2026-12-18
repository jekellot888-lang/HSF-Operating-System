import { describe, expect, it } from 'vitest';
import { applyBp, formatCompact, formatFull, parseMinor, sumByCurrency } from '../src/shared/money';
import { TRANSITIONS, addWorkingDays, businessToday, canTransition, daysBetween, isOutstanding, workingDaysSince } from '../src/shared/rules';
import { all, env } from './helpers';

describe('finance precision', () => {
  it('parses amounts into exact minor units without floating point', () => {
    expect(parseMinor('1,250,000', 'UGX')).toBe(1_250_000);
    expect(parseMinor('94176.50', 'USD')).toBe(9_417_650);
    expect(parseMinor('0.1', 'USD')! + parseMinor('0.2', 'USD')!).toBe(30); // 0.1 + 0.2 === 0.30 exactly
    expect(parseMinor(11_426_086_377, 'UGX')).toBe(11_426_086_377);
  });
  it('rejects anything that would need rounding or guessing', () => {
    expect(parseMinor(1.5, 'UGX')).toBeNull();      // a float is never an amount
    expect(parseMinor('12.345', 'USD')).toBeNull(); // more precision than the currency has
    expect(parseMinor('100.5', 'UGX')).toBeNull();  // UGX has no minor unit
    expect(parseMinor('-5', 'UGX')).toBeNull();
    expect(parseMinor('1e9', 'UGX')).toBeNull();
    expect(parseMinor('', 'UGX')).toBeNull();
  });
  it('never combines currencies and never counts "not recorded" as zero', () => {
    const r = sumByCurrency([{ amountMinor: 3_295_986_469, currency: 'UGX' }, { amountMinor: 658_737_932, currency: 'UGX' }, { amountMinor: 15_000_000_000, currency: 'USD' }, { amountMinor: null, currency: 'UGX' }]);
    expect(r.totals).toEqual([{ currency: 'UGX', minor: 3_954_724_401 }, { currency: 'USD', minor: 15_000_000_000 }]);
    expect(r.unrecorded).toBe(1);
  });
  it('weights pipeline values exactly', () => {
    expect(applyBp(12_743_492_010, 6000)).toBe(7_646_095_206);
    expect(applyBp(575_663_000, 2500)).toBe(143_915_750);
    expect(applyBp(3, 5000)).toBe(2); // half rounds up, in integers
  });
  it('formats for display only', () => {
    expect(formatFull(3_954_724_401, 'UGX')).toBe('UGX 3,954,724,401');
    expect(formatFull(9_417_650, 'USD')).toBe('USD 94,176.50');
    expect(formatCompact(12_743_492_010, 'UGX')).toBe('UGX 12.74B');
    expect(formatCompact(null, 'UGX')).toBe('—');
  });
});

describe('opportunity stage rules', () => {
  it('allows only the defined moves', () => {
    expect(canTransition('opp', 'prep')).toBe(true);
    expect(canTransition('prep', 'sub')).toBe(true);
    expect(canTransition('opp', 'won')).toBe(false);
    expect(canTransition('opp', 'sub')).toBe(false);
    expect(canTransition('won', 'lost')).toBe(false);
    expect(canTransition('lost', 'opp')).toBe(false);
  });
  it('keeps the database transition table identical to the shared rules (data migration check)', async () => {
    const rows = await all<{ from_stage: string; to_stage: string }>('SELECT from_stage, to_stage FROM opportunity_stage_transitions');
    const fromDb = rows.map((r) => `${r.from_stage}>${r.to_stage}`).sort();
    const fromCode = Object.entries(TRANSITIONS).flatMap(([f, tos]) => tos.map((t) => `${f}>${t}`)).sort();
    expect(fromDb).toEqual(fromCode);
  });
  it('treats only verified or not-required checklist lines as done', () => {
    expect(['required', 'missing', 'uploaded', 'under_review', 'rejected', 'expired'].every(isOutstanding)).toBe(true);
    expect(isOutstanding('verified')).toBe(false);
    expect(isOutstanding('not_required')).toBe(false);
  });
});

describe('dates and working days (Africa/Kampala)', () => {
  it('uses the Kampala business date, not UTC', () => {
    expect(businessToday(new Date('2026-11-12T22:30:00Z'))).toBe('2026-11-13'); // 01:30 on the 13th in Kampala
  });
  it('skips weekends and Uganda public holidays', () => {
    expect(workingDaysSince('2026-10-08', '2026-10-12')).toBe(1);      // Fri 9 Oct is Independence Day, then a weekend
    expect(addWorkingDays('2026-10-08', 1)).toBe('2026-10-12');
    expect(addWorkingDays('2026-12-24', 1)).toBe('2026-12-28');        // Christmas, Boxing Day, weekend
    expect(workingDaysSince('2026-11-02', '2026-11-13')).toBe(9);
    expect(daysBetween('2026-11-13', '2026-11-27')).toBe(14);
    expect(daysBetween('2026-11-13', '2026-11-05')).toBe(-8);
  });
});

describe('schema and reference data (data migration check)', () => {
  it('creates every table the application relies on', async () => {
    const names = (await all<{ name: string }>(`SELECT name FROM sqlite_master WHERE type = 'table'`)).map((r) => r.name);
    for (const t of ['organizations', 'companies', 'departments', 'users', 'memberships', 'roles', 'permissions', 'opportunities', 'opportunity_stages', 'procurement_requirements', 'contracts', 'contract_milestones',
      'budgets', 'financial_transactions', 'invoices', 'payments', 'projects', 'tasks', 'task_assignments', 'approvals', 'documents', 'document_versions', 'notifications', 'comments', 'activity_events', 'audit_logs', 'automation_rules', 'automation_runs', 'integrations']) {
      expect(names, `missing table ${t}`).toContain(t);
    }
  });
  it('does not give the System Administrator financial permissions', async () => {
    const perms = (await all<{ permission_id: string }>(`SELECT permission_id FROM role_permissions WHERE role_id = 'sysadmin'`)).map((r) => r.permission_id);
    expect(perms.filter((p) => p.startsWith('finance.') || p.startsWith('contract.'))).toEqual([]);
    expect(perms).toContain('user.admin');
  });
  it('lets only the Chairman role decide approvals', async () => {
    const roles = (await all<{ role_id: string }>(`SELECT role_id FROM role_permissions WHERE permission_id = 'approval.decide'`)).map((r) => r.role_id);
    expect(roles).toEqual(['chairman']);
  });
  it('makes the audit log append-only', async () => {
    await env.DB.prepare(`INSERT INTO audit_logs (id, action, entity_type, entity_id) VALUES ('t1', 'test', 'test', 'x')`).run();
    await expect(env.DB.prepare(`UPDATE audit_logs SET action = 'changed' WHERE id = 't1'`).run()).rejects.toThrow(/append-only/);
    await expect(env.DB.prepare(`DELETE FROM audit_logs WHERE id = 't1'`).run()).rejects.toThrow(/append-only/);
  });
});
