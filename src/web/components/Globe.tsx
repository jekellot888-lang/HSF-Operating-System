import { geoArea, geoDistance, geoGraticule10, geoOrthographic, geoPath, type GeoPermissibleObjects } from 'd3-geo';
import type React from 'react';
import { useEffect, useRef } from 'react';
import { feature, mesh } from 'topojson-client';
import countriesTopo from 'world-atlas/countries-110m.json';
import landTopo from '../data/land-110m.json';
import mapData from '../data/uganda-map.json';
import { HC, type Level } from '../lib/derive';

// The opening view of the overview: the Earth at night with Uganda lit, which flies down into the Uganda map and back out.
// The Uganda map's drawing units are equirectangular around the country. Fitted against ten towns, the conversion below
// is accurate to 0.012°, so the globe's last frame lines up with the flat map and the two can cross-fade.
const toLon = (x: number) => 26.81514 + 0.010924 * x, toLat = (y: number) => 4.86386 - 0.010909 * y;
const MAP = mapData as unknown as { ug: string; T: Record<string, [number, number]> };
export const townLonLat = (town: string): [number, number] | null => { const t = MAP.T[town]; return t ? [toLon(t[0]), toLat(t[1])] : null; };
/** Where the flat map is centred (drawing units 500, 320). */
const MAP_CENTRE: [number, number] = [toLon(500), toLat(320)];
const KAMPALA = townLonLat('Kampala')!;

const uganda = (() => {
  const ring = MAP.ug.replace(/[MZ]/g, '').split('L').map((p) => { const [x, y] = p.split(',').map(Number); return [toLon(x), toLat(y)]; });
  if (ring[0][0] !== ring[ring.length - 1][0] || ring[0][1] !== ring[ring.length - 1][1]) ring.push([...ring[0]]);
  const poly = { type: 'Polygon' as const, coordinates: [ring] };
  // d3 treats a ring wound the wrong way as "everything except Uganda": flip it if so.
  if (geoArea(poly) > 2 * Math.PI) ring.reverse();
  return poly as GeoPermissibleObjects;
})();
const land = feature(landTopo as never, (landTopo as never as { objects: { land: never } }).objects.land) as GeoPermissibleObjects;
// Borders between countries only (coastlines come from the land outline). Natural Earth 1:110m via world-atlas, ISC licence.
const borders = mesh(countriesTopo as never, (countriesTopo as never as { objects: { countries: never } }).objects.countries, (a: unknown, b: unknown) => a !== b) as GeoPermissibleObjects;

export interface GlobePin { lonLat: [number, number]; level: Level }
type Pose = { lon: number; lat: number; R: number; cx: number; cy: number };

/** Space: the planet's cap fills the lower stage, Uganda tilted up towards the viewer. Map: Uganda at the size the flat map draws it. */
function poses(W: number, H: number) {
  const R0 = Math.max(W * 0.34, H * 0.72), space: Pose = { lon: KAMPALA[0] + 8, lat: KAMPALA[1] - 46, R: R0, cx: W / 2, cy: H + R0 * 0.36 };
  const k = Math.min(W / 1000, H / 620), unitsPerDeg = 1 / 0.010924;
  const map: Pose = { lon: MAP_CENTRE[0], lat: MAP_CENTRE[1], R: (unitsPerDeg * k * 180) / Math.PI, cx: W / 2, cy: H / 2 };
  return { space, map };
}
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const mix = (a: Pose, b: Pose, t: number): Pose => {
  // Zoom is exponential so the descent feels even; the turn finishes early so the last stretch is a straight drop.
  const kt = ease(Math.min(1, t * 1.35)), kz = ease(t), dl = ((((b.lon - a.lon) % 360) + 540) % 360) - 180;
  return { lon: a.lon + dl * kt, lat: a.lat + (b.lat - a.lat) * kt, R: a.R * Math.pow(b.R / a.R, kz), cx: a.cx + (b.cx - a.cx) * kz, cy: a.cy + (b.cy - a.cy) * kz };
};

/**
 * at: where the camera should be. Changing it flies there and calls onArrived. startAt: where the first frame is drawn
 * (the map, when the user steps back out to the globe).
 */
