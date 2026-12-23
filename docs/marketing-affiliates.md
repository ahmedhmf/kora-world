# M9 — Affiliate performance

Use **Marketing → Affiliate Performance**. Select a campaign and create a unique,
immutable referral code for a participant. Admins set the customer discount and
commission in percentage points (0–50% individually, combined rate at most 60%);
new codes start disabled in the form. A code is usable only when enabled, the
campaign is active and within its optional Cairo calendar dates, the participant
is accepted or content published, and the influencer is not rejected.
Existing order snapshots are unaffected by rate edits or code deactivation.

Copy the `https://korafc.com/shop?ref=CODE` link. The companion website PR captures
the code for the current browser tab, pre-fills checkout, and allows manual entry
or removal. A zero-discount code still attributes a sale. There is one code per
participant, one referral per order, no stacking, no cross-device or click
tracking. Deploy the Kora World migration/API first, then the storefront update.
Do not enable codes until both releases are deployed.

The server resolves terms, computes a rounded integer-minor-unit discount and
commission (on net merchandise, excluding delivery) and checks the customer's
expected discount and shipping at order creation. Free-shipping thresholds use
post-discount merchandise value. The order total and attribution are saved in
the same transaction. Staff-created orders do not receive affiliate discounts.
The regular guest request retry and payment amount validation remain in place.

Revenue and commission are earned only for paid, delivered, fulfilled orders with
a matching recorded payment capture. Pending COD, unpaid, returned, cancelled,
failed or refunded orders are excluded. This is a live accrual report, not a
commission payment ledger. There are no automatic payouts. Reports expose order
number/status/amounts, not customer names, phone numbers or addresses.

For each eligible order, admin may enter direct cost (product cost, applicable
tax, fees, delivery expense net of customer-paid shipping). Direct cost data is
manual and can be cleared; zero is explicit. Estimated contribution = earned
net merchandise revenue minus direct costs, accrued commissions, and dispatched
gift estimates. ROI = contribution / (commissions + dispatched gift estimates),
shown only with complete earned-order direct costs and a positive denominator.
This is not accounting profitability: non-attributed orders, returns costs,
other expenses, actual gift reconciliation and commission payments are not included.
Participants are ranked by earned merchandise revenue, including creators without
codes so their dispatched gifts are counted.

Migration `1797800004000-MarketingAffiliates` adds code and order attribution
tables plus a discount column/total check to online orders. Existing orders have
zero discount. Rollback is blocked if attribution exists. No production migration,
payment, paid AI request or deployment was performed during development.
