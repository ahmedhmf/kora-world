# KORA World operations dashboard

The new authenticated GET /dashboard?month=YYYY-MM endpoint returns only the sections permitted for the current actor. Suppliers receive production totals and rows limited to their assigned supplier; an unassigned supplier receives no production records.

## Metric definitions
- Approved B2B sales: active settlement totals grouped by currency, linked to approved weekly reports whose week-end date is within the selected month. This is operational settlement revenue, not a complete P&L or online-store revenue.
- Balls sold: quantities in approved reports for products currently categorized football or handball. Total product units includes other and uncategorized products. The six-month chart groups by report week-end month.
- Monthly target: shared company ball target stored in PostgreSQL. Users with access to financial reports can view; only administrators can create, edit or remove targets. Browser-local Phase 1 targets are not imported (they were personal).
- Receivables: active settlements minus allocated payments, all time; unallocated credit displayed separately. Customer payments received are grouped by payment date for the selected month. Currencies remain separate.
- Warehouse: physical stock at active locations and sites. Low stock uses a visible threshold of <= 10 pieces per tracked active product across those locations; products never entered into stock are not treated as out of stock. Stock reservations are not deducted.
- Production: non-received/non-cancelled POs, overdue sent/confirmed/shipped POs (past expected delivery date in Cairo), requested/shipped/received samples, and received samples awaiting review.
- Actions: draft weekly sales reports and delivery notes without signed copies, along with overdue orders, received samples and low inventory.
- Quick actions route to existing forms. Delivery/payment require selecting an active customer.
- A failed section is omitted and marked unavailable rather than displayed as zero; the rest of the dashboard remains usable.

The Phase 2 migration creates dashboard_company_targets. Operational records remain read-only in the dashboard; only admin company-target management writes to the new table.

## Phase 2: Sales & targets
- Sales period supports calendar month, quarter and year (anchored to the selected month); start inclusive, end exclusive.
- Company targets: balls sold, B2B settlement sales (currency-specific), individual product units, and newly created customer accounts. Revenue targets use integer cents, quantity targets use integer units. Each period/metric/scope has exactly one target. Existing targets are shared across devices and authorized users. No preset goals.
- Targets are restricted to admin writes and internal users with financial-report access for reads. The supplier dashboard is unchanged. Upserts record user IDs and update time.
- Product rankings include all sold products and active catalog products with zero sales. Best sellers rank by quantities or revenue for the selected currency. Low sales ranks active products in ascending order, including zero sales. Revenue uses active settlement line amounts; historical report quantities retain their product identity. Deleted/uncategorized products are not included in the ball-specific count, but do count toward product units.
- Customer rankings cover customers with approved reports in the period. Their sales values are active settled amounts in the selected currency. Open balances are current, all-time customer receivables after allocations.
- New customer accounts metric counts surviving accounts by Cairo-local creation date (not conversion/activation). Sales-representative targets and gross-profit targets are deferred until attribution and margin data are validated.
- Historical personal Phase 1 goals are not silently promoted to organization-wide targets; admins create explicit targets.
