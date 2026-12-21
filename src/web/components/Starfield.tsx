import { useEffect, useRef } from 'react';

/** The night sky behind the app. A few hundred stars drift very slowly and twinkle; now and then one flares into a
 *  four-point sparkle, and every few seconds a shooting star crosses. Still when reduced motion is asked for, paused
 *  while the tab is hidden, drawn at 30 frames a second (60 only while a shooting star is in flight). */
export function Starfield() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current, cx = cv?.getContext('2d');
    if (!cv || !cx) return;
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    type Star = { x: number; y: number; r: number; a: number; s: number; p: number; d: number; v: number; tint: string };
    type Spark = { st: Star; t0: number; life: number; size: number };
    type Meteor = { x: number; y: number; vx: number; vy: number; len: number; t0: number; life: number };
    let stars: Star[] = [], sparks: Spark[] = [], meteors: Meteor[] = [];
    let raf = 0, last = 0, prev = 0, w = 0, h = 0, nextMeteor = 0, nextSpark = 0;
    const rnd = (a: number, b: number) => a + Math.random() * (b - a);

    const seed = () => {
      const dpr = Math.min(devicePixelRatio || 1, 2);
      w = innerWidth; h = innerHeight; cv.width = w * dpr; cv.height = h * dpr; cx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const n = Math.min(650, Math.round((w * h) / 3400));
      stars = Array.from({ length: n }, () => {
        const big = Math.random() < 0.08;
        return {
          x: Math.random() * w, y: Math.random() * h, r: big ? 1.1 + Math.random() : 0.5 + Math.random() * 0.65, a: big ? 0.95 : 0.4 + Math.random() * 0.5,
          s: 0.4 + Math.random() * 1.4, p: Math.random() * Math.PI * 2,
          d: Math.random() < 0.25 ? 0.7 : 0.38, // how deep the twinkle goes: a quarter of the stars pulse hard
          v: (big ? 4 : 1.5) + Math.random() * 2.5, // drift, px a second: the bright ones are "nearer" and move a little faster
          tint: Math.random() < 0.18 ? '196,182,255' : Math.random() < 0.1 ? '170,200,255' : '255,255,255',
        };
      });
      sparks = []; meteors = [];
    };

    const meteor = (t: number) => {
      const ltr = Math.random() < 0.5, ang = rnd(0.32, 0.6), sp = rnd(900, 1400);
      meteors.push({ x: ltr ? rnd(-0.05, 0.55) * w : rnd(0.45, 1.05) * w, y: rnd(-0.02, 0.45) * h, vx: (ltr ? 1 : -1) * Math.cos(ang) * sp, vy: Math.sin(ang) * sp, len: rnd(110, 230), t0: t, life: rnd(650, 1100) });
      nextMeteor = t + rnd(3800, 9500);
    };
    const sparkle = (t: number) => {
      const pool = stars.filter((s) => s.r > 0.85);
      if (pool.length) sparks.push({ st: pool[(Math.random() * pool.length) | 0], t0: t, life: rnd(900, 1600), size: rnd(7, 13) });
      nextSpark = t + rnd(500, 1400);
    };

    const draw = (t: number, dt: number) => {
      cx.clearRect(0, 0, w, h);
      for (const st of stars) {
        if (!still) { st.x -= st.v * dt; if (st.x < -4) { st.x = w + 4; st.y = Math.random() * h; } }
        const tw = still ? 1 : 1 - st.d + st.d * (0.5 + 0.5 * Math.sin((t / 1000) * st.s + st.p));
        cx.globalAlpha = st.a * tw;
        cx.fillStyle = `rgb(${st.tint})`;
        cx.beginPath(); cx.arc(st.x, st.y, st.r, 0, Math.PI * 2); cx.fill();
        if (st.r > 1) { cx.globalAlpha = st.a * tw * 0.2; cx.beginPath(); cx.arc(st.x, st.y, st.r * 3.6, 0, Math.PI * 2); cx.fill(); }
      }
      if (still) { cx.globalAlpha = 1; return; }

      // Sparkles: a thin four-point flare that swells and fades on one star.
      sparks = sparks.filter((k) => t - k.t0 < k.life);
      for (const k of sparks) {
        const q = (t - k.t0) / k.life, e = Math.sin(Math.PI * q), L = k.size * (0.4 + 0.6 * e), { x, y } = k.st;
        cx.globalAlpha = e;
        for (const [dx, dy, len] of [[1, 0, L], [0, 1, L], [0.7071, 0.7071, L * 0.45], [0.7071, -0.7071, L * 0.45]] as const) {
          const g = cx.createLinearGradient(x - dx * len, y - dy * len, x + dx * len, y + dy * len);
          g.addColorStop(0, 'rgba(220,210,255,0)'); g.addColorStop(0.5, 'rgba(255,255,255,1)'); g.addColorStop(1, 'rgba(220,210,255,0)');
          cx.strokeStyle = g; cx.lineWidth = len === L ? 1.1 : 0.8;
          cx.beginPath(); cx.moveTo(x - dx * len, y - dy * len); cx.lineTo(x + dx * len, y + dy * len); cx.stroke();
        }
        cx.globalAlpha = e * 0.35; cx.fillStyle = '#f2c6a0'; cx.beginPath(); cx.arc(x, y, 3.2 * e + 1, 0, Math.PI * 2); cx.fill();
      }

      // Shooting stars: a bright head and a tail that fades behind it.
      meteors = meteors.filter((m) => t - m.t0 < m.life);
      for (const m of meteors) {
        const age = (t - m.t0) / 1000, q = (t - m.t0) / m.life, fade = Math.min(1, q / 0.15) * Math.min(1, (1 - q) / 0.35);
        const hx = m.x + m.vx * age, hy = m.y + m.vy * age, sp = Math.hypot(m.vx, m.vy), tx = hx - (m.vx / sp) * m.len, ty = hy - (m.vy / sp) * m.len;
        const g = cx.createLinearGradient(hx, hy, tx, ty);
        g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.25, 'rgba(255,236,220,0.33)'); g.addColorStop(1, 'rgba(255,255,255,0.0)');
        cx.globalAlpha = fade; cx.strokeStyle = g; cx.lineWidth = 1.6; cx.lineCap = 'round';
        cx.beginPath(); cx.moveTo(tx, ty); cx.lineTo(hx, hy); cx.stroke();
        cx.globalAlpha = fade * 0.9; cx.fillStyle = '#fff'; cx.beginPath(); cx.arc(hx, hy, 1.5, 0, Math.PI * 2); cx.fill();
        cx.globalAlpha = fade * 0.25; cx.fillStyle = '#f2c6a0'; cx.beginPath(); cx.arc(hx, hy, 5, 0, Math.PI * 2); cx.fill();
      }
      cx.globalAlpha = 1;
    };

    const loop = (t: number) => {
      raf = requestAnimationFrame(loop);
      if (t - last < (meteors.length ? 15 : 33)) return;
      const dt = Math.min(0.1, (t - (prev || t)) / 1000); prev = t; last = t;
      if (!nextMeteor) nextMeteor = t + rnd(1500, 3500);
      if (t >= nextMeteor) meteor(t);
      if (t >= nextSpark) sparkle(t);
      draw(t, dt);
    };
    const start = () => { cancelAnimationFrame(raf); prev = 0; if (still) draw(0, 0); else raf = requestAnimationFrame(loop); };
    const onVis = () => (document.hidden ? cancelAnimationFrame(raf) : start());
    const onResize = () => { seed(); start(); };
    seed(); start();
    addEventListener('resize', onResize); document.addEventListener('visibilitychange', onVis);
    return () => { cancelAnimationFrame(raf); removeEventListener('resize', onResize); document.removeEventListener('visibilitychange', onVis); };
  }, []);
  return <canvas className="stars" ref={ref} aria-hidden="true" />;
}
