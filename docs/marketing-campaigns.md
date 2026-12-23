# Marketing Intelligence M8 — campaigns and product gifting

Open **Marketing → Campaigns & Gifting**. The module is internal and uses existing
influencers, products, warehouse sites and warehouse locations; there are no new
external services, AI calls, automatic messages or shipping integrations.

1. Create a campaign, with an objective, optional dates and an EGP gift budget.
2. Add existing creators, agree on deliverables and mark the participant accepted
   once the creator has agreed. Activate the campaign.
3. Plan a gift: select an active product and stock location, enter whole quantities,
   estimated landed unit cost (not retail price), and shipping estimate.
4. An admin approves the gift. Approved, dispatched and delivered gifts commit
   the budget; drafts and cancelled gifts do not. Approval does not reserve stock.
5. At actual dispatch, an admin confirms the stock issue (optional tracking reference).
   The server rechecks current free stock, event reservations, commerce holds and
   the remaining planned stock allocations across active locations. If not enough
   unallocated stock remains, nothing is issued. Select another eligible draft or
   cancel/replan an approved gift if necessary.
6. The existing warehouse issue ledger records a movement per line, with reference
   `MKT-GIFT-<id>`. The issue, line movement links and gift state are committed
   atomically; repeating dispatch cannot issue twice. Mark delivered manually.
7. Save a published-content URL and complete or withdraw the participant. Complete
   the campaign after gifts and participants are resolved.

Budget cost = sum(quantity × entered unit cost) + entered shipping cost, stored
in integer EGP minor units. These estimates are not finance journal entries,
invoices, actual courier quotes or stock valuation. Inventory search shows the
unreserved quantity at the selected location; unallocated SKU-wide quantity is
checked at dispatch. A dispatched gift cannot be cancelled through Marketing.
Any physical return requires the existing warehouse return procedure and reconciliation.
Participant status is specific to this campaign; the global influencer pipeline
remains independent. A linked influencer cannot be deleted while campaign history exists.

Admin and employee roles can manage campaigns; accountants require opt-in
`marketing`, plus `warehouseView` for stock search and draft gift preparation.
Gift approval and dispatch are admin-only, regardless of permission overrides.

Migration `1797800003000-MarketingCampaigns` is discovered by the existing migration
loader. Run the normal migration/deployment procedure after review. Its rollback
is blocked if warehouse movements have been posted; do not erase issued-stock
history. No production migration is executed by this change.

M9 (affiliate codes, sales attribution and ROI) is outside this phase.
