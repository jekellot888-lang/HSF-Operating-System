# How each figure is worked out

All figures come from saved records at the moment the screen loads, using today's date in Kampala.
Code: `src/web/lib/derive.ts` and `src/shared/`. Change the code and this page together.

| Figure | Definition |
| --- | --- |
| Open bids | Opportunities not Awarded and not Lost |
| Open pipeline | Sum of estimated values of open bids, **per currency**. Bids with no value are counted separately and shown as "N without a value" |
| Weighted forecast | Each open bid's value × its stage weight (Opportunity 10%, Preparation 25%, Submitted 40%, Evaluation 60%), per currency |
| Win rate | Awarded ÷ (Awarded + Lost). Not-submitted bids count as lost |
| Closing in 30 / 14 days | Bids in Opportunity or Preparation whose deadline is today or within the window |
| Status unknown | Bids still in Opportunity or Preparation whose deadline has passed: nobody recorded whether they were submitted |
| With entity | Open bids in Submitted or Evaluation |
| Evaluation day | Working days since closing (weekends and Uganda public holidays excluded), against the bid's evaluation period (default 20) |
| Bid health | Preparing: at risk ≤ 7 days to close, watch ≤ 14 days or no deadline or passed. With entity: watch when 10 working days past the evaluation period |
| Bid risk (0–100) | Preparing: up to 45 for time to closing (70 if passed), +18 if the checklist is untouched or up to 25 for unverified documents, +10 no owner, +6 no value. With entity: 18 plus up to 50 for days past the evaluation period |
| Checklist done | Lines marked Verified or Not required, out of lines that are required |
| Accountability coverage | Open matters with an owner, a due date and an update in the last 7 days, ÷ all open matters |
| Stale | An open matter whose last note is more than 7 days old |
| Cash received | Payments with status Confirmed only. Recorded but unconfirmed payments are shown separately as "awaiting confirmation" |
| Outstanding (contract) | Signed value − confirmed payments. Expected instalments are never treated as cash |
| Workload | Open bids weighted by urgency (1.5 if ≤ 7 days, 1 if ≤ 21, 0.5 otherwise, 0.3 if with the entity) + 0.5 per open matter, ÷ the person's capacity |

Currencies are never added together. Converting to UGX will need an exchange rate entered with its date and source
(table `exchange_rates`); no screen converts yet.
