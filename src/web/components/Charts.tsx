import type React from 'react';
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';

// Night-sky charts for the overview: thin glowing marks on glass, one series each unless a legend says otherwise.
// Every chart has a hover layer and a screen-reader table (inside a clipped box: a table cannot shrink below its content), and draws only the records it is given.

const reduced = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Panels under the ref rise in as they first scroll into view, and their charts draw only then (CSS pauses the
 *  draw-in animations until a panel has `in`). Also feeds the pointer position to the hovered panel, for its edge light. */
export function useReveal<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    const els = [...root.querySelectorAll<HTMLElement>('.ins:not(.in)')];
    if (!els.length) return;
    if (reduced() || !('IntersectionObserver' in window)) { els.forEach((e) => e.classList.add('in')); return; }
    const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { rootMargin: '0px 0px -6% 0px', threshold: 0.1 });
    els.forEach((e) => io.observe(e));
    return () => io.disconnect();
  });
  useEffect(() => {
    const root = ref.current;
    if (!root || reduced()) return;
    let raf = 0;
    const move = (e: PointerEvent) => {
      const el = (e.target as Element).closest<HTMLElement>('.ins');
      if (!el) return;
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => { const r = el.getBoundingClientRect(); el.style.setProperty('--mx', `${e.clientX - r.left}px`); el.style.setProperty('--my', `${e.clientY - r.top}px`); });
    };
    root.addEventListener('pointermove', move);
    return () => { cancelAnimationFrame(raf); root.removeEventListener('pointermove', move); };
  }, []);
  return ref;
}

const NUM = /(\d[\d,]*(?:\.\d+)?)/;
const likeSample = (sample: string, v: number) => {
  const dec = sample.split('.')[1]?.length ?? 0;
  return sample.includes(',') ? v.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec }) : v.toFixed(dec);
};
/** Counts every number in a piece of text up from zero (or from its last value) once the element is on screen. */
export function useCountText<T extends Element>(text: string, ms = 1100) {
  const ref = useRef<T>(null), seen = useRef(false), prev = useRef<number[] | null>(null);
  const [shown, setShown] = useState(() => (reduced() ? text : text.split(NUM).map((p, i) => (i % 2 ? likeSample(p, 0) : p)).join('')));
  useEffect(() => {
    const el = ref.current, parts = text.split(NUM), target = parts.filter((_, i) => i % 2).map((p) => parseFloat(p.replace(/,/g, '')));
    if (!el || reduced() || !('IntersectionObserver' in window)) { setShown(text); prev.current = target; return; }
    let raf = 0, io: IntersectionObserver | undefined;
    const run = () => {
      const from = prev.current?.length === target.length ? prev.current : target.map(() => 0), t0 = performance.now();
      const tick = (t: number) => {
        const q = Math.min(1, (t - t0) / ms), e = 1 - Math.pow(1 - q, 3);
        setShown(parts.map((p, i) => (i % 2 ? likeSample(p, from[(i - 1) / 2] + (target[(i - 1) / 2] - from[(i - 1) / 2]) * e) : p)).join(''));
        if (q < 1) raf = requestAnimationFrame(tick); else { prev.current = target; setShown(text); }
      };
      raf = requestAnimationFrame(tick);
    };
    if (seen.current) run();
    else { io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { seen.current = true; io!.disconnect(); run(); } }); io.observe(el); }
    return () => { cancelAnimationFrame(raf); io?.disconnect(); };
  }, [text, ms]);
  return [ref, shown] as const;
}
export function CountText({ text, className }: { text: string; className?: string }) {
  const [ref, shown] = useCountText<HTMLSpanElement>(text);
  return <span ref={ref} className={className} aria-label={text}><span aria-hidden="true">{shown}</span></span>;
}

