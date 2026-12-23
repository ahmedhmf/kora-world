# Phase 2.7 — Public storefront API v1

The read-only API is deliberately separate from authenticated ERP endpoints and is disabled by default. No schema migration, new data, order placement, checkout, payment or website deployment in this step.

## Enablement (after approval)
Set COMMERCE_STOREFRONT_ENABLED=true on the API. Only currently ready published Egypt listings can be returned. Default storefront browser origins are https://korafc.com and https://www.korafc.com; optionally set COMMERCE_STOREFRONT_ORIGINS with a comma-separated exact origin allowlist. No credentials in public CORS; production storefront origins do not need to be added to CORS_ORIGINS for authenticated staff endpoints. Non-production also allows localhost:4200, 3000 and 8080. Server-to-server callers do not require CORS. Keep ERP authentication unchanged. The feature flag controls public data exposure, not browser CORS.

### Production Docker Compose

The production Compose file explicitly forwards the catalog flag and origin
allowlist to the API container. Set `COMMERCE_STOREFRONT_ENABLED=true` in the
production server's existing `/opt/kora-world/.env` only when the public
catalog is ready. Do not copy the example over the real environment.

Deploy the updated main branch using the approved production workflow, or
recreate only the API service from the updated production Compose file with
`docker compose -f docker-compose.prod.yml up -d --no-deps api` (a restart
alone cannot inject new environment variables). Do not remove database volumes.

Verify the flag with
`docker exec kora_world_api printenv COMMERCE_STOREFRONT_ENABLED`.
Then request `https://world.korafc.com/api/storefront/v1/products?locale=en&limit=12`
and check for HTTP 200 and a JSON `items` array. The disabled catalog deliberately
returns 404 with the message "Storefront not available". If the local API at
`http://127.0.0.1:3010/storefront/v1/products?locale=en&limit=12` responds with
200 but the public URL does not, inspect the live Nginx /api/ proxy (it must
strip /api/). Checkout is a separate opt-in and is not changed here.

Paths below are relative to the API base URL (include the existing reverse proxy /api prefix if applicable). Build image URLs by concatenating the API base URL and returned path; do not use ERP attachment URLs. Requests and images return Cache-Control: no-store; do not cache beyond the response, especially prices/availability or unpublished media. Global API throttling still applies; no new distributed rate limiter in this step.

## GET /storefront/v1/products
Optional query parameters:
- locale=en|ar (default en)
- category=football|handball|lifestyle
- featured=true|false
- limit=1..24 (default 12)
- cursor=opaque nextCursor from previous response (reset when changing filters)

Returns {market:"EG",locale:"en",items:[...],nextCursor:null|string}. Sorting: featured first, ascending configured sort order, stable internal ID tie-breaker. Each item contains slug, market, category, featured, localized name/shortDescription, price (minAmountMinor/maxAmountMinor EGP tax inclusive, exponent 2), availability (in_stock/out_of_stock), primary image {id,alt,path}. Price range covers all selected valid variants, not only in-stock. A page may be short or empty if published candidates have lost readiness since publication; always follow nextCursor until null. No total count or stable snapshot across pages; sort changes can move products between pages.

## GET /storefront/v1/products/:slug?locale=en
Returns selected published product variants only: public SKU productId, size, color, price {amountMinor,currency:"EGP",minorUnitExponent:2,taxInclusive:true}, availability and maxOrderQuantity (currently purchasable units capped at the guest order limit of 20; not raw warehouse stock). Localized public listing name/description, shortDescription, SEO fields, category, featured, locale, market and approved media {id,primary,alt,path}. ProductId is the existing intentional SKU identifier needed for future cart/order requests. No supplier, legacy price, B2B tiers, warehouse, allocation, uncapped inventory, audit metadata or internal attachment data.

## GET /storefront/v1/products/:slug/media/:id
Returns the sanitized WebP bytes only when the listing is still published and ready AND this exact media ID belongs to that listing AND both metadata and file are approved. Unknown, draft, archived, invalidated, unapproved and cross-listing media return 404. Staff media endpoint remains authenticated.

## Stock and security
Availability is advisory; it uses the ERP's same location-clamped remaining physical quantity, active SKU/location/site, latest online allocation, event protection, temporary/confirmed holds and protected B2B/retail/buffer allocations. Out-of-stock variants remain viewable; selected inactive or unpriced variants invalidate the entire listing under the existing publication policy. Same repeatable-read snapshot for projection/stock/image checks. Availability is never a reservation, and checkout must revalidate atomically. No anonymous order mutation or customer data endpoint has been introduced.

## Rollout
Review the API, verify staging with actual published products, check browser CORS against the intended storefront domain, and explicitly approve enabling it. Later steps: public shipping quotes/cart validation, abuse-protected customer order creation and customer-scoped order tracking, then public storefront integration and payment readiness. Do not expose staff order APIs to shoppers.
