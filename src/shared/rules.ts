// Business rules shared by the server (which enforces them) and the interface (which explains them).

export const STAGES = [
  { id: 'opp', name: 'Opportunity', weightBp: 1000, color: '#7f9cc9' },
  { id: 'prep', name: 'Bid preparation', weightBp: 2500, color: '#c7c98a' },
  { id: 'sub', name: 'Submitted', weightBp: 4000, color: '#a996c9' },
  { id: 'eval', name: 'Evaluation', weightBp: 6000, color: '#e59a6b' },
  { id: 'won', name: 'Awarded', weightBp: 10000, color: '#3ecf8e' },
  { id: 'lost', name: 'Lost', weightBp: 0, color: '#5d6066' },
] as const;
export type StageId = (typeof STAGES)[number]['id'];
export const stageOf = (id: string) => STAGES.find((s) => s.id === id) ?? STAGES[0];
export const isOpenStage = (id: string) => id !== 'won' && id !== 'lost';

/** Allowed moves. Mirrors the opportunity_stage_transitions table; the server rejects anything else. */
export const TRANSITIONS: Record<StageId, StageId[]> = {
  opp: ['prep', 'lost'], prep: ['sub', 'opp', 'lost'], sub: ['eval', 'lost'], eval: ['won', 'lost'], won: [], lost: [],
};
export const canTransition = (from: string, to: string) => (TRANSITIONS[from as StageId] ?? []).includes(to as StageId);

export const REQUIREMENT_STATUSES = ['not_required', 'required', 'missing', 'uploaded', 'under_review', 'verified', 'rejected', 'expired'] as const;
export type RequirementStatus = (typeof REQUIREMENT_STATUSES)[number];
/** A checklist line still stands in the way of a submission unless it is verified or not required. */
export const isOutstanding = (s: string) => s !== 'verified' && s !== 'not_required';
export const REQUIREMENT_LABEL: Record<string, string> = {
  not_required: 'Not required', required: 'Required', missing: 'Missing', uploaded: 'Uploaded', under_review: 'Under review', verified: 'Verified', rejected: 'Rejected', expired: 'Expired',
};

export const PROCUREMENT_TYPES = { supplies: 'Supplies / technical procurement', works: 'Works', consult: 'Consultancy', services: 'Non-consultancy services' } as const;
export const TYPE_SHORT: Record<string, string> = { supplies: 'Supplies', works: 'Works', consult: 'Consultancy', services: 'Services' };
export const METHODS: Record<string, [string, number]> = {
  ODB: ['Open domestic bidding', 15], OIB: ['Open international bidding', 20], RDB: ['Restricted domestic bidding', 0], RIB: ['Restricted international bidding', 0],
  RFP: ['Request for proposals (consultancy)', 0], RFQ: ['Request for quotations', 0], DIR: ['Direct procurement', 0], MIC: ['Micro procurement', 0], PRV: ['Private client process', 0], UNK: ['Method not recorded', 0],
};
export const FUNDING: Record<string, string> = { GoU: 'Government of Uganda', WB: 'World Bank', AfDB: 'African Development Bank', PRV: 'Private client' };
export const EVAL_STEPS = ['prelim', 'tech', 'fin', 'cc'] as const;

export const TASK_CATEGORIES = ['Approval', 'Registration', 'Delivery', 'Authorization', 'Legal & guarantees', 'Bid follow-up', 'Client engagement', 'Finance & admin', 'Contract set-up', 'Task'] as const;
export const TASK_STATUS: Record<string, [string, string]> = { open: ['Open', '#7f9cc9'], waiting: ['Waiting on client', '#e2b35a'], blocked: ['Blocked', '#e5484d'], closed: ['Closed', '#3ecf8e'] };
export const TASK_PRIORITY: Record<string, string> = { routine: 'Routine', watch: 'Watch', critical: 'Critical' };

// ── dates. Business dates are Africa/Kampala (UTC+3, no daylight saving); timestamps are stored in UTC. ──
export const BUSINESS_TZ = 'Africa/Kampala';
export const isIsoDate = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z'));
export function businessToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: BUSINESS_TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}
const utc = (d: string) => new Date(d + 'T00:00:00Z');
const iso = (d: Date) => d.toISOString().slice(0, 10);
/** Whole calendar days from `from` to `to` (negative when `to` is in the past). */
export const daysBetween = (from: string, to: string) => Math.round((utc(to).getTime() - utc(from).getTime()) / 864e5);

// Uganda public holidays. Eid dates follow the moon and are approximate: review this list every year.
export const UG_HOLIDAYS = new Set(['2026-01-01', '2026-01-26', '2026-02-16', '2026-03-08', '2026-03-20', '2026-04-03', '2026-04-06', '2026-05-01', '2026-05-27', '2026-06-03', '2026-06-09', '2026-10-09', '2026-12-25', '2026-12-26',
  '2027-01-01', '2027-01-26', '2027-02-16', '2027-03-08', '2027-03-10', '2027-03-26', '2027-03-29', '2027-05-01', '2027-05-17', '2027-06-03', '2027-06-09', '2027-10-09', '2027-12-25', '2027-12-26']);
export const isWorkingDay = (d: string) => { const w = utc(d).getUTCDay(); return w > 0 && w < 6 && !UG_HOLIDAYS.has(d); };
export function addWorkingDays(start: string, n: number): string {
  const d = utc(start); let k = 0;
  while (k < n) { d.setUTCDate(d.getUTCDate() + 1); if (isWorkingDay(iso(d))) k++; }
  return iso(d);
}
/** Working days elapsed after `start`, up to and including `today`. */
export function workingDaysSince(start: string, today: string): number {
  const d = utc(start), t = utc(today); let k = 0;
  while (d < t) { d.setUTCDate(d.getUTCDate() + 1); if (isWorkingDay(iso(d))) k++; }
  return k;
}
