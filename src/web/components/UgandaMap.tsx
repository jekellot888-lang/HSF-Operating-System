import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import mapData from '../data/uganda-map.json';
import { HC, type Level } from '../lib/derive';

// The geographic command view: Uganda with one pin per town where the group has open bids. Ported from the prototype,
// drawn from live records. Pan by dragging, zoom with the wheel or the buttons, tilt with 3D.

const MAP = mapData as unknown as { ug: string; nb: string[]; lk: string[]; T: Record<string, [number, number]> };
export const TOWN = MAP.T;
const HQ = MAP.T.Kampala;
interface VB { x: number; y: number; w: number; h: number }

// Satellite-style relief, rendered once from an SVG turbulence filter into a PNG.
let reliefUrl: string | null = null; const reliefWaiters = new Set<(u: string) => void>();
function buildRelief() {
  if (reliefUrl !== null || typeof document === 'undefined') return;
  reliefUrl = '';
  try {
    const bx = [-420, -220, 1840, 1080], k = 1.15;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${bx[2] * k}" height="${bx[3] * k}" viewBox="${bx.join(' ')}"><defs>
<filter id="r" x="${bx[0]}" y="${bx[1]}" width="${bx[2]}" height="${bx[3]}" filterUnits="userSpaceOnUse"><feTurbulence type="fractalNoise" baseFrequency="0.013" numOctaves="6" seed="11" result="n"/>
<feDiffuseLighting in="n" surfaceScale="6" lighting-color="#ddd6ca"><feDistantLight azimuth="225" elevation="36"/></feDiffuseLighting>
<feColorMatrix type="saturate" values=".25"/><feComponentTransfer><feFuncR type="linear" slope=".5" intercept="-.1"/><feFuncG type="linear" slope=".5" intercept="-.1"/><feFuncB type="linear" slope=".5" intercept="-.09"/></feComponentTransfer></filter>
<clipPath id="c"><path d="${MAP.ug}"/>${MAP.nb.map((d) => `<path d="${d}"/>`).join('')}</clipPath></defs>
<g clip-path="url(#c)"><rect x="${bx[0]}" y="${bx[1]}" width="${bx[2]}" height="${bx[3]}" filter="url(#r)"/></g>
${MAP.nb.map((d) => `<path d="${d}" fill="rgba(4,5,7,.42)"/>`).join('')}<path d="${MAP.ug}" fill="rgba(255,244,230,.07)"/>${MAP.lk.map((d) => `<path d="${d}" fill="#06080c"/>`).join('')}</svg>`;
    const img = new Image();
    img.onload = () => { try { const cv = document.createElement('canvas'); cv.width = bx[2] * k; cv.height = bx[3] * k; cv.getContext('2d')!.drawImage(img, 0, 0); reliefUrl = cv.toDataURL('image/png'); reliefWaiters.forEach((f) => f(reliefUrl!)); } catch { /* flat map is the fallback */ } };
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  } catch { /* flat map is the fallback */ }
}
export function useRelief() {
  const [url, setUrl] = useState(reliefUrl || '');
  useEffect(() => { buildRelief(); if (reliefUrl) setUrl(reliefUrl); reliefWaiters.add(setUrl); return () => { reliefWaiters.delete(setUrl); }; }, []);
  return url;
}

export interface Pin { town: string; count: number; level: Level; accents: string[]; selected: boolean; titles: { title: string; mark: string; level: Level }[] }

export function UgandaMap({ pins, focus, coord, onPin, onFit, children }: { pins: Pin[]; focus: string | null; coord: string; onPin: (town: string) => void; onFit: () => void; children?: ReactNode }) {
  const wrap = useRef<HTMLDivElement>(null), svg = useRef<SVGSVGElement>(null);
  const [vb, setVb] = useState<VB>({ x: 0, y: 0, w: 1000, h: 640 }), vb0 = useRef<VB>({ x: 0, y: 0, w: 1000, h: 640 }), cur = useRef(vb); cur.current = vb;
  const [tilt, setTilt] = useState(false), [tip, setTip] = useState<{ pin: Pin; x: number; y: number } | null>(null);
  const relief = useRelief(), anim = useRef(0);

  const tween = useCallback((to: VB, ms = 800) => {
    cancelAnimationFrame(anim.current);
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return setVb(to);
    const from = { ...cur.current }, t0 = performance.now();
    const f = (n: number) => { const k = Math.min(1, (n - t0) / ms), e = 1 - Math.pow(1 - k, 3); setVb({ x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e, w: from.w + (to.w - from.w) * e, h: from.h + (to.h - from.h) * e }); if (k < 1) anim.current = requestAnimationFrame(f); };
    anim.current = requestAnimationFrame(f);
  }, []);

  useEffect(() => {
    const el = wrap.current!;
    const fit = () => { const r = el.clientWidth / Math.max(1, el.clientHeight); let w = 1000, h = 620; if (r > w / h) w = h * r; else h = w / r; vb0.current = { x: 500 - w / 2, y: 320 - h / 2, w, h }; setVb(vb0.current); };
    fit(); const ro = new ResizeObserver(fit); ro.observe(el); return () => ro.disconnect();
  }, []);
  useEffect(() => {
    const p = focus ? MAP.T[focus] : null, b = vb0.current;
    if (p) tween({ x: p[0] - b.w / 3.6, y: p[1] - b.h / 3.6, w: b.w / 1.8, h: b.h / 1.8 }, 1000); else tween(b);
  }, [focus, tween]);

  const zoom = (f: number, at?: [number, number]) => {
    const v = cur.current, b = vb0.current, w = Math.min(b.w, Math.max(b.w / 4, v.w / f)), h = (w * v.h) / v.w, kx = at ? (at[0] - v.x) / v.w : 0.5, ky = at ? (at[1] - v.y) / v.h : 0.5, cx = at ? at[0] : v.x + v.w / 2, cy = at ? at[1] : v.y + v.h / 2;
    tween({ x: cx - w * kx, y: cy - h * ky, w, h }, 350);
  };
  const drag = useRef<[number, number, number, number] | null>(null);
  useEffect(() => {
    const el = svg.current!;
    const wheel = (e: WheelEvent) => { e.preventDefault(); const r = el.getBoundingClientRect(), v = cur.current, k = Math.max(v.w / r.width, v.h / r.height), ox = (r.width - v.w / k) / 2, oy = (r.height - v.h / k) / 2; zoom(e.deltaY < 0 ? 1.3 : 1 / 1.3, [v.x + (e.clientX - r.left - ox) * k, v.y + (e.clientY - r.top - oy) * k]); };
    el.addEventListener('wheel', wheel, { passive: false }); return () => el.removeEventListener('wheel', wheel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const scaleKm = svg.current ? Math.round((60 * (vb.w / Math.max(1, svg.current.clientWidth)) * 1.22) / 10) * 10 : 0;
  const grid = <g stroke="rgba(255,255,255,.035)" strokeWidth=".8">{Array.from({ length: 40 }, (_, j) => <line key={'v' + j} x1={j * 50 - 500} y1={-300} x2={j * 50 - 500} y2={950} />)}{Array.from({ length: 26 }, (_, j) => <line key={'h' + j} x1={-500} y1={j * 50 - 300} x2={1500} y2={j * 50 - 300} />)}</g>;

  return (
    <div className={`mapwrap ${tilt ? 'td' : ''}`} ref={wrap}>
      <div className="mapin">
        <svg className="map" ref={svg} viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`} preserveAspectRatio="xMidYMid meet" role="img" aria-label="Map of Uganda showing where the group has open bids"
          onPointerDown={(e) => { if ((e.target as Element).closest('.pin')) return; drag.current = [e.clientX, e.clientY, vb.x, vb.y]; e.currentTarget.setPointerCapture(e.pointerId); }}
          onPointerMove={(e) => { const d = drag.current; if (!d) return; const k = vb.w / e.currentTarget.clientWidth; setVb({ ...vb, x: d[2] - (e.clientX - d[0]) * k, y: d[3] - (e.clientY - d[1]) * k }); }}
          onPointerUp={() => (drag.current = null)}>
          <defs>
            <filter id="gw" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="7" /></filter>
            <radialGradient id="rad"><stop offset="0" stopColor="#3ecf8e" stopOpacity="0" /><stop offset="1" stopColor="#3ecf8e" stopOpacity=".5" /></radialGradient>
            <linearGradient id="sw" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#3ecf8e" stopOpacity="0" /><stop offset="1" stopColor="#3ecf8e" stopOpacity=".22" /></linearGradient>
          </defs>
          <rect x="-600" y="-400" width="2200" height="1500" fill="#07080a" />
          {relief ? <image href={relief} x="-420" y="-220" width="1840" height="1080" preserveAspectRatio="none" /> : <>{MAP.nb.map((d, i) => <path key={i} d={d} fill="#141518" />)}<path d={MAP.ug} fill="#24252a" />{MAP.lk.map((d, i) => <path key={i} d={d} fill="#06080c" />)}</>}
          {grid}
          {MAP.nb.map((d, i) => <path key={i} d={d} fill="none" stroke="rgba(255,255,255,.14)" strokeWidth=".8" />)}
          <path d={MAP.ug} fill="none" stroke="#3ecf8e" strokeOpacity=".35" strokeWidth="6" filter="url(#gw)" />
          <path d={MAP.ug} fill="none" stroke="rgba(255,255,255,.75)" strokeWidth="1.1" />
          {MAP.lk.filter((d) => d.length > 400).map((d, i) => <path key={i} d={d} fill="none" stroke="rgba(110,150,200,.3)" strokeWidth=".6" />)}
          <text x="600" y="545" fill="rgba(140,170,215,.4)" fontSize="13" letterSpacing="2" fontStyle="italic">LAKE VICTORIA</text>
          <g transform={`translate(${HQ[0]},${HQ[1]})`}><circle className="radar" r="230" fill="url(#rad)" /><path className="sweep" d="M0,0 L230,0 A230,230 0 0,0 199,-115 Z" fill="url(#sw)" /></g>
          {pins.filter((p) => p.town !== 'Kampala' && MAP.T[p.town]).map((p) => { const t = MAP.T[p.town], mx = (HQ[0] + t[0]) / 2, my = (HQ[1] + t[1]) / 2 - Math.hypot(t[0] - HQ[0], t[1] - HQ[1]) * 0.28;
            return <path key={p.town} className="route" d={`M${HQ[0]},${HQ[1]} Q${mx},${my} ${t[0]},${t[1]}`} stroke={p.selected ? '#fff' : HC[p.level]} strokeOpacity={p.selected ? 0.85 : 0.4} fill="none" strokeWidth={p.selected ? 1.6 : 1} />; })}
          <g transform={`translate(${HQ[0]},${HQ[1]})`}><rect x="-6" y="-6" width="12" height="12" transform="rotate(45)" fill="#fff" /><text x="-12" y="-12" textAnchor="end" fill="#fff" fontSize="11" fontWeight="600">HQ · Kampala</text></g>
          {pins.filter((p) => MAP.T[p.town]).sort((a, b) => MAP.T[a.town][1] - MAP.T[b.town][1]).map((p, i) => { const t = MAP.T[p.town], col = HC[p.level];
            return (
              <g key={p.town} className="pin" transform={`translate(${t[0]},${t[1]})`} tabIndex={0} role="button" aria-label={`${p.town}: ${p.count} open bid${p.count === 1 ? '' : 's'}`}
                onClick={() => onPin(p.town)} onKeyDown={(e) => e.key === 'Enter' && onPin(p.town)}
                onMouseEnter={(e) => { const r = wrap.current!.getBoundingClientRect(), pr = e.currentTarget.getBoundingClientRect(); setTip({ pin: p, x: pr.left + pr.width / 2 - r.left, y: pr.top - r.top }); }} onMouseLeave={() => setTip(null)}>
                <g className="pb" style={{ animationDelay: `${200 + i * 70}ms` }}>
                  {(p.level !== 'ok' || p.selected) && <circle className="halo" r="13" fill="none" stroke={col} strokeWidth="2" />}
                  <circle r={p.selected ? 16 : 13} fill={col} fillOpacity=".18" /><circle r={p.selected ? 10 : 8.5} fill="#0d0e10" stroke={col} strokeWidth={p.selected ? 5 : 4.2} />
                  {p.accents.length > 1 && p.accents.map((a, j) => <circle key={a} cx={-4 + j * 5} cy="0" r="2" fill={a} />)}
                  <text x={p.selected ? 20 : 17} y="6" fill="#fff" fontSize="17" fontWeight="600" style={{ paintOrder: 'stroke' }} stroke="#000" strokeWidth="3" strokeOpacity=".5">{p.count}</text>
                  <text x={p.selected ? 20 : 17} y="21" fill="#c9cacc" fontSize="11.5" style={{ paintOrder: 'stroke' }} stroke="#000" strokeWidth="3" strokeOpacity=".6">{p.town}</text>
                </g>
              </g>); })}
        </svg>
      </div>
      <div className="ov gl coord"><span style={{ color: 'var(--ok)' }}>⌖</span>{coord}</div>
      {children}
      <div className="ov gl ctrls">
        <button title="Fit the whole country" aria-label="Fit" onClick={() => { onFit(); tween(vb0.current); }}>⤢</button>
        <button className={tilt ? 'on' : ''} title="3D tilt" aria-pressed={tilt} onClick={() => setTilt(true)}>3D</button>
        <button className={tilt ? '' : 'on'} title="Flat" aria-pressed={!tilt} onClick={() => setTilt(false)}>2D</button>
      </div>
      <div className="ov gl scale"><span>{scaleKm} km</span><i /></div>
      <div className="ov gl zm"><button aria-label="Zoom in" onClick={() => zoom(1.5)}>＋</button><button aria-label="Zoom out" onClick={() => zoom(1 / 1.5)}>－</button></div>
      {tip && <div className="tip gl" style={{ display: 'block', left: tip.x, top: tip.y }}>
        <b className="iv">{tip.pin.town}</b><span className="mut"> · {tip.pin.count} item{tip.pin.count > 1 ? 's' : ''}</span>
        {tip.pin.titles.slice(0, 6).map((x, i) => <div key={i} style={{ display: 'flex', gap: 7, alignItems: 'center', marginTop: 5 }}><span className="bar3" style={{ '--c': HC[x.level] } as never} /><span>{x.title}</span><span className="mut" style={{ marginLeft: 'auto', paddingLeft: 8 }}>{x.mark}</span></div>)}
      </div>}
    </div>
  );
}
