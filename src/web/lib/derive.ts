// Everything the dashboard shows is worked out here from stored records, using today's real date.
// Each figure's definition is written up in docs/METRICS.md: change both together.
import type { Company, Data, Opportunity, Task } from '../api';
import { applyBp, formatCompact, sumByCurrency } from '../../shared/money';
import { EVAL_STEPS, METHODS, addWorkingDays, businessToday, daysBetween, isOpenStage, isOutstanding, stageOf, workingDaysSince } from '../../shared/rules';

export type Level = 'ok' | 'warn' | 'crit';
export const HC: Record<Level, string> = { ok: '#3ecf8e', warn: '#e2b35a', crit: '#e5484d' };
export const HL: Record<Level, string> = { ok: 'On track', warn: 'Watch', crit: 'At risk' };
export const RANK: Record<Level, number> = { ok: 0, warn: 1, crit: 2 };
const MN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const today = () => businessToday();
/** Days from today to a date: negative when it has passed. */
export const daysTo = (d: string) => daysBetween(today(), d);
export const fd = (d: string | null | undefined) => { if (!d) return '—'; const [, m, day] = d.slice(0, 10).split('-'); return `${MN[+m - 1]} ${+day}`; };
export const fm = formatCompact;
export const ago = (isoTs: string) => { const m = Math.round((Date.now() - Date.parse(isoTs)) / 6e4); return m < 1 ? 'just now' : m < 60 ? `${m}m ago` : m < 1440 ? `${Math.round(m / 60)}h ago` : `${Math.round(m / 1440)}d ago`; };

export const isOpen = (o: Opportunity) => isOpenStage(o.stageId);
export const preparing = (o: Opportunity) => o.stageId === 'opp' || o.stageId === 'prep';
/** Still shown as being prepared, but its deadline has gone and nobody recorded whether it was submitted. */
export const passed = (o: Opportunity) => preparing(o) && !!o.deadlineOn && daysTo(o.deadlineOn) < 0;

export function checklist(d: Data, o: Opportunity) {
  const all = d.requirements.filter((r) => r.opportunityId === o.id), needed = all.filter((r) => r.status !== 'not_required');
  const done = needed.filter((r) => !isOutstanding(r.status)).length;
  // "Reported" means a person has touched the list: an untouched list of 'required' rows tells us nothing yet.
  return { all, needed, done, outstanding: needed.length - done, reported: all.some((r) => r.status !== 'required') };
}

export function health(o: Opportunity): Level {
  if (!isOpen(o)) return 'ok';
  if (preparing(o)) {
    if (!o.deadlineOn) return 'warn';
    const d = daysTo(o.deadlineOn);
    return d < 0 ? 'warn' : d <= 7 ? 'crit' : d <= 14 ? 'warn' : 'ok';
  }
  return o.deadlineOn && workingDaysSince(o.deadlineOn, today()) > o.evaluationDays + 10 ? 'warn' : 'ok';
}

/** 0 (low) to 100 (high). Weighs time to closing, an unreported checklist, a missing owner or value, and overdue evaluation. */
export function riskOf(d: Data, o: Opportunity): number | null {
  if (!isOpen(o)) return null;
  let r = 0;
  if (preparing(o)) {
    const days = o.deadlineOn ? daysTo(o.deadlineOn) : 30;
    r = days < 0 ? 70 : Math.max(0, Math.min(45, (21 - days) * 2.4));
    const c = checklist(d, o);
    if (!c.reported) r += 18; else r += Math.round(25 * (c.outstanding / Math.max(1, c.needed.length)));
    if (!o.ownerUserId) r += 10;
    if (o.estimatedValueMinor === null) r += 6;
  } else {
    const w = o.deadlineOn ? workingDaysSince(o.deadlineOn, today()) : 0;
    r = 18 + Math.max(0, Math.min(50, (w - o.evaluationDays) * 1.1));
  }
  return Math.round(Math.max(3, Math.min(97, r)));
}
export const riskLabel = (r: number) => (r < 34 ? 'Low' : r < 64 ? 'Medium' : 'High');

