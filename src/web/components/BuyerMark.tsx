import { useEffect, useSyncExternalStore, type CSSProperties } from 'react';
import { ApiError, api, type Buyer, type BuyerKind } from '../api';
import { acronymOf, guessKind } from '../../shared/buyers';
export { guessKind };

// Procuring entities: one shared copy of the register, and the mark that stands for each buyer. The mark is the
// uploaded logo when there is one; otherwise a monogram built from the name, ringed by the kind of body.

export const KIND_LABEL: Record<BuyerKind, string> = { ministry: 'Ministry', agency: 'Agency or authority', local: 'Local government', institution: 'Institution', other: 'Other' };
export const KIND_PLURAL: Record<BuyerKind, string> = { ministry: 'Ministries', agency: 'Agencies', local: 'Local government', institution: 'Institutions', other: 'Other' };
const RING: Record<BuyerKind, string> = { ministry: '#e2b35a', agency: '#7fb0ff', local: '#3ecf8e', institution: '#f2c6a0', other: 'rgba(255,255,255,.28)' };
const STOP = new Set(['of', 'and', 'the', 'for', 'in', 'on', 'to', '&', 'ltd', 'limited', 'plc', 'co', 'company']);

export const buyerKey = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();
export function monogram(name: string) {
  const acr = acronymOf(name); if (acr && acr.length <= 5) return acr.toUpperCase();
  const words = name.replace(/[()[\],.'’]/g, ' ').split(/\s+/).filter((w) => w && !STOP.has(w.toLowerCase()));
  return (words.length > 1 ? words.slice(0, 4).map((w) => w[0]) : [name.slice(0, 2)]).join('').toUpperCase() || '?';
}
const hue = (s: string) => { let h = 0; for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) % 360; return h; };

let state: { buyers: Buyer[]; canEdit: boolean } | null = null, loadError = '', inflight: Promise<void> | null = null;
const subs = new Set<() => void>();
export function loadBuyers() {
  inflight ??= api.get<{ buyers: Buyer[]; canEdit: boolean }>('/buyers')
    .then((r) => { state = r; loadError = ''; }, (e) => { loadError = e instanceof ApiError ? e.message : 'Could not load buyers.'; })
    .finally(() => { inflight = null; subs.forEach((f) => f()); });
  return inflight;
}
export function useBuyers() {
  const s = useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => state, () => state);
  useEffect(() => { if (!state && !inflight) void loadBuyers(); }, []);
  return { data: s, error: loadError, byKey: new Map((s?.buyers ?? []).map((b) => [b.key, b])) };
}

export function BuyerMark({ name, buyer, size = 32 }: { name: string; buyer?: Buyer; size?: number }) {
  const kind = buyer?.kind ?? guessKind(name), text = (buyer?.shortName || monogram(name)).slice(0, 5), h = hue(buyerKey(name));
  const style = { '--bm': `${size}px`, '--ring': RING[kind], '--h': h, fontSize: Math.max(8, size * (text.length > 3 ? 0.27 : 0.34)) } as CSSProperties;
  if (buyer?.logo) return <span className="bmark logo" style={style} title={name}><img src={buyer.logo} alt="" loading="lazy" decoding="async" /></span>;
  return <span className="bmark" style={style} title={`${name} · ${KIND_LABEL[kind]}`} aria-hidden="true">{text}</span>;
}
