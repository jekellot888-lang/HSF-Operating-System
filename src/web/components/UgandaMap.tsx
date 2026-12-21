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
  // A background town keeps its dot but drops its name when a pin or HQ sits close enough for the labels to collide.
  const near = [HQ, ...pins.map((p) => MAP.T[p.town]).filter(Boolean)];
  const crowded = (t: [number, number]) => near.some((n) => Math.hypot(n[0] - t[0], n[1] - t[1]) < 45);
  // A faint dot field everywhere and a brighter dot matrix inside Uganda: the country reads as a shape of light.
  const grid = <><rect x="-600" y="-400" width="2200" height="1500" fill="url(#dots)" opacity=".06" /><g clipPath="url(#ugc)"><rect x="-600" y="-400" width="2200" height="1500" fill="url(#dots)" opacity=".26" /></g></>;

  return (
    <div className={`mapwrap ${tilt ? 'td' : ''}`} ref={wrap}>
      <div className="mapin">
        <svg className="map" ref={svg} viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`} preserveAspectRatio="xMidYMid meet" role="img" aria-label="Map of Uganda showing where the group has open bids"
          onPointerDown={(e) => { if ((e.target as Element).closest('.pin')) return; drag.current = [e.clientX, e.clientY, vb.x, vb.y]; e.currentTarget.setPointerCapture(e.pointerId); }}
          onPointerMove={(e) => { const d = drag.current; if (!d) return; const k = vb.w / e.currentTarget.clientWidth; setVb({ ...vb, x: d[2] - (e.clientX - d[0]) * k, y: d[3] - (e.clientY - d[1]) * k }); }}
          onPointerUp={() => (drag.current = null)}>
          <defs>
            <filter id="gw" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="7" /></filter>
            <pattern id="dots" width="9" height="9" patternUnits="userSpaceOnUse"><circle cx="4.5" cy="4.5" r=".95" fill="#fff" /></pattern>
            <radialGradient id="hqg"><stop offset="0" stopColor="#e8843c" stopOpacity=".42" /><stop offset="1" stopColor="#e8843c" stopOpacity="0" /></radialGradient>
            <clipPath id="ugc"><path d={MAP.ug} /></clipPath>
          </defs>
          <rect x="-600" y="-400" width="2200" height="1500" fill="#07080a" />
          {relief ? <image href={relief} x="-420" y="-220" width="1840" height="1080" preserveAspectRatio="none" /> : <>{MAP.nb.map((d, i) => <path key={i} d={d} fill="#141518" />)}<path d={MAP.ug} fill="#24252a" />{MAP.lk.map((d, i) => <path key={i} d={d} fill="#06080c" />)}</>}
          {grid}
          {MAP.nb.map((d, i) => <path key={i} d={d} fill="none" stroke="rgba(255,255,255,.14)" strokeWidth=".8" />)}
          <path d={MAP.ug} fill="none" stroke="#e8843c" strokeOpacity=".28" strokeWidth="7" filter="url(#gw)" />
          <path d={MAP.ug} fill="none" stroke="rgba(255,255,255,.75)" strokeWidth="1.1" />
          {MAP.lk.filter((d) => d.length > 400).map((d, i) => <path key={i} d={d} fill="none" stroke="rgba(255,255,255,.2)" strokeWidth=".7" />)}
          <text className="mlake" x="590" y="548">LAKE VICTORIA</text>
          {Object.entries(MAP.T).filter(([town]) => town !== 'Kampala' && !pins.some((p) => p.town === town)).map(([town, t]) => (
            <g key={town} className="mtown" transform={`translate(${t[0]},${t[1]})`}><circle r="2.2" />{!crowded(t) && <text x="6" y="3.5">{town.toUpperCase()}</text>}</g>))}
          <g transform={`translate(${HQ[0]},${HQ[1]})`} aria-hidden="true"><circle r="95" fill="url(#hqg)" /><circle className="hqpulse" r="70" /><circle className="hqpulse two" r="70" /></g>
          {pins.filter((p) => p.town !== 'Kampala' && MAP.T[p.town]).map((p) => { const t = MAP.T[p.town], mx = (HQ[0] + t[0]) / 2, my = (HQ[1] + t[1]) / 2 - Math.hypot(t[0] - HQ[0], t[1] - HQ[1]) * 0.28;
            return <path key={p.town} className={`route ${p.selected ? 'sel' : ''}`} d={`M${HQ[0]},${HQ[1]} Q${mx},${my} ${t[0]},${t[1]}`} stroke={p.selected ? '#fff' : HC[p.level]} strokeOpacity={p.selected ? 0.9 : 0.55} fill="none" strokeWidth={p.selected ? 1.6 : 1.1} strokeLinecap="round" />; })}
          <g className="mhq" transform={`translate(${HQ[0]},${HQ[1]})`}><rect x="-6.5" y="-6.5" width="13" height="13" rx="2" transform="rotate(45)" /><text x="-14" y="-13" textAnchor="end">HQ · KAMPALA</text></g>
          {pins.filter((p) => MAP.T[p.town]).sort((a, b) => MAP.T[a.town][1] - MAP.T[b.town][1]).map((p, i) => { const t = MAP.T[p.town], col = HC[p.level];
            return (
              <g key={p.town} className="pin" transform={`translate(${t[0]},${t[1]})`} tabIndex={0} role="button" aria-label={`${p.town}: ${p.count} open bid${p.count === 1 ? '' : 's'}`}
                onClick={() => onPin(p.town)} onKeyDown={(e) => e.key === 'Enter' && onPin(p.town)}
                onMouseEnter={(e) => { const r = wrap.current!.getBoundingClientRect(), pr = e.currentTarget.getBoundingClientRect(); setTip({ pin: p, x: pr.left + pr.width / 2 - r.left, y: pr.top - r.top }); }} onMouseLeave={() => setTip(null)}>
                <g className="pb" style={{ animationDelay: `${200 + i * 70}ms` }}>
                  {(p.level !== 'ok' || p.selected) && <circle className="halo" r="13" fill="none" stroke={col} strokeWidth="2" />}
                  <circle r={p.selected ? 16 : 13} fill={col} fillOpacity=".18" /><circle r={p.selected ? 10 : 8.5} fill="#0d0e10" stroke={col} strokeWidth={p.selected ? 5 : 4.2} />
                  {p.accents.length > 1 && p.accents.map((a, j) => <circle key={a} cx={-4 + j * 5} cy="0" r="2" fill={a} />)}
                  <text className="pcount" x={p.selected ? 20 : 17} y="6">{p.count}</text>
                  <text className="ptown" x={p.selected ? 20 : 17} y="20">{p.town.toUpperCase()}</text>
                </g>
              </g>); })}
        </svg>
      </div>
      <div className="ov gl coord"><span style={{ color: 'var(--accent)' }}>⌖</span>{coord}</div>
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
