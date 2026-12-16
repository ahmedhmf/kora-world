# KORA World operations dashboard

The new authenticated GET /dashboard?month=YYYY-MM endpoint returns only the sections permitted for the current actor. Suppliers receive production totals and rows limited to their assigned supplier; an unassigned supplier receives no production records.

## Metric definitions
- Approved B2B sales: active settlement totals grouped by currency, linked to approved weekly reports whose week-end date is within the selected month. This is operational settlement revenue, not a complete P&L or online-store revenue.
- Balls sold: quantities in approved reports for products currently categorized football or handball. Total product units includes other and uncategorized products. The six-month chart groups by report week-end month.
- Monthly target: optional ball quantity per signed-in user and month, saved locally in the current browser. No default or shared company target is invented.
- Receivables: active settlements minus allocated payments, all time; unallocated credit displayed separately. Customer payments received are grouped by payment date for the selected month. Currencies remain separate.
- Warehouse: physical stock at active locations and sites. Low stock uses a visible threshold of <= 10 pieces per tracked active product across those locations; products never entered into stock are not treated as out of stock. Stock reservations are not deducted.
- Production: non-received/non-cancelled POs, overdue sent/confirmed/shipped POs (past expected delivery date in Cairo), requested/shipped/received samples, and received samples awaiting review.
- Actions: draft weekly sales reports and delivery notes without signed copies, along with overdue orders, received samples and low inventory.
- Quick actions route to existing forms. Delivery/payment require selecting an active customer.
- A failed section is omitted and marked unavailable rather than displayed as zero; the rest of the dashboard remains usable.

No schema migrations are required. The dashboard is read-only except for browser-local targets; writes remain in the existing modules.