export interface Clock { key: string; level: Level; title: string; detail: string; value: string }
/** Statutory and procedural clocks running on a bid (PPDA timelines, in working days where the rules say so). */
export function clocks(o: Opportunity): Clock[] {
  const L: Clock[] = [], method = METHODS[o.method] ?? METHODS.UNK;
  if (isOpen(o) && preparing(o) && o.deadlineOn) {
    const d = daysTo(o.deadlineOn);
    if (d < 0) L.push({ key: 'close', level: 'warn', title: `Deadline passed ${fd(o.deadlineOn)}`, detail: 'Submission status not reported', value: `${-d}d ago` });
    else L.push({ key: 'close', level: d <= 7 ? 'crit' : d <= 14 ? 'warn' : 'ok', title: `Bid closes ${fd(o.deadlineOn)}`, detail: `${d} days left · late bids are rejected`, value: `${d}d` });
    if (o.publishedOn && method[1]) {
      const per = daysBetween(o.publishedOn, o.deadlineOn);
      if (per < method[1]) L.push({ key: 'per', level: 'warn', title: `Bidding period is ${per} days`, detail: `Under the ${method[1]}-day minimum for ${method[0].toLowerCase()}. Check for an addendum or raise it with the PDU`, value: `${per}d` });
    }
    if (o.prebidOn && daysTo(o.prebidOn) >= 0) L.push({ key: 'pre', level: 'ok', title: `Pre-bid meeting ${fd(o.prebidOn)}`, detail: 'Attend and collect the minutes; clarifications become addenda', value: `${daysTo(o.prebidOn)}d` });
  }
  if ((o.stageId === 'sub' || o.stageId === 'eval') && o.deadlineOn) {
    const w = workingDaysSince(o.deadlineOn, today()), ep = o.evaluationDays;
    L.push({ key: 'eval', level: w > ep ? 'warn' : 'ok', title: w > ep ? `Evaluation ${w - ep} working days past schedule` : `Evaluation: day ${w} of ${ep}`,
      detail: w > ep ? `Planned within ${ep} working days of closing. Ask the ${o.entityName} PDU for an update` : `Planned within ${ep} working days of closing (${fd(addWorkingDays(o.deadlineOn, ep))})`, value: `${w}/${ep}` });
  }
  return L;
}

export const PSTEPS: [string, string, string][] = [['notice', 'Notice', 'Bid notice published'], ['prebid', 'Pre-bid', 'Pre-bid meeting / site visit'], ['open', 'Opening', 'Closing & public opening'], ['prelim', 'Prelim', 'Preliminary (administrative) check'],
  ['tech', 'Technical', 'Detailed technical evaluation'], ['fin', 'Financial', 'Financial comparison'], ['cc', 'Award', 'Contracts committee award'], ['beb', 'BEB', 'Best evaluated bidder notice'], ['sign', 'Signed', 'Contract signature'], ['perf', 'Security', 'Performance security lodged']];
/** How far along the ten PPDA steps a bid is, from what has been recorded. */
export function processIndex(o: Opportunity): number {
  if (o.stageId === 'won') return 7;
  if (o.stageId === 'lost') return o.submitted === 0 ? 2 : 5;
  if (o.stageId === 'eval') return 3 + Math.max(0, EVAL_STEPS.indexOf((o.evalStep || 'prelim') as (typeof EVAL_STEPS)[number]));
  if (o.stageId === 'sub') return 2;
  return o.prebidOn && daysTo(o.prebidOn) < 0 ? 1 : 0;
}

// ── scope: the whole group (filtered by the legend) or one company ──
export interface Scope { companyIds: Set<string>; group: boolean }
export const inScope = (s: Scope, x: { companyId: string }) => s.companyIds.has(x.companyId);

