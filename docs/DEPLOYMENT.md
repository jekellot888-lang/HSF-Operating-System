# Deployment and recovery

## First staging deployment

```bash
npx wrangler login
npx wrangler d1 create hsf-os-staging           # paste the database_id into wrangler.jsonc → env.staging
npx wrangler r2 bucket create hsf-os-docs-staging
npm run db:migrate:staging
npm run db:seed:staging                          # demonstration data: staging only
npm run deploy:staging
```

Then in the Cloudflare dashboard, Zero Trust → Access → Applications:

1. Add a self-hosted application for the staging hostname.
2. Add the identity provider (Microsoft Entra ID, or one-time PIN by e-mail).
3. Add a policy allowing only the named staff e-mails. Require MFA at the identity provider.
4. Copy the application's audience tag into `ACCESS_AUD`, and the team domain into `ACCESS_TEAM_DOMAIN`; set `BOOTSTRAP_ADMIN_EMAIL`. Deploy again.
5. Sign in as the first administrator, then create the other accounts from the Team screen.

Check `https://<host>/api/health` returns `"ok": true`.

## Production

Same steps with `production`. Do not run the seed. Deploy only after staging has been tested by real users
and the deployment has been authorised.

## Changing the database

Add a new numbered file in `migrations/`. Never edit an applied migration or change tables by hand.
Apply to staging, test, then to production.

## Backups and recovery

D1 keeps a point-in-time history (Time Travel) that can restore the database to any minute in the retention window
(longer on the paid plan):

```bash
npx wrangler d1 time-travel info hsf-os-production
npx wrangler d1 time-travel restore hsf-os-production --timestamp=<ISO time before the problem>
```

Also take a weekly export kept outside Cloudflare:

```bash
npx wrangler d1 export hsf-os-production --remote --output=backup-$(date +%F).sql
```

**Rollback of code**: `npx wrangler rollback` returns the Worker to the previous version. Code rollbacks do not undo
database migrations; write migrations so the previous version of the code still works with them.

## Monitoring

Workers Observability is switched on in `wrangler.jsonc`: errors are logged with a request id that the user also sees.
Add a Cloudflare health check on `/api/health` with an e-mail alert.
