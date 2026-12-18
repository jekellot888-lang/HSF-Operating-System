# Automations

One cron trigger calls the Worker's `scheduled` handler, which runs each enabled rule. Each run writes a row to
`automation_runs` with an idempotency key of rule + period (for example `deadline-monitor:2026-11-13`), so a retry
can never act twice. Rules live in `automation_rules` and can be switched off there (manual override).
No automation makes a financial, legal or procurement decision: they only notify, remind and escalate.

| Rule | Trigger | Does | Status |
| --- | --- | --- | --- |
| A. New opportunity | When a bid is created | Gives it a reference, creates its checklist from the templates, notifies Procurement and the owner | **Live, tested** |
| B. Deadline monitoring | Daily 07:00 Kampala | Bids closing in 7 and 2 days: notify the owner; with an unverified checklist at 2 days, also notify the company's procurement lead | Specified |
| C. Approval routing | When a request is raised / decided | Notify the approvers; notify the requester of the decision | **Live, tested** (notifications in-app) |
| D. Overdue tasks | Daily 07:00 | Matters past due: notify the owner; 7 days past, notify the Chairman | Specified |
| E. Weekly report | Friday 17:00 | Compile the week's outcomes from records, send to executives | Specified |
| F. Budget alerts | Daily | Spending above 80% / 100% of an approved budget: alert Finance | Specified (needs budgets screen) |
| G. Document expiry | Daily | Verified documents expiring in 30 / 7 days: alert Procurement | Specified (needs file vault) |
| H. Procurement follow-up | Monday 07:00 | Bids in evaluation past their period, and "status unknown" bids: notify the owner | Specified |

For each rule still to build: retry up to 3 times with back-off; on final failure record the error in `automation_runs`
and notify the administrator; test with a fixed date and a throwaway database before switching it on.
