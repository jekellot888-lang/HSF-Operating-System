# HSF Group OS · 17 December 2026

The desktop project is the Chairman Dashboard. Use localhost port 5173. The August engagement panel on 3230 is a separate app.

## Local preview

1. Use Node 22 or later. Run npm ci only if dependencies are missing.
2. Apply pending migrations with npm run db:migrate:local. On a new, empty local database use npm run db:seed:local. On an existing demo database missing Kym use npx wrangler d1 execute DB --local --file=seed/oversight.sql. Do not reset an existing database.
3. Run npm run dev -- --host 127.0.0.1 --port 5173. Keep the local user picker on loopback.
4. Sign in as Kym to review deals and decisions. Procurement can use Tender watch to review a notice, verify its source, choose a company and owner, then save. Deals → Request decision links the request to that bid. The Chairman can approve, return or reject it in Deals → Decisions.
5. Run npm test and npm run build before release.

## Boundaries

Portfolio oversight grants read permissions for opportunities, contracts, tasks, approvals, documents and updates. It grants no approval, finance or business editing rights. The demo account is group-wide. Free text can contain commercial information. Review the information in notes and supporting text before sharing access. All company data in this local environment is demonstration data. PPDA notices are external public records.

See [Tender watch](TENDER-WATCH.md) for the current source adapters, hourly schedule, matching rules, reviewer assignment and decision workflow. In-app reminders cover 7, 3, 1 and 0 days before deadlines. No email, OS push, submission or payment happens.

## Hosted setup

Use the existing Cloudflare Access setup with a dedicated HTTPS hostname, team domain, audience, authorised identities, D1 and R2 bindings. Replace the placeholders in wrangler.jsonc for the chosen environment. Keep DEV_AUTH disabled and do not load demo data into production. Provision the intended administrator and verify company memberships with actual work addresses. Confirm Kym’s identity and scope before provisioning. Test a staging sign-in and revocation from a phone and PC before rollout.

The manifest and service worker enable standalone installation. Authenticated responses are never stored by the service worker. The offline page offers retry only. Localhost only works on the computer running the server.
