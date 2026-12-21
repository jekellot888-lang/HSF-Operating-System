import { newId, today, type Env } from './core';

// The morning brief: after the 06:00 (Kampala) sweep of every source, each person who follows bids gets one
// notification saying what came out since yesterday, what matched their companies and what closes this week.
// The id is deterministic, so a second run on the same day (cron retry, "Check now") writes nothing new.

export const MORNING_CRON = '0 3 * * *'; // 03:00 UTC = 06:00 Africa/Kampala (no daylight saving)
export const eatHour = (d = new Date()) => (d.getUTCHours() + 3) % 24;

const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`;

export async function digest(env: Env, day = today()) {
  const db = env.DB, since = new Date(Date.now() - 24 * 3600 * 1000).toISOString(), week = new Date(Date.parse(day + 'T00:00:00Z') + 7 * 864e5).toISOString().slice(0, 10);
  const people = await db.prepare(
    `SELECT DISTINCT u.id, m.company_id FROM users u JOIN memberships m ON m.user_id = u.id JOIN role_permissions rp ON rp.role_id = m.role_id
     WHERE u.status = 'active' AND rp.permission_id = 'opportunity.view'`,
  ).all<{ id: string; company_id: string | null }>();
  const all = (await db.prepare(`SELECT id FROM companies WHERE status != 'archived'`).all<{ id: string }>()).results.map((r) => r.id);
  const scope = new Map<string, Set<string>>();
  for (const p of people.results) { const s = scope.get(p.id) ?? new Set<string>(); (p.company_id ? [p.company_id] : all).forEach((x) => s.add(x)); scope.set(p.id, s); }
  const label = new Date(day + 'T06:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
  const stmts: D1PreparedStatement[] = [];
  for (const [userId, set] of scope) {
    const ids = [...set]; if (!ids.length) continue;
    const marks = ids.map(() => '?').join(',');
    const [fresh, matched, closing] = await db.batch([
      db.prepare(`SELECT count(*) AS n FROM watch_notices WHERE seen >= ? AND (private_company IS NULL OR private_company IN (${marks}))`).bind(since, ...ids),
      db.prepare(`SELECT count(DISTINCT n.id) AS n FROM watch_notices n JOIN watch_reviews r ON r.notice_id = n.id WHERE n.seen >= ? AND r.company_id IN (${marks})`).bind(since, ...ids),
      db.prepare(`SELECT count(*) AS n FROM opportunities WHERE company_id IN (${marks}) AND discovery_status = 'active' AND stage_id IN ('opp','prep') AND deadline_on >= ? AND deadline_on <= ?`).bind(...ids, day, week),
    ]);
    const n = (r: D1Result) => Number((r.results[0] as { n: number }).n ?? 0), f = n(fresh), m = n(matched), k = n(closing);
    const body = [f ? `${plural(f, 'new notice')} since yesterday` : 'No new notices since yesterday', m ? `${m} match${m === 1 ? 'es' : ''} your companies` : '', k ? `${plural(k, 'bid')} close${k === 1 ? 's' : ''} this week` : ''].filter(Boolean).join(' · ');
    stmts.push(db.prepare(`INSERT OR IGNORE INTO notifications (id, user_id, company_id, kind, title, body, related_type, related_id, email_status) VALUES (?, ?, NULL, 'digest.morning', ?, ?, 'feed', ?, 'skipped')`)
      .bind(`digest:${day}:${userId}`, userId, `Morning brief · ${label}`, body, day));
  }
  if (!stmts.length) return 0;
  // The audit row moves the sync cursor, so open screens pick the brief up straight away.
  stmts.push(db.prepare(`INSERT INTO audit_logs (id, action, entity_type, entity_id, origin) SELECT ?, 'digest.morning', 'automation', ?, 'automation' WHERE NOT EXISTS (SELECT 1 FROM audit_logs WHERE action = 'digest.morning' AND entity_id = ?)`).bind(newId(), day, day));
  await db.batch(stmts);
  return scope.size;
}
