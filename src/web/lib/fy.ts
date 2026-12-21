// The Government of Uganda financial year runs from 1 July to 30 June (Public Finance Management Act, 2015).
// Public procurement follows it: entities plan against the year's budget and spend it before 30 June.

export interface FinancialYear { label: string; start: string; end: string; day: number; days: number; left: number; quarter: 1 | 2 | 3 | 4; months: string[] }

const iso = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const utc = (s: string) => Date.parse(s + 'T00:00:00Z');

export function financialYear(todayIso: string): FinancialYear {
  const y = +todayIso.slice(0, 4), m = +todayIso.slice(5, 7), first = m >= 7 ? y : y - 1;
  const start = iso(first, 7, 1), end = iso(first + 1, 6, 30);
  const days = Math.round((utc(end) - utc(start)) / 864e5) + 1, day = Math.round((utc(todayIso) - utc(start)) / 864e5) + 1;
  const months = Array.from({ length: 12 }, (_, i) => { const mm = ((6 + i) % 12) + 1; return `${mm >= 7 ? first : first + 1}-${String(mm).padStart(2, '0')}`; });
  return { label: `FY ${first}/${String(first + 1).slice(2)}`, start, end, day, days, left: days - day, quarter: (Math.floor(((m + 5) % 12) / 3) + 1) as 1 | 2 | 3 | 4, months };
}

export const longDate = (s: string) => new Date(s + 'T00:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
