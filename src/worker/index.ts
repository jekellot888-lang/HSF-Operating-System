import { intake } from './routes/intake';
import { monitor } from './monitor';
import { notices, reminders } from './watch';
import { Hono } from 'hono';
import { deleteCookie, setCookie } from 'hono/cookie';
import { HTTPException } from 'hono/http-exception';
import { DEV_COOKIE, authenticate, csrf, devAuthEnabled } from './auth';
import { Input, fail, newId, type Env, type Vars } from './core';
import { admin } from './routes/admin';
import { connections } from './routes/connections';
import { deals } from './routes/deals';
import { directory } from './routes/directory';
import { feed } from './routes/feed';
import { MORNING_CRON, digest } from './digest';
import { finance } from './routes/finance';
import { opportunities } from './routes/opportunities';
import { read } from './routes/read';
import { work } from './routes/work';

const app = new Hono<{ Bindings: Env; Variables: Vars }>().basePath('/api');

app.use('*', async (c, next) => {
  c.set('requestId', c.req.header('cf-ray') ?? newId());
  await next();
  c.header('Cache-Control', 'no-store');
  c.header('X-Content-Type-Options', 'nosniff');
});
app.use('*', csrf);

app.onError((err, c) => {
  if (err instanceof HTTPException) return err.getResponse();
  console.error(JSON.stringify({ level: 'error', requestId: c.get('requestId'), path: c.req.path, message: String(err), stack: (err as Error).stack }));
  return c.json({ error: { code: 'internal', message: 'Something went wrong on the server. It has been logged.', requestId: c.get('requestId') } }, 500);
});
app.notFound((c) => c.json({ error: { code: 'not_found', message: 'Unknown API route.' } }, 404));

// ── open routes ──
app.get('/health', async (c) => {
  let db = 'ok';
  try { await c.env.DB.prepare('SELECT 1').first(); } catch { db = 'error'; }
  return c.json({ ok: db === 'ok', environment: c.env.ENVIRONMENT, database: db, time: new Date().toISOString() }, db === 'ok' ? 200 : 503);
});

// Demo account picker. These three routes do not exist outside local development.
app.get('/dev/users', async (c) => {
  if (!devAuthEnabled(c.env)) fail(404, 'not_found', 'Unknown API route.');
  const { results } = await c.env.DB.prepare(
    `SELECT u.id, u.name, u.initials, u.job_title AS jobTitle, group_concat(DISTINCT r.name) AS roles, count(DISTINCT m.company_id) AS companies, max(m.company_id IS NULL) AS groupWide
     FROM users u JOIN memberships m ON m.user_id = u.id JOIN roles r ON r.id = m.role_id WHERE u.is_demo = 1 AND u.status = 'active' GROUP BY u.id ORDER BY u.created_at, u.rowid`,
  ).all();
  return c.json({ users: results });
});
app.post('/dev/login', async (c) => {
  if (!devAuthEnabled(c.env)) fail(404, 'not_found', 'Unknown API route.');
  const userId = (await Input.from(c)).id('userId', { required: true })!;
  const ok = await c.env.DB.prepare(`SELECT 1 FROM users WHERE id = ? AND is_demo = 1 AND status = 'active'`).bind(userId).first();
  if (!ok) fail(404, 'not_found', 'Record not found.');
  setCookie(c, DEV_COOKIE, userId, { httpOnly: true, sameSite: 'Strict', path: '/' });
  return c.json({ ok: true });
});
app.post('/dev/logout', (c) => { deleteCookie(c, DEV_COOKIE, { path: '/' }); return c.json({ ok: true }); });

// ── everything below requires a provisioned, active user ──
app.post('/dev/watch-tick',async c=>{
  if(!devAuthEnabled(c.env)||!['127.0.0.1','localhost'].includes(new URL(c.req.url).hostname))fail(404,'not_found','Unavailable');
  await Promise.all([monitor(c.env),reminders(c.env)]);
  return c.json({ok:true});
});
app.use('*', authenticate);
app.route('/intake',intake);
app.get('/notices', async c=>{
  if(!c.get('access').canAnywhere('opportunity.view')) fail(403,'forbidden','Opportunity access required.');
  try {return c.json(await notices(c.env));}
  catch (error) {console.error('PPDA fetch failed',String(error));fail(503,'unavailable','PPDA is unavailable. Retry or open the portal directly.');}
});
app.route('/', read);
app.route('/opportunities', opportunities);
app.route('/', work);
app.route('/', finance);
app.route('/', deals);
app.route('/', directory);
app.route('/', feed);
app.route('/', connections);
app.route('/admin', admin);

export default {
  fetch: app.fetch,
  async scheduled(event: ScheduledController, env: Env) {
    // 06:00 Kampala: sweep every source now (not on the hourly lease), then leave each person their morning brief.
    if (event.cron === MORNING_CRON) { await reminders(env); await monitor(env, true); await digest(env); return; }
    await Promise.all([reminders(env),monitor(env)]);
  },
} satisfies ExportedHandler<Env>;
