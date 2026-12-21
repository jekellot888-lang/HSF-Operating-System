import { useEffect, type CSSProperties, type ReactNode } from 'react';
import { useStore } from '../store';
import type { Level } from '../lib/derive';

// Small building blocks, all drawn with the prototype's own class names (styles/prototype.css).

const P: Record<string, ReactNode> = {
  home: <path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" />,
  command: <><path d="M4 18a10 10 0 1 1 16 0" /><path d="M12 14l4-5" /><circle cx="12" cy="14" r="1.6" /></>,
  gauge: <><path d="M4 18a10 10 0 1 1 16 0" /><path d="M12 14l4-5" /></>,
  pipeline: <><rect x="3" y="4" width="5" height="16" rx="1.5" /><rect x="10" y="4" width="5" height="11" rx="1.5" /><rect x="17" y="4" width="4" height="7" rx="1.5" /></>,
  contracts: <><path d="M7 3h7l5 5v13H7z" /><path d="M14 3v5h5M10 13h6M10 17h6" /></>,
  finance: <path d="M4 20V11M9.3 20V5M14.6 20v-7M20 20v-11" />,
  calendar: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></>,
  updates: <><path d="M4 5h16v11H8l-4 4z" /><path d="M8 9h8M8 12h5" /></>,
  search: <><circle cx="11" cy="11" r="6" /><path d="M20 20l-4.5-4.5" /></>,
  brief: <><path d="M4 6h10M4 12h7M4 18h10" /><path d="M16 11l2 2 4-4" /><path d="M16 17l2 2 4-4" /></>,
  out: <path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10" />,
  file: <><path d="M4 4h6l2 2h8v14H4z" /><path d="M8 12h8M8 16h5" /></>,
  documents: <><path d="M8 3h8l4 4v14H8z" /><path d="M4 7v14h4" /><path d="M11 12l2 2 4-4" /></>,
  market: <><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" /></>,
  deals: <><path d="M3 12l4-4 4 3 5-5 5 4" /><path d="M3 20h18" /><circle cx="7" cy="8" r="1.3" /><circle cx="16" cy="6" r="1.3" /></>,
  team: <><circle cx="9" cy="8" r="3.2" /><path d="M3 20c.6-3.6 3-5.5 6-5.5s5.4 1.9 6 5.5" /><circle cx="17" cy="9" r="2.4" /><path d="M16 14.6c2.6.2 4.4 1.9 5 5.4" /></>,
  buyers: <><path d="M3 21h18M4 10h16M12 3l9 5H3z" /><path d="M6 10v8M10 10v8M14 10v8M18 10v8" /></>,
  contacts: <><path d="M6 3h12a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H6z" /><path d="M4 7h3M4 12h3M4 17h3" /><circle cx="12.5" cy="10" r="2.3" /><path d="M9 16c.5-1.9 1.8-2.9 3.5-2.9s3 1 3.5 2.9" /></>,
  connect: <><path d="M9 3v5M15 3v5" /><path d="M6 8h12v3a6 6 0 0 1-12 0z" /><path d="M12 17v4" /></>,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>,
  list: <path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01" />,
  bell: <><path d="M6 16V11a6 6 0 1 1 12 0v5l2 2H4z" /><path d="M10 20a2 2 0 0 0 4 0" /></>,
};
export const Icon = ({ name }: { name: string }) => <svg viewBox="0 0 24 24" aria-hidden="true">{P[name] ?? P.command}</svg>;
export const PathIcon = ({ d }: { d: string }) => <svg viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg>;

export const Avatar = ({ initials, small, style }: { initials: string; small?: boolean; style?: CSSProperties }) => <span className={`av ${small ? 's' : ''}`} style={style}>{initials}</span>;

export function PersonChip({ id, fallback }: { id: string | null | undefined; fallback?: string }) {
  const p = useStore().person(id);
  if (!p) return fallback ? <span className="person"><Avatar initials="··" small />{fallback}</span> : <span className="dpill dn">Unassigned</span>;
  return <span className="person"><Avatar initials={p.initials} small />{p.shortName || p.name}</span>;
}

export const Kpi = ({ icon, value, label, good, onClick }: { icon: string; value: ReactNode; label: string; good?: boolean; onClick?: () => void }) => (
  <div className="kpi" onClick={onClick} style={onClick ? { cursor: 'pointer' } : undefined} role={onClick ? 'button' : undefined} tabIndex={onClick ? 0 : undefined}
    onKeyDown={onClick ? (e) => e.key === 'Enter' && onClick() : undefined} title={onClick ? 'Show the records behind this figure' : undefined}>
    <i>{icon}</i><div><b style={good ? { color: 'var(--ok)' } : undefined}>{value}</b><small>{label}</small></div>
  </div>
);

export function Ticks({ n, of, color, count = 40 }: { n: number; of: number; color: string; count?: number }) {
  const k = Math.round(count * Math.min(1, n / Math.max(of, 1e-9)));
  return <div className="ticks">{Array.from({ length: count }, (_, i) => <span key={i} className={i < k ? 'on' : ''} style={i < k ? { background: color, animationDelay: `${i * 14}ms` } : undefined} />)}</div>;
}
export function TicksMulti({ parts, count = 40 }: { parts: [number, string][]; count?: number }) {
  const total = parts.reduce((a, p) => a + p[0], 0) || 1, cells: (string | null)[] = [];
  parts.forEach(([v, c]) => { for (let i = 0; i < Math.round((count * v) / total); i++) cells.push(c); });
  while (cells.length < count) cells.push(null);
  return <div className="ticks">{cells.slice(0, count).map((c, i) => <span key={i} className={c ? 'on' : ''} style={c ? { background: c, animationDelay: `${i * 14}ms` } : undefined} />)}</div>;
}