/** A tab strip whose violet pill slides to the chosen tab. */
export function ChartTabs({ tabs, value, onChange, label }: { tabs: { key: string; label: string }[]; value: string; onChange: (k: string) => void; label: string }) {
  const wrap = useRef<HTMLDivElement>(null), [ind, setInd] = useState<{ x: number; w: number } | null>(null);
  useLayoutEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const place = () => { const b = el.querySelector<HTMLElement>(`[data-k="${CSS.escape(value)}"]`); if (b) setInd({ x: b.offsetLeft, w: b.offsetWidth }); };
    place();
    const ro = new ResizeObserver(place); ro.observe(el);
    return () => ro.disconnect();
  }, [value, tabs.length]);
  return (
    <div className="ctabs" role="tablist" aria-label={label} ref={wrap}>
      {ind && <i className="ctabs-ind" style={{ transform: `translateX(${ind.x}px)`, width: ind.w }} />}
      {tabs.map((t) => <button key={t.key} type="button" role="tab" data-k={t.key} aria-selected={t.key === value} className={t.key === value ? 'on' : ''} onClick={() => onChange(t.key)}>{t.label}</button>)}
    </div>
  );
}

/** A hover tooltip positioned over the mark that raised it. */
function useTip() {
  const wrap = useRef<HTMLDivElement>(null), [tip, setTip] = useState<{ x: number; y: number; body: ReactNode } | null>(null);
  const show = (e: React.SyntheticEvent, body: ReactNode) => {
    const w = wrap.current!.getBoundingClientRect(), r = (e.currentTarget as Element).getBoundingClientRect();
    setTip({ x: Math.min(w.width - 70, Math.max(70, r.left + r.width / 2 - w.left)), y: r.top - w.top, body });
  };
  const bind = (body: ReactNode) => ({ onMouseEnter: (e: React.MouseEvent) => show(e, body), onFocus: (e: React.FocusEvent) => show(e, body), onMouseLeave: () => setTip(null), onBlur: () => setTip(null) });
  return { wrap, bind, el: tip && <div className="ctip" style={{ left: tip.x, top: tip.y }}>{tip.body}</div> };
}

const SrTable = ({ caption, head, rows }: { caption: string; head: string[]; rows: (string | number)[][] }) => (
  <div className="sr-only"><table><caption>{caption}</caption><thead><tr>{head.map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead><tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => (j ? <td key={j}>{c}</td> : <th key={j} scope="row">{c}</th>))}</tr>)}</tbody></table></div>
);

/** Vertical light-sticks: one thin glowing bar per category, count above, name below. `split` draws a rule before that index. */
export function Lightsticks({ bars, split, caption, onPick }: { bars: { key: string; label: string; value: number; detail?: string }[]; split?: number; caption: string; onPick?: (key: string) => void }) {
  const { wrap, bind, el } = useTip(), step = 64, W = bars.length * step, base = 132, top = 26, mx = Math.max(1, ...bars.map((b) => b.value));
  return (
    <div className="chart" ref={wrap}>
      <svg viewBox={`0 0 ${W} 168`} className="sticks" role="img" aria-label={caption}>
        <defs><filter id="lsGlow" x="-200%" y="-20%" width="500%" height="140%"><feGaussianBlur stdDeviation="3.2" /></filter></defs>
        <line x1="0" x2={W} y1={base + 0.5} y2={base + 0.5} className="axis" />
        {split !== undefined && <><line x1={split * step} x2={split * step} y1={top - 14} y2={base} className="rule" /><text x={split * step + 6} y={top - 6} className="cap">decided</text></>}
        {bars.map((b, i) => {
          const x = i * step + step / 2, h = (b.value / mx) * (base - top), y = base - h;
          return (
            <g key={b.key} className={`stick ${onPick ? 'pick' : ''}`} tabIndex={0} role="button" aria-label={`${b.label}: ${b.value}${b.detail ? `, ${b.detail}` : ''}`}
              onClick={() => onPick?.(b.key)} onKeyDown={(e) => e.key === 'Enter' && onPick?.(b.key)} {...bind(<><b>{b.label}</b><span>{b.value} bid{b.value === 1 ? '' : 's'}</span>{b.detail && <span className="mut">{b.detail}</span>}</>)}>
              <rect x={x - step / 2} y={0} width={step} height={168} fill="transparent" />
              {b.value > 0 ? <>
                <line x1={x} x2={x} y1={base} y2={y} className="glow" filter="url(#lsGlow)" style={{ animationDelay: `${i * 70}ms` } as CSSProperties} />
                <line x1={x} x2={x} y1={base} y2={y} className="bar" style={{ animationDelay: `${i * 70}ms` } as CSSProperties} />
              </> : <circle cx={x} cy={base} r="2.5" className="zero" />}
              <text x={x} y={Math.min(y, base) - 9} className="val">{b.value}</text>
              <text x={x} y={base + 18} className="lab">{b.label}</text>
            </g>);
        })}
      </svg>
      {el}
      <SrTable caption={caption} head={['Stage', 'Bids', 'Detail']} rows={bars.map((b) => [b.label, b.value, b.detail ?? ''])} />
    </div>
  );
}

