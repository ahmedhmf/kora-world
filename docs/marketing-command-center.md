# Marketing Intelligence M10 — Command Center

Open **Marketing → Command Center** (also the default Marketing landing route).
This is a read-only overview of the existing M1–M9 data. Refresh recalculates
from a single read-only, repeatable-read database snapshot. There is no new
migration, background job, scheduled message, provider call or additional spend.

## Weekly metrics

The report compares the last seven **completed** Cairo calendar days against
the preceding seven complete days. Today is intentionally excluded from both
comparison windows. Live queue counts, active budgets and all-time sales include
today. The daily chart displays actual zero-volume days, not missing points.

- New creators use database creation timestamps.
- Reviewed creators use the most recent review timestamp per creator, since
  qualification stores the latest review rather than full review history.
- Outreach records count only messages explicitly marked sent by a user.
- Gift estimates use the dispatch date, and exclude drafts/approved but not
  yet issued gifts.
- Affiliate sales use the shared M9 earned-order rule: fulfilled, paid,
  delivered, with matching capture. The recognition day is the later of
  recorded payment capture and delivery. Returned/refunded/failed/cancelled or
  unpaid orders do not count. Later returns/refunds revise prior weeks; these
  are live operational reports, not a closed-period accounting ledger.
  Earned orders missing a recognition timestamp are included in lifetime sales
  but excluded from weekly comparisons and explicitly flagged.
- Weekly top creators rank by recognized net merchandise revenue across
  all campaigns; there are no invented engagement, conversion or reach rates.

## Live priorities and budget

Recommendation rules prioritize 80%-committed active budgets, campaigns past
their end dates, incomplete order costs and old undelivered gifts, then review
outreach, creator evidence and existing discovery backlog. A follow-up suggestion
is made only for contacted/negotiating creators whose last recorded send was at
least seven elapsed days ago and who have no open draft/approved message. It is
a reminder to check external replies, not a conclusion that no reply occurred.
Similarly, a gift delivered seven days ago with no content URL on an active
accepted participant is a reminder to check the agreement, not a missed contractual
deadline. All actions require a person in the relevant module.

Campaign budget cards include active campaigns only, while separately counting
draft campaigns. Committed cost includes approved, dispatched and delivered
gifts. Actual stock is issued only via the M8 dispatch workflow. The list shows
up to eight active campaigns, with overdue and near-limit budgets first; links
open the selected campaign. All lifetime gift costs include dispatched/delivered
gifts across campaigns.

All-time contribution uses the M9 definition: net paid/delivered merchandise
revenue less entered direct order costs, accrued commissions and dispatched gift
estimates. ROI divides that contribution by commissions plus gift estimates.
Missing earned-order direct costs suppress contribution and ROI, and zero marketing
spend suppresses ROI. This is not accounting profit or paid commission, and excludes
other campaign expenses, return costs and non-attributed revenue. No weekly ROI
is calculated by dividing same-week sales and gifts, which may belong to different
collaboration periods.

The admin-only Scout section uses the same UTC monthly run and estimated
reserved/charged cost calculation as Scout (USD, not EGP). It reveals no API keys,
private provider output, or customer data. It does not activate or run discovery.
Employees and accountants with opt-in marketing permission see only the ordinary
marketing report; suppliers and unauthorized accountants are denied.

## Validation

Focused unit and HTTP authorization tests plus Angular presentation tests are
included. The optional PostgreSQL integration test uses a newly generated isolated
schema, applies the real relevant migrations, and drops only that schema.
It refuses non-local hosts or any database other than `kora_test`.

```bash
cd api
# Configure DATABASE_HOST=127.0.0.1, DATABASE_NAME=kora_test,
# DATABASE_USER, DATABASE_PASSWORD (and optional DATABASE_PORT) for a disposable local DB.
MARKETING_COMMAND_CENTER_INTEGRATION_TEST=1 npm test -- --runInBand command-center.integration
```

The normal GitHub CI and deployment process remains unchanged. M9 companion
storefront PR #14 is still required for new affiliate checkout attribution;
deploy the World API/migrations before the storefront. No additional website
changes are needed for M10.