export function Gauge({ pct, color, value, label }: { pct: number; color: string; value: ReactNode; label: string }) {
  const N = 34, R = 38, k = Math.round(N * Math.max(0, Math.min(1, pct))), r2 = R - 12, C = 2 * Math.PI * r2;
  return (
    <svg width="92" height="84" viewBox="-46 -44 92 84" role="img" aria-label={`${value} ${label}`}>
      {Array.from({ length: N }, (_, i) => { const a = ((135 + (270 * i) / (N - 1)) * Math.PI) / 180;
        return <line key={i} x1={Math.cos(a) * R} y1={Math.sin(a) * R} x2={Math.cos(a) * (R - 7)} y2={Math.sin(a) * (R - 7)} stroke={i < k ? color : 'rgba(255,255,255,.12)'} strokeWidth="2.2" strokeLinecap="round" style={i < k ? { animation: `tk .4s ${i * 22}ms backwards` } : undefined} />; })}
      <circle r={r2} fill="none" stroke="rgba(255,255,255,.06)" strokeWidth="1.5" strokeDasharray={`${C * 0.75} ${C}`} transform="rotate(135)" />
      <circle r={r2} fill="none" stroke={color} strokeOpacity=".5" strokeWidth="1.5" strokeDasharray={`${C * 0.75 * Math.min(1, pct)} ${C}`} transform="rotate(135)" />
      <text y="5" textAnchor="middle" fill={color} fontSize="21" fontWeight="500">{value}</text><text y="19" textAnchor="middle" fill="#8b8d92" fontSize="8.5">{label}</text>
    </svg>
  );
}

export const Sx = ({ value, label, color }: { value: ReactNode; label: string; color: string }) => <div className="sx" style={{ '--c': color } as CSSProperties}><i /><b>{value}</b><small>{label}</small></div>;
export const RiskBar = ({ r, small }: { r: number; small?: boolean }) => <div className={`rmeter ${small ? 'sm' : ''}`} role="img" aria-label={`Risk ${r} of 100`}><b style={{ left: `${r}%` }} /></div>;
export const Dpill = ({ level, children }: { level?: Level | 'n'; children: ReactNode }) => <span className={`dpill ${level === 'crit' ? 'dn' : level === 'warn' ? 'w' : level === 'n' ? 'n' : ''}`}>{children}</span>;
export const Flag = ({ color, children }: { color: string; children?: ReactNode }) => <span className="flag" style={{ '--c': color } as CSSProperties}><i />{children}</span>;
export const c = (color: string, extra: CSSProperties = {}) => ({ '--c': color, ...extra }) as CSSProperties;

/** Records loaded from the reports have not been confirmed by anyone yet: say so wherever they appear. */
export const Unverified = ({ status }: { status: string }) => (status === 'unverified' ? <span className="rchip w" title="Loaded from the weekly reports. Not yet confirmed against source documents.">unverified</span> : status === 'demo' ? <span className="rchip n">demo</span> : null);

export function Modal({ title, sub, children, wide }: { title: ReactNode; sub?: ReactNode; children: ReactNode; wide?: boolean }) {
  const { closeModal } = useStore();
  useEffect(() => {
    const prior = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => {
      if(e.key==='Escape') closeModal();
      if(e.key!=='Tab') return;
      const nodes=Array.from(document.querySelectorAll<HTMLElement>('#mbody :is(button,input,textarea,select,a[href]):not(:disabled)')).filter(n=>n.getClientRects().length);
      if(!nodes.length)return;
      const first=nodes[0],last=nodes[nodes.length-1];
      if(document.activeElement===(e.shiftKey?first:last)){e.preventDefault();(e.shiftKey?last:first).focus();}
    };
    window.addEventListener('keydown', onKey);
    (document.querySelector('#mbody input, #mbody textarea, #mbody select') as HTMLElement | null)?.focus();
    return () => { window.removeEventListener('keydown', onKey); prior?.focus({preventScroll:true}); };
  }, [closeModal]);
  return (
    <div id="modal" className="on" onMouseDown={(e) => e.target === e.currentTarget && closeModal()}>
      <div className="mb" id="mbody" role="dialog" aria-labelledby="dialogTitle" aria-modal="true" style={wide ? { width: 'min(760px,100%)' } : undefined}>
        <h2 id="dialogTitle">{title}</h2>{sub && <p className="mut" style={{ margin: '-6px 0 12px', fontSize: 12 }}>{sub}</p>}{children}
      </div>
    </div>
  );
}
export const F = ({ label, children }: { label: string; children: ReactNode }) => <div className="f"><label>{label}{children}</label></div>;
export const Row2 = ({ children }: { children: ReactNode }) => <div className="fr">{children}</div>;
export const Actions = ({ children }: { children: ReactNode }) => <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 8, flexWrap: 'wrap' }}>{children}</div>;
export const Empty = ({ children }: { children: ReactNode }) => <div className="empty">{children}</div>;