/** A half-circle gauge with a glowing violet arc, the headline number in its bowl. */
export function HalfGauge({ pct, big, label }: { pct: number; big: string; label: string }) {
  const cx = 130, cy = 128, r = 98, arc = `M${cx - r} ${cy} A${r} ${r} 0 0 1 ${cx + r} ${cy}`, L = Math.PI * r, p = Math.max(0, Math.min(1, pct));
  const end = Math.PI * (1 - p), ex = cx + r * Math.cos(end), ey = cy - r * Math.sin(end), [bref, bigShown] = useCountText<SVGTextElement>(big);
  return (
    <svg viewBox="0 0 260 148" className="halfg" role="img" aria-label={`${label}: ${big}`}>
      <defs>
        <linearGradient id="hgGrad" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#7a3f14" /><stop offset=".6" stopColor="#e8843c" /><stop offset="1" stopColor="#f6d3b3" /></linearGradient>
        <filter id="hgGlow" x="-20%" y="-30%" width="140%" height="160%"><feGaussianBlur stdDeviation="6" /></filter>
      </defs>
      {Array.from({ length: 41 }, (_, i) => { const a = Math.PI * (1 - i / 40), r1 = r + 13, r2 = r + (i % 5 ? 16 : 20); return <line key={i} x1={cx + r1 * Math.cos(a)} y1={cy - r1 * Math.sin(a)} x2={cx + r2 * Math.cos(a)} y2={cy - r2 * Math.sin(a)} className={i % 5 ? 'tk' : 'tk major'} />; })}
      <path d={arc} className="track" />
      {p > 0 && <>
        <path d={arc} className="arcp glow" filter="url(#hgGlow)" style={{ '--L': L.toFixed(1), '--o': (L * (1 - p)).toFixed(1) } as CSSProperties} />
        <path d={arc} className="arcp val" style={{ '--L': L.toFixed(1), '--o': (L * (1 - p)).toFixed(1) } as CSSProperties} />
        <circle cx={ex} cy={ey} r="4.5" className="knob" />
      </>}
      <text x={cx} y={cy - 18} className="big" ref={bref}>{bigShown}</text>
      <text x={cx} y={cy + 2} className="cap">{label}</text>
    </svg>
  );
}

