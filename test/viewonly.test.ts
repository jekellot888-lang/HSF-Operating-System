import { beforeAll, expect, it } from 'vitest';
import { viewOnlyUntil } from '../src/worker/auth';
import type { Env } from '../src/worker/core';
import { call, seedFixtures } from './helpers';

const open = { ENVIRONMENT: 'staging', VIEW_AS: 'chair', VIEW_UNTIL: '2099-12-31', DEV_AUTH: undefined } as Partial<Env>;

beforeAll(seedFixtures);

it('is on only for staging, a set user and a date not yet passed (Kampala time)', () => {
  const e = (x: Partial<Env>) => ({ ...open, ...x }) as Env;
  expect(viewOnlyUntil(e({}))).toBe('2099-12-31');
  expect(viewOnlyUntil(e({ ENVIRONMENT: 'production' }))).toBeNull();
  expect(viewOnlyUntil(e({ VIEW_AS: undefined }))).toBeNull();
  expect(viewOnlyUntil(e({ VIEW_UNTIL: 'soon' }))).toBeNull();
  // 31 Dec 21:30 UTC is already 1 Jan in Kampala (UTC+3): the preview has closed.
  expect(viewOnlyUntil(e({ VIEW_UNTIL: '2026-12-31' }), new Date('2026-12-31T20:59:00Z'))).toBe('2026-12-31');
  expect(viewOnlyUntil(e({ VIEW_UNTIL: '2026-12-31' }), new Date('2026-12-31T21:30:00Z'))).toBeNull();
});

it('shows the preview user without sign-in and refuses every change', async () => {
  const s = await call(null, 'GET', '/session', undefined, { env: open });
  expect(s.status).toBe(200);
  expect(s.json.user.id).toBe('chair');
  expect(s.json.viewOnlyUntil).toBe('2099-12-31');
  const w = await call(null, 'POST', '/opportunities', { companyId: 'co-a', title: 'x' }, { env: open });
  expect(w.status).toBe(403);
  expect(w.json.error.code).toBe('view_only');
});

it('locks again once the date has passed', async () => {
  const s = await call(null, 'GET', '/session', undefined, { env: { ...open, VIEW_UNTIL: '2000-01-01', ACCESS_AUD: 'REPLACE' } });
  expect(s.status).toBe(503);
});
