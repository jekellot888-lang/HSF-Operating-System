# Audit of the prototype

Source: `reference/HSF Group — Chairman Dashboard.html` (466 KB, one file: about 425 lines of CSS, embedded map
geometry for Uganda and a world outline, and about 1,400 lines of JavaScript).

## What it was

A single page with all data written into the script. Changes (adding a bid, recording a payment, updating a matter)
changed variables in the browser and were lost on reload. The sign-in picked a role (Chairman, Admin, Staff)
with no check. The "Live" badge was a clock. Dates were calculated from the real clock but several figures assumed
fixed reference dates.

## What carried over unchanged

- The full stylesheet: colours, Garamond / Inter / JetBrains Mono, panels, motion (`src/web/styles/prototype.css`).
- The layout: icon rail, side list, centre, right column; group view and per-company views with their accents.
- The Uganda map with its relief, pins, routes, tilt and zoom; the globe and fly-in on sign-in.
- Hero, ticker, accountability arc, statutory clocks, issue carousel, readiness gauge, risk meter, PPDA process strip.
- Follow-through: the Chairman's 4 Oct e-mail linked paragraph by paragraph to the answers, the outcomes ledger,
  the funnel, the action register, the drone dossier, decisions and support, "Data to confirm".
- Business rules: pipeline stages, stage weights, PPDA steps, evaluation clocks in working days, Uganda holidays,
  document requirements by contract type, risk and health scoring.

## What was simulated and is now real

| Prototype | Now |
| --- | --- |
| Role picked on the sign-in screen | Individual accounts, signed-in through Cloudflare Access, roles from the database |
| Data in the script | 42-table database; the prototype's records are loaded as unverified demonstration data |
| Changes lost on reload | Saved, shared with every authorised user, and audited |
| Moving a bid to Submitted ticked its documents | Never: checklist lines change only when a person changes them |
| Payments added to "received" when entered | Counted only after Finance confirms them with evidence |
| Group totals in mixed units | Totals kept per currency; bids with no value counted separately |
| "Live" clock | Real sync status from the server |
| Staff role hid finance in the browser only | Financial data is never sent to people without the permission |

## What was not carried over yet

- The researched market tenders and AVERON / DMI deal details: they were not in the weekly reports, so they are
  not presented as records. They can be loaded once confirmed.
- Search, the printable weekly brief layout and the per-person modal: to rebuild in the next phase.