/** Thin glowing horizontal lines on a hairline track, with dashed reference marks. The end dot carries the status. */
export function ThinLines({ rows, refs, unit, caption, refLabel, className = '' }: { rows: { key: string; label: string; value: number; color: string; detail?: string; sub?: string }[]; refs: number[]; unit: string; caption: string; refLabel?: (x: number, last: boolean) => string; className?: string }) {
  const { wrap, bind, el } = useTip(), mx = Math.max(...refs.map((x) => x * 1.25), ...rows.map((r) => r.value));
  const pos = (v: number) => `${(100 * v) / mx}%`;
  return (
    <div className={`chart thinl ${className}`} ref={wrap} role="img" aria-label={caption}>
      <div className="tl-row tl-head"><span /><div className="tl-track">{refs.map((x, i) => { const last = i === refs.length - 1, roomy = last || (100 * (refs[i + 1] - x)) / mx >= 18; return <i key={x} className="tl-ref" style={{ left: pos(x) }}>{roomy && <em>{refLabel ? refLabel(x, last) : last ? `${x} ${unit}` : x}</em>}</i>; })}</div><span /></div>
      {rows.map((r, i) => (
        <div className="tl-row" key={r.key} tabIndex={0} {...bind(<><b>{r.label}</b><span>{r.value} {unit}</span>{r.detail && <span className="mut">{r.detail}</span>}</>)}>
          <span className="tl-lab">{r.label}{r.sub && <small>{r.sub}</small>}</span>
          <div className="tl-track">
            {refs.map((x) => <i key={x} className="tl-ref" style={{ left: pos(x) }} />)}
            <i className="tl-line" style={{ width: pos(r.value), animationDelay: `${i * 80}ms` }} />
            <i className="tl-dot" style={{ left: pos(r.value), background: r.color, boxShadow: `0 0 10px ${r.color}` }} />
          </div>
          <span className="tl-val">{r.value} {unit}</span>
        </div>))}
      {el}
      <SrTable caption={caption} head={['Item', unit, 'Detail']} rows={rows.map((r) => [r.label, r.value, r.detail ?? ''])} />
    </div>
  );
}

export interface MatrixItem { title: string; color: string; status: string }
/** A dot-matrix timeline: one row per company, one column per week, one lit dot per item. A violet line marks today. */
export function DotMatrix({ rows, weeks, nowCol, legend, caption }: { rows: { key: string; label: string; accent: string; cells: MatrixItem[][] }[]; weeks: Date[]; nowCol: number; legend: { label: string; color: string }[]; caption: string }) {
  const { wrap, bind, el } = useTip(), fmt = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  const months = weeks.map((w, i) => (i === 0 || w.getMonth() !== weeks[i - 1].getMonth() ? w.toLocaleDateString('en-GB', { month: 'short' }) : ''));
  return (
    <div className="chart dmx" ref={wrap}>
      <div className="dmx-scroll">
        <div className="dmx-grid" style={{ '--cols': weeks.length } as CSSProperties} role="img" aria-label={caption}>
          {rows.map((r) => (
            <div className="dmx-row" key={r.key}>
              <span className="dmx-lab"><i style={{ background: r.accent }} />{r.label}</span>
              {r.cells.map((items, c) => (
                <span key={c} className={`dmx-cell ${items.length ? 'lit' : ''}`} tabIndex={items.length ? 0 : -1}
                  {...(items.length ? bind(<><b>{r.label} · week of {fmt(weeks[c])}</b>{items.map((x, j) => <span key={j} className="dmx-tipline"><i style={{ background: x.color }} />{x.title}<em>{x.status}</em></span>)}</>) : {})}>
                  {Array.from({ length: 6 }, (_, j) => <i key={j} style={items[j] ? { background: items[j].color, boxShadow: `0 0 6px ${items[j].color}` } : undefined} />)}
                  {items.length > 6 && <b>+{items.length - 6}</b>}
                </span>))}
            </div>))}
          <div className="dmx-row dmx-axis"><span />{months.map((m, i) => <span key={i}>{m}</span>)}</div>
          <i className="dmx-now" style={{ '--c': nowCol } as CSSProperties}><em>Today</em></i>
        </div>
      </div>
      <div className="dmx-legend">{legend.map((l) => <span key={l.label}><i style={{ background: l.color }} />{l.label}</span>)}</div>
      {el}
      <SrTable caption={caption} head={['Company', 'Week of', 'Items']} rows={rows.flatMap((r) => r.cells.map((it, c) => [r.label, fmt(weeks[c]), it.map((x) => `${x.title} (${x.status})`).join('; ')]).filter((x) => x[2]))} />
    </div>
  );
}

