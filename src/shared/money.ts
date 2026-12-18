// Money is always an integer count of minor units plus a currency code. No floats ever touch an amount:
// sums use BigInt, parsing works on digit strings, and totals are kept per currency (never silently combined).

export const CURRENCIES = { UGX: 0, USD: 2, EUR: 2, KES: 2, GBP: 2 } as const;
export type Currency = keyof typeof CURRENCIES;
export const isCurrency = (c: unknown): c is Currency => typeof c === 'string' && c in CURRENCIES;

/** Accepts an integer number or a digit string ("1250000", "1,250,000", "94176.50") and returns minor units. */
export function parseMinor(input: unknown, currency: Currency): number | null {
  if (input === null || input === undefined || input === '') return null;
  const exp = CURRENCIES[currency];
  if (typeof input === 'number') return Number.isSafeInteger(input) && input >= 0 ? input : null;
  if (typeof input !== 'string') return null;
  const s = input.replace(/[,\s_]/g, '');
  const m = /^(\d+)(?:\.(\d+))?$/.exec(s);
  if (!m) return null;
  const frac = m[2] ?? '';
  if (frac.length > exp) return null; // more precision than the currency has: reject rather than round
  const minor = BigInt(m[1]) * 10n ** BigInt(exp) + BigInt((frac + '0'.repeat(exp)).slice(0, exp) || '0');
  return minor <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(minor) : null;
}

/** Totals per currency, computed exactly. Rows with a null amount are counted as "not recorded", not as zero. */
export function sumByCurrency(rows: { amountMinor: number | null; currency: string }[]) {
  const totals = new Map<string, bigint>();
  let unrecorded = 0;
  for (const r of rows) {
    if (r.amountMinor === null || r.amountMinor === undefined) { unrecorded++; continue; }
    totals.set(r.currency, (totals.get(r.currency) ?? 0n) + BigInt(r.amountMinor));
  }
  return { totals: [...totals].map(([currency, minor]) => ({ currency, minor: Number(minor) })), unrecorded };
}

/** Exact weighted value: amount × basis points / 10 000, rounded half up in integer arithmetic. */
export const applyBp = (amountMinor: number, bp: number) => Number((BigInt(amountMinor) * BigInt(bp) + 5000n) / 10000n);

/** "UGX 12.74B", "USD 150M". Display only: never parse a formatted value back into an amount. */
export function formatCompact(minor: number | null | undefined, currency: string, bare = false): string {
  if (minor === null || minor === undefined) return '—';
  const exp = (CURRENCIES as Record<string, number>)[currency] ?? 0;
  const v = minor / 10 ** exp, a = Math.abs(v), sign = v < 0 ? '−' : '';
  const t = !v ? '0' : a >= 1e9 ? (a / 1e9).toFixed(2).replace(/\.?0+$/, '') + 'B' : a >= 1e6 ? (a / 1e6).toFixed(1).replace(/\.0$/, '') + 'M' : a >= 1e3 ? Math.round(a / 1e3) + 'K' : String(Math.round(a));
  return (bare ? '' : currency + ' ') + sign + t;
}

/** "UGX 3,954,724,401" */
export function formatFull(minor: number | null | undefined, currency: string): string {
  if (minor === null || minor === undefined) return '—';
  const exp = (CURRENCIES as Record<string, number>)[currency] ?? 0;
  const s = String(Math.abs(minor)).padStart(exp + 1, '0');
  const whole = s.slice(0, s.length - exp).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${currency} ${minor < 0 ? '−' : ''}${whole}${exp ? '.' + s.slice(-exp) : ''}`;
}
