# S15 — Product bundles and cross-selling
Deploy the Kora World migration and API first, then the storefront PR. The feature is off by default. After both releases are ready, set `COMMERCE_BUNDLES_ENABLED=true` in the Kora World deployment environment and recreate the API container with the normal deployment pipeline. The existing storefront and checkout flags still apply. No Hostinger secrets or changes to payment or shipping providers are required.

## Configuration
E-commerce → Bundles & cross-selling. Admins can create/edit bilingual bundles, choose exact published and priced SKUs (including repeated units of one SKU), choose a fixed set price in EGP or percentage off, enable/disable, and configure directional related products with display priority. Employees can view. Bundles use 2–20 units and up to 10 distinct SKUs. Quantities remain in existing online allocation; no extra stock or fake product is created.

At checkout the server picks one best automatic bundle or automatic promotion based on total including shipping, including repeat complete sets of the same bundle. Coupon and referral codes are exclusive. A bundle isn't applied when it yields no savings after shipping. The quote is revalidated during order creation; revision, set count, discount and shipping must match the reviewed quote. Orders reserve underlying SKUs and retain immutable bundle details. Returns continue using existing proportional order-discount allocation. Bundle metrics count historical orders, sets, cancelled and delivered-paid orders and gross delivered-paid discounts, not incremental revenue or net returns.

## Acceptance checks
1. Create a 2-SKU or 2-unit bundle, enable it, verify both languages and storefront availability.
2. Add the entire bundle; verify all components appear in cart, no partial addition when stock or cart limit is exceeded.
3. Quote checkout; verify the discounted total, shipping threshold, and that referral/coupon combinations are excluded.
4. Change bundle price or disable between quote and submit; ensure checkout requires a fresh quote.
5. Place and cancel a COD order; ensure component allocations restore and historical bundle name/discount remain.
6. Configure a related product; verify product/cart recommendations only show published in-stock targets.
7. Disable feature flag to hide suggestions and new bundle discounts while preserving order history.

Limitations: exact predefined variants, one winning bundle/automatic promotion per order, no customer-customizable kits, no related-product attribution or recommendation click tracking. Related products link to product detail; single-variant offers also support direct add-to-cart. Public bundle price is a merchandise estimate; the final quote includes shipping and all current eligibility checks.