/** A radar: one filled shape (the main measure) and one dashed outline (the wider measure), on 25% rings. */
export function Radar({ axes, caption, series }: { axes: { key: string; label: string; a: number; b: number; detail: string }[]; caption: string; series: [string, string] }) {
  const { wrap, bind, el } = useTip(), R = 84, n = axes.length, ang = (i: number) => -Math.PI / 2 + (2 * Math.PI * i) / n;
  const pt = (i: number, v: number) => [R * v * Math.cos(ang(i)), R * v * Math.sin(ang(i))] as const;
  const poly = (k: 'a' | 'b') => axes.map((x, i) => pt(i, Math.max(0.02, x[k])).join(',')).join(' ');
  return (
    <div className="chart rdr" ref={wrap}>
      <svg viewBox="-150 -118 300 236" role="img" aria-label={caption}>
        <defs><filter id="rdGlow" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="5" /></filter></defs>
        {[0.25, 0.5, 0.75, 1].map((g) => <polygon key={g} points={axes.map((_, i) => pt(i, g).join(',')).join(' ')} className={g === 1 ? 'ring outer' : 'ring'} />)}
        {axes.map((_, i) => { const [x, y] = pt(i, 1); return <line key={i} x1="0" y1="0" x2={x} y2={y} className="spoke" />; })}
        <polygon points={poly('b')} className="outline" />
        <polygon points={poly('a')} className="fillg" filter="url(#rdGlow)" />
        <polygon points={poly('a')} className="fill" />
        {axes.map((x, i) => {
          const [px, py] = pt(i, Math.max(0.02, x.a)), [lx, ly] = pt(i, 1.24), anchor = Math.abs(lx) < 8 ? 'middle' : lx > 0 ? 'start' : 'end';
          return (
            <g key={x.key} tabIndex={0} {...bind(<><b>{x.label}</b><span>{Math.round(x.a * 100)}% {series[0].toLowerCase()}</span><span className="mut">{x.detail}</span></>)}>
              <circle cx={px} cy={py} r="10" fill="transparent" /><circle cx={px} cy={py} r="3.2" className="vtx" />
              <text x={lx} y={ly - 2} textAnchor={anchor} className="lab">{x.label}</text>
              <text x={lx} y={ly + 11} textAnchor={anchor} className="pct">{Math.round(x.a * 100)}%</text>
            </g>);
        })}
      </svg>
      <div className="dmx-legend"><span><i className="sw-fill" />{series[0]}</span><span><i className="sw-dash" />{series[1]}</span></div>
      {el}
      <SrTable caption={caption} head={['Group', series[0], series[1]]} rows={axes.map((x) => [x.label, `${Math.round(x.a * 100)}%`, `${Math.round(x.b * 100)}%`])} />
    </div>
  );
}

export interface ClockItem { date: string; title: string; kind: 'won' | 'lost' | 'open' }
export const CLOCK_COL: Record<ClockItem['kind'], string> = { won: '#3ecf8e', lost: '#e5484d', open: '#e8843c' };
const CLOCK_ORDER = { won: 0, lost: 1, open: 2 };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** The bidding year as a dotted dial: 48 spokes (each month in four parts), each spoke lit outward by the bids due
 *  in it, green for awarded and red for lost. The needle rests on today and swings to whatever is pointed at. */