export const lastUpdate = (d: Data, t: Task) => d.taskComments.filter((c) => c.entityId === t.id).reduce((m, c) => (c.onDate > m ? c.onDate : m), t.openedOn);
export const isStale = (d: Data, t: Task) => t.status !== 'closed' && -daysTo(lastUpdate(d, t)) > 7;

/** Accountability: of the open matters, how many have an owner, a date and an update in the last 7 days. */
export function accountability(d: Data, s: Scope) {
  const all = d.tasks.filter((t) => inScope(s, t)), open = all.filter((t) => t.status !== 'closed');
  const owned = open.filter((t) => t.ownerUserId).length, dated = open.filter((t) => t.dueOn).length, fresh = open.filter((t) => !isStale(d, t)).length;
  const full = open.filter((t) => t.ownerUserId && t.dueOn && !isStale(d, t)).length;
  return { all, open, owned, dated, fresh, full, stale: open.length - fresh, coverage: open.length ? full / open.length : 1, closed: all.length - open.length, critical: open.filter((t) => t.priority === 'critical').length };
}

export function numbers(d: Data, s: Scope) {
  const B = d.opportunities.filter((o) => inScope(s, o)), open = B.filter(isOpen), decided = B.filter((o) => !isOpen(o)), won = B.filter((o) => o.stageId === 'won');
  const pipeline = sumByCurrency(open.map((o) => ({ amountMinor: o.estimatedValueMinor, currency: o.currency })));
  const weighted = sumByCurrency(open.filter((o) => o.estimatedValueMinor !== null).map((o) => ({ amountMinor: applyBp(o.estimatedValueMinor!, stageOf(o.stageId).weightBp), currency: o.currency })));
  const prep = open.filter(preparing);
  return {
    all: B, open, decided, won, pipeline, weighted, preparing: prep.length, withEntity: open.length - prep.length,
    winRate: decided.length ? won.length / decided.length : null,
    due30: prep.filter((o) => o.deadlineOn && daysTo(o.deadlineOn) >= 0 && daysTo(o.deadlineOn) <= 30).length,
    due14: prep.filter((o) => o.deadlineOn && daysTo(o.deadlineOn) >= 0 && daysTo(o.deadlineOn) <= 14).length,
    statusUnknown: B.filter(passed).length,
    outstandingDocs: prep.reduce((a, o) => a + checklist(d, o).outstanding, 0),
    atRisk: open.filter((o) => health(o) !== 'ok'),
    next: prep.filter((o) => o.deadlineOn && daysTo(o.deadlineOn) >= 0).sort((a, b) => a.deadlineOn!.localeCompare(b.deadlineOn!))[0] as Opportunity | undefined,
  };
}
/** "UGX 28.7B" or "UGX 28.7B · USD 150M": one figure per currency, never a blended total. */
export const moneyList = (totals: { currency: string; minor: number }[], bare = false) => (totals.length ? totals.map((t) => fm(t.minor, t.currency, bare && totals.length === 1)).join(' · ') : '—');

