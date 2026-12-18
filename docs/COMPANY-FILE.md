# Company file

Added 19 Dec 2026. A standing record per company: who it is, how to reach it, and whether it can bid.
Bid checklists (`procurement_requirements`) are per tender. The company file is per company and outlives any tender.

## Where the facts come from

The **Insein Holdings group register** at `D:/Workspace/02-Projects/insein-holdings/data/portfolio.js` is the
source of truth. The same file drives the Chairman's portfolio deck. This app is a lens over it.

```bash
npm run portfolio:build      # register -> seed/portfolio.sql (re-run whenever the register changes)
npm run db:portfolio:local   # upsert into the local database; never deletes a company
```

## Tables (migration 0007)

| Table | Holds |
|---|---|
| `compliance_items` | The 15-item bid-ready kit: URSB, M&A, trading licence, TIN, tax clearance, NSSF, PPDA, sector licence, audited accounts, profile, website, email, phone, office, social |
| `company_profiles` | Legal name, stage (operating / establishing / proposed), sector, summary, licence that matters, next step, contacts, what is on file, what is still to confirm |
| `company_compliance` | One line per company per kit item: status, evidence, note, expiry |

## Rules

- A kit item is `on_file` only when its evidence is named. Blank is a real state and is shown as one.
- Profiles are visible to anyone who can see the company. Kit lines follow `document.view`.
- Proposed companies (Volt, Lake Victoria fisheries, Ayamba AI) are `companies.status = 'pending'`.
- No TINs, registration numbers, shareholdings or bank details are stored in the register or these tables yet.

## Next

Editing kit lines in the app (with audit entries and expiry reminders), then document upload to R2 so `on_file` can point at the file itself.