export function YearClock({ year, items, todayIso, caption }: { year: number; items: ClockItem[]; todayIso: string; caption: string }) {
  const N = 48, RINGS = 9, r0 = 46, r1 = 124, { wrap, bind, el } = useTip();
  const slotOf = (iso: string) => { const m = +iso.slice(5, 7) - 1, d = +iso.slice(8, 10); return m * 4 + (d <= 7 ? 0 : d <= 15 ? 1 : d <= 23 ? 2 : 3); };
  const slots: ClockItem[][] = Array.from({ length: N }, () => []);
  items.forEach((it) => slots[slotOf(it.date)].push(it));
  slots.forEach((x) => x.sort((a, b) => CLOCK_ORDER[a.kind] - CLOCK_ORDER[b.kind]));
  const mx = Math.max(1, ...slots.map((x) => x.length)), per = Math.max(1, Math.floor(RINGS / mx));
  const deg = (i: number) => ((i + 0.5) / N) * 360, pt = (d: number, r: number) => [r * Math.sin((d * Math.PI) / 180), -r * Math.cos((d * Math.PI) / 180)] as const;
  const label = (i: number) => { const m = Math.floor(i / 4), last = new Date(year, m + 1, 0).getDate(), [a, b] = [[1, 7], [8, 15], [16, 23], [24, last]][i % 4]; return `${a}–${b} ${MONTHS[m]}`; };
  const nowSlot = todayIso.startsWith(String(year)) ? slotOf(todayIso) : null;
  const [hov, setHov] = useState<number | null>(null);
  const aim = hov ?? nowSlot ?? 0, turn = useRef(deg(aim));
  turn.current += ((((deg(aim) - turn.current) % 360) + 540) % 360) - 180;
  const count = (L: ClockItem[]) => { const w = L.filter((x) => x.kind === 'won').length, l = L.filter((x) => x.kind === 'lost').length, o = L.length - w - l; return [w && `${w} awarded`, l && `${l} lost`, o && `${o} open`].filter(Boolean).join(' · '); };
  const H = hov === null ? null : slots[hov];
  const wedge = (i: number) => { const a = deg(i) - 180 / N, b = deg(i) + 180 / N, [x1, y1] = pt(a, r0 - 12), [x2, y2] = pt(a, r1 + 12), [x3, y3] = pt(b, r1 + 12), [x4, y4] = pt(b, r0 - 12); return `M${x1} ${y1}L${x2} ${y2}A${r1 + 12} ${r1 + 12} 0 0 1 ${x3} ${y3}L${x4} ${y4}A${r0 - 12} ${r0 - 12} 0 0 0 ${x1} ${y1}Z`; };
  return (
    <div className="chart yclk" ref={wrap}>
      <svg viewBox="-160 -160 320 320" role="img" aria-label={caption} onMouseLeave={() => setHov(null)}>
        <defs>
          <radialGradient id="ycDisc"><stop offset=".3" stopColor="rgba(255,255,255,0.06)" /><stop offset="1" stopColor="rgba(255,255,255,0.0)" /></radialGradient>
          <filter id="ycGlow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="2.2" /></filter>
        </defs>
        <circle r={r1 + 22} fill="url(#ycDisc)" />
        <circle r={r1 + 14} className="rim" />
        {slots.map((L, i) => Array.from({ length: RINGS }, (_, j) => {
          const it = L[Math.floor(j / per)], lit = it && j < L.length * per, [x, y] = pt(deg(i), r0 + (j * (r1 - r0)) / (RINGS - 1));
          return lit ? <circle key={`${i}-${j}`} cx={x} cy={y} r="2.5" className={`d on ${hov === i ? 'hot' : ''}`} style={{ fill: CLOCK_COL[it.kind], animationDelay: `${(i % 12) * 30 + j * 40}ms` }} />
            : <circle key={`${i}-${j}`} cx={x} cy={y} r="1.15" className={`d ${hov === i ? 'hot' : ''}`} />;
        }))}
        {MONTHS.map((m, k) => { const [x, y] = pt(deg(k * 4 + 1.5), r1 + 26); return <text key={m} x={x} y={y + 3} className={`mlab ${nowSlot !== null && Math.floor(nowSlot / 4) === k ? 'now' : ''}`}>{m}</text>; })}
        <g className="ndl" style={{ transform: `rotate(${turn.current}deg)` }}>
          <line x1="0" y1={-(r0 - 8)} x2="0" y2={-(r1 + 6)} className="ndl-glow" filter="url(#ycGlow)" />
          <line x1="0" y1={-(r0 - 8)} x2="0" y2={-(r1 + 6)} className="ndl-line" />
          <path d={`M0 ${-(r1 + 16)} L-5 ${-(r1 + 6)} L5 ${-(r1 + 6)} Z`} className="ndl-head" />
        </g>
        <text y="-4" className="cnum">{H ? H.length : items.length}</text>
        <text y="14" className="ccap">{H ? label(hov!) : `bids due in ${year}`}</text>
        {H && H.length > 0 && <text y="28" className="csub">{count(H)}</text>}
        {slots.map((L, i) => <path key={i} d={wedge(i)} className="hit" tabIndex={L.length ? 0 : -1} aria-label={`${label(i)}: ${L.length} due`}
          onMouseEnter={(e) => { setHov(i); if (L.length) bind(<><b>{label(i)}</b>{L.map((x, j) => <span key={j} className="dmx-tipline"><i style={{ background: CLOCK_COL[x.kind] }} />{x.title}</span>)}</>).onMouseEnter(e); }}
          onFocus={(e) => { setHov(i); bind(<><b>{label(i)}</b>{L.map((x, j) => <span key={j} className="dmx-tipline"><i style={{ background: CLOCK_COL[x.kind] }} />{x.title}</span>)}</>).onFocus(e); }}
          onMouseLeave={() => bind(null).onMouseLeave()} onBlur={() => { setHov(null); bind(null).onBlur(); }} onClick={() => setHov(i)} />)}
      </svg>
      {el}
      <SrTable caption={caption} head={['Part of the year', 'Bids due', 'Of which']} rows={slots.map((L, i) => [label(i), L.length, count(L)]).filter((r) => r[1])} />
    </div>
  );
}

