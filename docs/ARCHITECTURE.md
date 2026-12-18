# Architecture

```
 Browser (React)  ──HTTPS──▶  Cloudflare Access  ──▶  Worker (Hono API + static files)
                               signs the user in          │  checks the Access token on every request
                               (MFA at the provider)      │  loads the user's roles from D1
                                                          ├──▶ D1  (all records, audit log)
                                                          └──▶ R2  (document files, private) [next phase]
                     Cron trigger ──▶ same Worker (scheduled checks) [Phase 4]
```

One Worker serves both the dashboard and the API, so there is one thing to deploy and one domain. The browser
holds no business rules: it asks, and the server decides.

## Decisions

**1. Vite + React on Workers, not Next.js.** The brief asked to assess Next.js. Next.js runs on Workers through the
OpenNext adapter, but this application is a signed-in dashboard: there are no public pages to render on the server
for search engines, and every screen depends on who is signed in. A plain React app served as static files, with a
small API in the same Worker, is fewer moving parts, builds in about a second, and uses Cloudflare's own Vite plugin.
It can move to Next.js later without changing the API or the database.

**2. Cloudflare Access for sign-in, not passwords built into the app.** For about ten known staff, Access is the
safer choice: the app never stores passwords, multi-factor sign-in is enforced by the identity provider
(Microsoft 365 / Entra ID if HSF uses it, otherwise e-mail one-time codes), and access can be revoked in one place.
The free Zero Trust plan covers up to 50 users (check Cloudflare's current plan page before committing). The Worker
does not trust Access blindly: it verifies the signed token itself on every request, and then looks the person up
in its own users table. Someone who passes Access but has no account, or whose account is deactivated, is refused.
Roles always come from the database, never from the browser.

**3. D1 for records.** Relational, with migrations, in the same Cloudflare account. Money is stored as whole numbers
with a currency code. Writes that must be all-or-nothing (a stage move plus its history plus its audit entry) go in
one batch, which D1 runs as a transaction; concurrency checks inside the batch roll it back if someone else changed
the record first.

**4. Polling, not WebSockets, for live updates.** Each screen asks `/api/sync` every 15 seconds for a change counter
(the latest audit entry number) and reloads only when it moved. For ten users that is about 2,400 small requests an
hour at most, well inside free limits. Durable Objects and WebSockets can be added if real-time is ever needed.

## Security

- Every API route except health checks requires a provisioned, active user.
- Every list query is filtered by the companies in which the user holds the relevant permission.
- A record from another company returns "not found", so ids cannot be probed.
- Financial figures are removed from contract data for anyone without `finance.view`, including administrators.
- State-changing requests must come from the app itself (a custom header plus an origin check) against CSRF.
- All input is validated on the server. Amounts must be whole numbers; dates must be real dates.
- The audit log cannot be edited or deleted, enforced by database triggers.
- Security headers (Content-Security-Policy, no framing) are set on every page.
- The demo sign-in only exists when `ENVIRONMENT` is exactly `local`.

Not yet done: rate limiting (use a Cloudflare WAF rate-limiting rule on `/api/*`), file upload safety (next phase),
backups automation (see `DEPLOYMENT.md`).

## Data residency

D1 and R2 store data in a Cloudflare region chosen when the database is created. Uganda has no Cloudflare storage
region; the nearest are in Europe. HSF should confirm whether the Data Protection and Privacy Act 2019 or client
contracts restrict where procurement and personnel records may be held, before production data is loaded.

## Cost for about ten users

Expected to fit in the free tiers for development and light staging. For production, the Workers Paid plan
(about US$5 a month) is recommended for higher limits and longer database backups. R2 is free up to 10 GB.
Cloudflare Access is free up to 50 users. Confirm current prices on Cloudflare's pricing pages before committing.
