import { geoDistance, geoGraticule10, geoOrthographic, geoPath, type GeoPermissibleObjects } from 'd3-geo';
import { useEffect, useRef } from 'react';
import { feature } from 'topojson-client';
import landTopo from '../data/land-110m.json';

// The star field and globe behind the sign-in screen, and the fly-in to Uganda on entry. Ported from the prototype.
const UGANDA: [number, number] = [32.3, 1.3];

export function Globe({ entered, onArrived }: { entered: boolean; onArrived: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const state = useRef({ rot: [-10, -8] as [number, number], scale: 1, arrived: false, flying: false });
  const arrivedCb = useRef(onArrived); arrivedCb.current = onArrived;

  useEffect(() => {
    const cv = ref.current!, cx = cv.getContext('2d')!, st = state.current;
    const land = feature(landTopo as never, (landTopo as never as { objects: { land: never } }).objects.land) as GeoPermissibleObjects;
    const proj = geoOrthographic().clipAngle(90), path = geoPath(proj, cx);
    let W = 0, H = 0, stars: number[][] = [], raf = 0, last = 0;

    const draw = () => {
      cx.fillStyle = '#060709'; cx.fillRect(0, 0, W, H);
      const tw = Date.now() / 900;
      for (const s of stars) { cx.globalAlpha = 0.2 + s[3] * 0.55 + 0.15 * Math.sin(tw + s[3] * 20); cx.fillStyle = '#fff'; cx.fillRect(s[0], s[1], s[2], s[2]); }
      cx.globalAlpha = 1;
      const R = Math.min(W, H) * 0.33 * st.scale, X = W * 0.5, Y = H * 0.53, sx = X - R * 1.2, sy = Y - R;
      const sun = cx.createRadialGradient(sx, sy, 0, sx, sy, R * 0.95); sun.addColorStop(0, 'rgba(255,252,245,.95)'); sun.addColorStop(0.05, 'rgba(255,245,230,.35)'); sun.addColorStop(1, 'rgba(255,245,230,0)'); cx.fillStyle = sun; cx.fillRect(0, 0, W, H);
      const air = cx.createRadialGradient(X, Y, R * 0.97, X, Y, R * 1.13); air.addColorStop(0, 'rgba(175,205,255,.5)'); air.addColorStop(0.35, 'rgba(120,150,220,.13)'); air.addColorStop(1, 'rgba(120,150,220,0)'); cx.fillStyle = air; cx.beginPath(); cx.arc(X, Y, R * 1.13, 0, 7); cx.fill();
      const sea = cx.createRadialGradient(X - R * 0.45, Y - R * 0.4, R * 0.1, X, Y, R); sea.addColorStop(0, '#1c2230'); sea.addColorStop(1, '#06070b'); cx.fillStyle = sea; cx.beginPath(); cx.arc(X, Y, R, 0, 7); cx.fill();
      proj.scale(R).translate([X, Y]).rotate(st.rot);
      cx.beginPath(); path(land);
      const lg = cx.createRadialGradient(X - R * 0.5, Y - R * 0.45, R * 0.1, X, Y, R * 1.05); lg.addColorStop(0, '#9a958b'); lg.addColorStop(0.55, '#3b3a37'); lg.addColorStop(1, '#121212'); cx.fillStyle = lg; cx.fill();
      cx.strokeStyle = 'rgba(62,207,142,.08)'; cx.lineWidth = 0.6; cx.beginPath(); path(geoGraticule10()); cx.stroke();
      if (geoDistance(UGANDA, [-st.rot[0], -st.rot[1]]) < 1.45) {
        const u = proj(UGANDA)!, k = (Date.now() / 1400) % 1;
        cx.strokeStyle = `rgba(62,207,142,${1 - k})`; cx.lineWidth = 2; cx.beginPath(); cx.arc(u[0], u[1], 5 + k * 22, 0, 7); cx.stroke(); cx.fillStyle = '#3ecf8e'; cx.beginPath(); cx.arc(u[0], u[1], 3.5, 0, 7); cx.fill();
      }
      cx.strokeStyle = 'rgba(225,235,255,.6)'; cx.lineWidth = 1.3; cx.beginPath(); cx.arc(X, Y, R, Math.PI * 0.92, Math.PI * 1.78); cx.stroke();
      const sh = cx.createLinearGradient(X - R, Y - R, X + R, Y + R); sh.addColorStop(0, 'rgba(0,0,0,0)'); sh.addColorStop(0.55, 'rgba(0,0,0,.25)'); sh.addColorStop(1, 'rgba(0,0,0,.8)'); cx.fillStyle = sh; cx.beginPath(); cx.arc(X, Y, R, 0, 7); cx.fill();
    };
    const size = () => {
      const r = Math.min(2, devicePixelRatio || 1); W = innerWidth; H = innerHeight; cv.width = W * r; cv.height = H * r; cx.setTransform(r, 0, 0, r, 0, 0);
      stars = Array.from({ length: 280 }, () => [Math.random() * W, Math.random() * H, Math.random() * 1.2 + 0.2, Math.random()]); draw();
    };
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const loop = (t: number) => {
      if (!st.flying && !still) {
        if (!st.arrived) { st.rot[0] += 0.08; draw(); }
        else if (t - last > 110 && !document.hidden) { st.rot[0] += 0.04; last = t; draw(); }
      }
      raf = requestAnimationFrame(loop);
    };
    (cv as unknown as { redraw: () => void }).redraw = draw;
    size(); raf = requestAnimationFrame(loop); addEventListener('resize', size);
    return () => { cancelAnimationFrame(raf); removeEventListener('resize', size); };
  }, []);

  useEffect(() => {
    const st = state.current, cv = ref.current as unknown as { redraw: () => void };
    if (!entered) { st.arrived = false; st.scale = 1; return; }
    if (st.arrived) return;
    const finish = () => { st.flying = false; st.arrived = true; st.scale = 1.25; st.rot = [-UGANDA[0], -UGANDA[1]]; cv.redraw(); arrivedCb.current(); };
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return finish();
    st.flying = true;
    const r0 = [...st.rot], t0 = performance.now(), DUR = 2200, ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
    let raf = 0;
    const frame = (n: number) => {
      const t = Math.min(1, (n - t0) / DUR), k = ease(t), dl = (((-UGANDA[0] - r0[0]) % 360) + 540) % 360 - 180;
      st.rot = [r0[0] + dl * k, r0[1] + (-UGANDA[1] - r0[1]) * k]; st.scale = 1 + Math.pow(Math.max(0, (t - 0.45) / 0.55), 2.2) * 5.5; cv.redraw();
      if (t < 1) raf = requestAnimationFrame(frame); else finish();
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [entered]);

  return <canvas id="space" ref={ref} className={entered ? 'dim' : ''} aria-hidden="true" />;
}