export interface CalItem { date: string; title: string; color: string; status: string }
/** One month as a calendar: each day tinted by how many bids fall due, with a dot per bid. */
export function MonthCal({ month, items, todayIso, onMove, caption }: { month: Date; items: CalItem[]; todayIso: string; onMove: (by: number) => void; caption: string }) {
  const { wrap, bind, el } = useTip(), y = month.getFullYear(), m = month.getMonth(), days = new Date(y, m + 1, 0).getDate(), lead = (new Date(y, m, 1).getDay() + 6) % 7;
  const key = (d: number) => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const by: Record<string, CalItem[]> = {};
  items.forEach((it) => { if (it.date.startsWith(key(1).slice(0, 7))) (by[it.date.slice(0, 10)] ??= []).push(it); });
  const mx = Math.max(1, ...Object.values(by).map((L) => L.length)), total = Object.values(by).reduce((a, L) => a + L.length, 0);
  const title = month.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
  return (
    <div className="chart mcal" ref={wrap}>
      <div className="mcal-hd">
        <b aria-live="polite">{title}</b><span>{total ? `${total} due` : 'Nothing due'}</span>
        <button type="button" className="mcal-nav" aria-label="Previous month" onClick={() => onMove(-1)}>‹</button>
        <button type="button" className="mcal-nav" aria-label="Next month" onClick={() => onMove(1)}>›</button>
      </div>
      <div className="mcal-grid" role="grid" aria-label={`${caption}, ${title}`}>
        {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => <span key={i} className="mcal-dow" role="columnheader">{d}</span>)}
        {Array.from({ length: lead }, (_, i) => <span key={`x${i}`} />)}
        {Array.from({ length: days }, (_, i) => {
          const k = key(i + 1), L = by[k] ?? [];
          return (
            <span key={k} role="gridcell" tabIndex={L.length ? 0 : -1} className={`mcal-d ${L.length ? 'has' : ''} ${k === todayIso ? 'today' : ''}`}
              style={L.length ? ({ '--t': (0.14 + 0.5 * (L.length / mx)).toFixed(2) } as CSSProperties) : undefined}
              aria-label={`${i + 1} ${title}: ${L.length} due`}
              {...(L.length ? bind(<><b>{new Date(y, m, i + 1).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}</b>{L.map((x, j) => <span key={j} className="dmx-tipline"><i style={{ background: x.color }} />{x.title}<em>{x.status}</em></span>)}</>) : {})}>
              <em>{i + 1}</em>
              {L.length > 0 && <span className="mcal-dots">{L.slice(0, 4).map((x, j) => <i key={j} style={{ background: x.color, boxShadow: `0 0 5px ${x.color}` }} />)}{L.length > 4 && <b>+{L.length - 4}</b>}</span>}
            </span>);
        })}
      </div>
      {el}
      <SrTable caption={`${caption}, ${title}`} head={['Day', 'Bids due']} rows={Object.entries(by).sort().map(([d, L]) => [d, L.map((x) => `${x.title} (${x.status})`).join('; ')])} />
    </div>
  );
}