export interface Issue { level: Level; title: string; detail: string; kind: 'opportunity' | 'task' | 'request'; id: string; companyId: string; days: number; recommend: string }
export function issues(d: Data, s: Scope, companies: Company[]): Issue[] {
  const L: Issue[] = [], mark = (id: string) => companies.find((c) => c.id === id)?.mark ?? '';
  for (const o of d.opportunities.filter((x) => inScope(s, x) && isOpen(x))) {
    const m = mark(o.companyId), c = checklist(d, o);
    if (passed(o)) L.push({ level: 'warn', kind: 'opportunity', id: o.id, companyId: o.companyId, days: 0, title: `${m}: ${o.entityName} deadline passed, no status recorded`, detail: `${o.title} closed ${fd(o.deadlineOn)}. Nobody has recorded whether it was submitted.`, recommend: `Confirm whether ${o.title} (${o.entityName}) was submitted` });
    else if (preparing(o) && o.deadlineOn && daysTo(o.deadlineOn) <= 7) {
      const dd = daysTo(o.deadlineOn);
      L.push({ level: 'crit', kind: 'opportunity', id: o.id, companyId: o.companyId, days: dd, title: `${m}: ${o.entityName} closes in ${dd} day${dd === 1 ? '' : 's'}`,
        detail: `${o.title}. ${c.reported ? `${c.outstanding} of ${c.needed.length} checklist items not verified` : 'Document checklist not started'}${o.estimatedValueMinor === null ? '; bid value not recorded' : ''}.`, recommend: `Work the document checklist for ${o.title} before ${fd(o.deadlineOn)}` });
    }
    if (o.stageId === 'eval' && o.deadlineOn) {
      const w = workingDaysSince(o.deadlineOn, today());
      if (w > o.evaluationDays + 10) L.push({ level: 'warn', kind: 'opportunity', id: o.id, companyId: o.companyId, days: 0, title: `${m}: ${o.entityName} evaluation at ${w} working days`, detail: `${o.title}. Closed ${fd(o.deadlineOn)}. Ask the PDU for the status.`, recommend: `Ask the ${o.entityName} PDU for the evaluation status of ${o.title}` });
    }
  }
  for (const t of d.tasks.filter((x) => inScope(s, x) && x.status !== 'closed' && x.priority === 'critical')) {
    const owner = d.people.find((p) => p.id === t.ownerUserId);
    L.push({ level: 'crit', kind: 'task', id: t.id, companyId: t.companyId, days: 0, title: `${mark(t.companyId)}: ${t.title}`, detail: `${t.category} · ${t.counterpart}. ${owner ? 'Owner: ' + owner.shortName : t.ownerLabel ? 'With: ' + t.ownerLabel : 'No owner assigned'} · last update ${fd(lastUpdate(d, t))}.`,
      recommend: owner ? `Get a dated status update from ${owner.shortName}: ${t.title}` : `Give “${t.title}” an owner and a target date` });
  }
  for (const r of d.requests.filter((x) => inScope(s, x) && !x.answeredAt)) {
    const age = -daysTo(r.requestedAt.slice(0, 10));
    L.push({ level: 'crit', kind: 'request', id: r.id, companyId: r.companyId, days: 0, title: `Chairman’s request open ${age} days: ${r.title}`, detail: `Asked ${fd(r.requestedAt)}: ${r.asks.join(', ').toLowerCase()}.`, recommend: `Answer the Chairman’s request on ${r.title}` });
  }
  return L.sort((a, b) => RANK[b.level] - RANK[a.level] || a.days - b.days);
}

/** Per-person workload from the bids and matters they own. */
export function personStats(d: Data, s: Scope, personId: string, capacity: number) {
  const own = d.opportunities.filter((o) => o.ownerUserId === personId && inScope(s, o)), open = own.filter(isOpen), decided = own.filter((o) => !isOpen(o));
  const matters = d.tasks.filter((t) => inScope(s, t) && t.status !== 'closed' && (t.ownerUserId === personId || d.taskAssignments.some((a) => a.taskId === t.id && a.userId === personId)));
  const load = open.reduce((a, o) => { const dd = o.deadlineOn ? daysTo(o.deadlineOn) : 30; return a + (preparing(o) ? (dd <= 7 ? 1.5 : dd <= 21 ? 1 : 0.5) : 0.3); }, 0) + matters.length * 0.5;
  const won = decided.filter((o) => o.stageId === 'won').length;
  return { own, open, decided, won, matters, load, loadPct: Math.min(1.3, load / Math.max(1, capacity)), winRate: decided.length ? won / decided.length : null };
}
export const loadColor = (p: number) => (p > 1 ? '#e5484d' : p > 0.8 ? '#e2b35a' : '#3ecf8e');