export function Globe({ at, startAt = 'space', pins, label, onArrived }: { at: 'space' | 'map'; startAt?: 'space' | 'map'; pins: GlobePin[]; label: string; onArrived: (at: 'space' | 'map') => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const live = useRef({ pins, label, onArrived }); live.current = { pins, label, onArrived };
  const st = useRef({ pose: null as Pose | null, spin: 0, flying: false, dragging: null as null | [number, number, number, number], W: 0, H: 0, draw: () => {}, where: startAt });

  useEffect(() => {
    const cv = ref.current!, cx = cv.getContext('2d')!, s = st.current;
    const proj = geoOrthographic().clipAngle(90).precision(0.4), path = geoPath(proj, cx), grat = geoGraticule10();
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

    s.draw = () => {
      const { W, H } = s, p = s.pose!; if (!W) return;
      cx.clearRect(0, 0, W, H);
      const lon = p.lon + (s.where === 'space' && !s.flying ? s.spin : 0);
      proj.scale(p.R).translate([p.cx, p.cy]).rotate([-lon, -p.lat]);
      const { R, cx: X, cy: Y } = p, near = Math.min(1, Math.max(0, (R / Math.max(W, H) - 1) / 2.5)); // 0 in space, 1 at the map

      // Atmosphere: a violet glow that thins as we descend.
      if (near < 1) {
        const air = cx.createRadialGradient(X, Y, R * 0.96, X, Y, R * 1.16);
        air.addColorStop(0, `rgba(255,255,255,${0.55 * (1 - near)})`); air.addColorStop(0.3, `rgba(232,132,60,${0.2 * (1 - near)})`); air.addColorStop(1, 'rgba(232,132,60,0.0)');
        cx.fillStyle = air; cx.beginPath(); cx.arc(X, Y, R * 1.16, 0, 7); cx.fill();
      }
      const sea = cx.createRadialGradient(X - R * 0.3, Y - R * 0.55, R * 0.05, X, Y, R);
      sea.addColorStop(0, '#1d1d20'); sea.addColorStop(0.55, '#131315'); sea.addColorStop(1, '#09090a');
      cx.fillStyle = sea; cx.beginPath(); cx.arc(X, Y, R, 0, 7); cx.fill();
      cx.beginPath(); path(grat); cx.strokeStyle = 'rgba(236,230,222,.07)'; cx.lineWidth = 0.6; cx.stroke();
      cx.beginPath(); path(land); cx.fillStyle = 'rgba(236,230,222,.26)'; cx.fill(); cx.strokeStyle = 'rgba(205,196,255,.42)'; cx.lineWidth = 0.7; cx.stroke();
      cx.beginPath(); path(borders); cx.strokeStyle = `rgba(215,205,255,${0.3 + 0.15 * near})`; cx.lineWidth = 0.6 + 0.6 * near; cx.stroke();

      // Uganda, lit.
      cx.save(); cx.shadowColor = 'rgba(255,255,255,0.54)'; cx.shadowBlur = 18;
      cx.beginPath(); path(uganda); cx.fillStyle = 'rgba(255,255,255,0.252)'; cx.fill();
      cx.restore();
      cx.beginPath(); path(uganda); cx.strokeStyle = 'rgba(255,255,255,.92)'; cx.lineWidth = 1.2; cx.stroke();

      const centre: [number, number] = [lon, p.lat], t = performance.now();
      if (geoDistance(KAMPALA, centre) < 1.5) {
        for (const pin of live.current.pins) {
          const q = proj(pin.lonLat); if (!q) continue;
          const r = Math.max(2, Math.min(5, R / 260));
          cx.fillStyle = HC[pin.level]; cx.globalAlpha = 0.25; cx.beginPath(); cx.arc(q[0], q[1], r * 2.4, 0, 7); cx.fill();
          cx.globalAlpha = 1; cx.beginPath(); cx.arc(q[0], q[1], r, 0, 7); cx.fill();
        }
        const k = proj(KAMPALA);
        if (k && near < 0.6) {
          const ph = still ? 0.5 : (t / 1600) % 1;
          cx.strokeStyle = `rgba(255,255,255,${(1 - ph) * 0.8})`; cx.lineWidth = 1.5; cx.beginPath(); cx.arc(k[0], k[1], 6 + ph * 26, 0, 7); cx.stroke();
          // A glass label beside Uganda, as the reference shows on its planet.
          cx.globalAlpha = 1 - near / 0.6;
          cx.font = '500 12px Satoshi, Segoe UI, sans-serif'; const txt = live.current.label, w = cx.measureText(txt).width + 30, lx = k[0] + 18, ly = k[1] - 34;
          cx.fillStyle = 'rgba(14,14,16,.72)'; cx.strokeStyle = 'rgba(255,255,255,.18)'; cx.lineWidth = 1; cx.beginPath(); cx.roundRect(lx, ly, w, 24, 12); cx.fill(); cx.stroke();
          cx.fillStyle = '#e8843c'; cx.beginPath(); cx.arc(lx + 12, ly + 12, 3.5, 0, 7); cx.fill();
          cx.fillStyle = '#f3f5f9'; cx.fillText(txt, lx + 21, ly + 16); cx.globalAlpha = 1;
        }
      }
      // A thin lit rim along the top edge, and night falling to the lower right.
      if (near < 1) {
        cx.strokeStyle = `rgba(225,220,255,${0.75 * (1 - near)})`; cx.lineWidth = 1.4; cx.beginPath(); cx.arc(X, Y, R, Math.PI * 1.08, Math.PI * 1.92); cx.stroke();
        const sh = cx.createLinearGradient(X - R, Y - R, X + R, Y + R); sh.addColorStop(0, 'rgba(0,0,0,0)'); sh.addColorStop(0.6, `rgba(3,3,18,${0.25 * (1 - near)})`); sh.addColorStop(1, `rgba(3,3,18,${0.7 * (1 - near)})`);
        cx.fillStyle = sh; cx.beginPath(); cx.arc(X, Y, R, 0, 7); cx.fill();
      }
    };

    const size = () => {
      const r = Math.min(2, devicePixelRatio || 1), b = cv.getBoundingClientRect();
      s.W = b.width; s.H = b.height; cv.width = Math.round(b.width * r); cv.height = Math.round(b.height * r); cx.setTransform(r, 0, 0, r, 0, 0);
      if (!s.flying) s.pose = poses(s.W, s.H)[s.where];
      s.draw();
    };
    size(); const ro = new ResizeObserver(size); ro.observe(cv);

    let raf = 0, last = 0;
    const loop = (n: number) => {
      raf = requestAnimationFrame(loop);
      if (s.flying || s.where === 'map' || document.hidden || n - last < 33) return;
      if (s.where === 'space' && !still && !s.dragging) s.spin = (s.spin + 0.05) % 360;
      last = n; s.draw();
    };
    raf = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); };
  }, []);

  // Fly when the target changes.
  useEffect(() => {
    const s = st.current; if (at === s.where && !s.flying) return;
    const { space, map } = poses(s.W, s.H), from = { ...s.pose!, lon: s.pose!.lon + (s.where === 'space' ? s.spin : 0) }, to = at === 'map' ? map : space;
    s.spin = 0;
    const done = () => { s.flying = false; s.where = at; s.pose = poses(s.W, s.H)[at]; s.draw(); live.current.onArrived(at); };
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return done();
    s.flying = true;
    const t0 = performance.now(), DUR = 2000; let raf = 0;
    const frame = (n: number) => { const t = Math.min(1, (n - t0) / DUR); s.pose = mix(from, to, t); s.draw(); if (t < 1) raf = requestAnimationFrame(frame); else done(); };
    raf = requestAnimationFrame(frame);
    return () => { cancelAnimationFrame(raf); s.flying = false; };
  }, [at]);

  // Drag to turn the planet while it is in space.
  const down = (e: React.PointerEvent<HTMLCanvasElement>) => { const s = st.current; if (s.where !== 'space' || s.flying) return; s.dragging = [e.clientX, e.clientY, s.spin, s.pose!.lat]; e.currentTarget.setPointerCapture(e.pointerId); };
  const move = (e: React.PointerEvent<HTMLCanvasElement>) => { const s = st.current, d = s.dragging; if (!d || !s.pose) return; s.spin = d[2] - (e.clientX - d[0]) * 0.25; s.pose.lat = Math.max(-80, Math.min(10, d[3] + (e.clientY - d[1]) * 0.25)); s.draw(); };
  const up = () => { st.current.dragging = null; };

  return <canvas ref={ref} className="globe" aria-hidden="true" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />;
}
