# Project status

Last updated: 13 Nov 2026. Phases 0 and 1 are complete, and most of Phase 2 and part of Phase 3 are built and tested
locally. Nothing has been deployed to Cloudflare: that needs the account details and decisions listed at the end.

## Done and tested

| Area | State | How it was verified |
| --- | --- | --- |
| Audit of the prototype | Done | `docs/AUDIT.md`: what was real, what was simulated, what carried over |
| Design carried over | Done | The prototype's stylesheet is reused as is. Screens compared side by side in a browser |
| Database schema | Done | 2 migrations, 42 tables, foreign keys, indexes, an append-only audit log (database triggers refuse edits) |
| Sign-in | Built | Cloudflare Access token checked on every request (signature, audience, issuer, expiry). Tested with real signed tokens and forged ones |
| Permissions | Built | 7 roles, 24 permissions, several roles per person, per company. Tested for every role |
| Company isolation | Built | Every list is filtered on the server; another company's record ids return "not found". Tested |
| Opportunities | Built | Create, edit, move between stages (server-checked), checklist, history, award, loss with reason. Tested |
| Checklist rule fixed | Done | A stage change never ticks documents. Submitting with gaps needs an explicit "it was submitted" confirmation. Tested |
| Action register | Built | Owner, due date, status, notes history, reassignment history, "Chase" message. Staff may update only their own work. Tested |
| Approvals | Built | Request → Chairman decides once (protected against double clicks and races). Approval never pays or submits anything. Tested |
| Contracts and payments | Built | Finance records a payment with evidence; it counts as received only after Finance confirms it. Tested |
| Money | Built | Whole-number amounts, no floating point, totals kept per currency, "not recorded" never counted as zero. Tested |
| Obligations | Built | Each line can be given a payee, owner, due date and paid status (with a reason) |
| Weekly updates | Built | Submitted in the app instead of by e-mail |
| User management | Built | Invite, deactivate (takes effect on the next request), grant and remove roles. Administrators get no financial access |
| Live updates | Built | Every screen checks the server every 15 seconds and reloads when anything changed. The badge shows the real sync state |
| Screens | Built | Command (map, issues, clocks, readiness), Follow-through, Pipeline (board and PPDA view), Contracts, Documents, Clients, Deals, Finance, Team, Calendar, Weekly reports |
| Browser check | Done | Each screen opened as Chairman, Administrator, Procurement and Phoenix staff: no errors. A bid created by one user appeared for another; an approval was saved and audited |

## Built but not finished

| Area | What is missing |
| --- | --- |
| Documents | Checklists work. File upload to a private R2 bucket, virus-scanning approach, expiry tracking and versions are the next step (tables exist) |
| Clients & market | Built from bids on record. The eGP tender-monitoring integration is not built (and needs a decision on permitted sources) |
| Deals | Shows the ideas board. AVERON / DMI deals from the prototype were not loaded: they were not in the reports and need confirming |
| Notifications | Shown in the app. E-mail delivery is not connected; each notification is marked "e-mail skipped" honestly |
| Automations | Only "new opportunity" runs. The other seven are specified in `docs/AUTOMATIONS.md` and switched off |
| Budgets, invoices, exchange rates | Tables exist; no screens yet |
| Mobile | Usable, but the command view is dense on a phone. Needs a dedicated layout pass |

## Data

The demonstration data is what the 8, 23 and 30 Oct weekly reports, the 13 Oct procurement schedule and the obligations
schedules say. Every record is marked **unverified** and the screens say so. The 22 contradictions and gaps found
while loading (for example the bidder "Jonchn", the HSF/Phoenix attribution conflicts, the duplicated 575,663,000
value) are listed in the app under "Data to confirm". Company ownership is marked unverified for all five companies.

Production starts with an empty database. The demo data is never loaded there.

## Waiting on a decision or credentials

1. **Cloudflare account**: create the staging D1 database and R2 bucket, then paste their ids into `wrangler.jsonc`.
2. **Sign-in**: confirm Cloudflare Access with Microsoft 365 (Entra ID) as the identity provider, if HSF staff have Microsoft accounts. Otherwise one-time PIN by e-mail. See `docs/ARCHITECTURE.md`.
3. **The first administrator's e-mail** (`BOOTSTRAP_ADMIN_EMAIL`).
4. **Company ownership**: which of the five are group companies, and which are affiliates.
5. **The ten users**: names, work e-mails, companies and roles.
6. **Transactional e-mail provider** for alerts.
7. **eGP monitoring**: which sources may be read, and how.
8. **Production deployment**: only after staging has been tested by real users and you authorise it.
