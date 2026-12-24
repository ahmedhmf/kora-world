# S8 — Promotions and marketing attribution
Deploy the migration and ERP with COMMERCE_PROMOTIONS_ENABLED=false (default).
Deploy the matching kora-website frontend before enabling the flag. Then add
COMMERCE_PROMOTIONS_ENABLED=true to the private VPS production .env and recreate
only the API service. No new provider credentials or Hostinger variables.
No promotions are created or activated automatically.

## Staff workflow
E-Commerce → Promotions. Admins create and edit; employees can read.
Use percentage, fixed EGP, or free shipping; choose all items, a category,
a public listing, or selected SKU variants. Set a start/end in your browser's
local timezone (stored as UTC), minimum tax-inclusive basket subtotal,
optional max merchandise discount, max uses, enabled status, and optional
marketing campaign. A code is case-insensitive; a blank code in automatic
mode means no code. Save disabled, verify settings, then enable.
Existing influencer affiliate codes and commissions remain independent;
the checkout has separate labelled inputs and one discount source per order.
Marketing campaign detail links to its promotions and the promotions screen
filters by linked campaign. Campaign link/code are frozen after first use.
No account or new permissions are required for customers.

## Pricing rules
- Monetary values are integer EGP minor units, tax-inclusive. Percentage is
  basis points with existing half-up rounding. Merchandise discount is capped
  to eligible merchandise and leaves at least one minor unit on goods.
- Minimum applies to the whole basket before discount. Eligible merchandise
  is determined from public catalog after product/listing locks. Fixed and
  percentage offers discount eligible lines only; free shipping waives the
  configured governorate fee if at least one qualifying item is present.
- The usual free-shipping threshold uses the discounted merchandise subtotal.
  Automatic offers select the lowest final total, ties by oldest promotion ID,
  and are not applied if they make the order more expensive or save nothing.
- Quotes are provisional; creation checks active dates, limits, revision,
  discount and shipping again in the order transaction. A global advisory lock
  shared by promotion writes and promotional checkouts serializes redemptions;
  a unique order redemption prevents retries from double-counting. No stock or
  redemption persists if the transaction fails.
- Limit counts all committed orders, including cancelled/expired/unpaid, to
  resist abuse. Per-phone limits are for manual codes only and use the normalized
  guest phone at order creation (unverified identity, not a person/account limit).
  No phone is sent in an anonymous quote; a phone-limit rejection can occur
  when placing the order. Automatic offers have overall redemption limits only.
- Feature opt-in is additive so older S7 clients can still order at normal
  prices and affiliate checkout remains unchanged. No promotion stacking.
- Reporting counts actual committed redemptions, and separately sums
  tax-inclusive merchandise revenue and customer savings (product discounts +
  nominal shipping waived) on delivered, paid orders, excluding returns/refunds.
  These are not accounting profit or actual carrier costs. Existing affiliate
  commissions and campaign gift costing remain in Marketing Intelligence;
  unified campaign profitability requires direct product/fulfillment costs.

## Controlled tests
Test percentage, fixed, free-shipping, selected SKU and listing/category
eligibility; expired, disabled and unavailable code; zero stacking; best
automatic offer; cap and minimum; free-shipping threshold; repeat same order
retry; final redemption limit including competing sessions; phone usage limit;
Arabic/English and COD. Check ERP order applied promotion, campaign attribution,
discounted email/order total; existing referral checkout unchanged. Verify
migration and real PostgreSQL integration before enabling live campaigns.
