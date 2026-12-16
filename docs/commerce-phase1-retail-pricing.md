# Commerce Phase 1 — Step 1.1a: separate retail and B2B pricing

## Confirmed decisions (16 December 2026)

- Egypt retail prices are tax-inclusive. No tax rate or tax calculation is assumed.
- One active Egypt EGP consumer price list and one separate internal Egypt EGP B2B list. Both are tax-inclusive.
- Retail/unit price is the only future online store price, independent from supplier unit_price.
- B2B tiers: 50+ and 100+ units of the same product ID; no cross-SKU aggregation. Bulk is a manually selected negotiated unit price with no minimum quantity, never selected automatically.
- Legacy onePcPrice and bulkPrice are EGP according to Ahmed; keep both unchanged, along with all other legacy fields. No backfill or FX conversion.
- Existing product IDs remain SKU identifiers. No change to product, stock, purchase, consignment, or supplier API contracts.

## Schema and API

The additive migration creates `price_lists` and `product_prices`, seeding only the Egypt list. Each SKU/list pair has one current price, enforced by a composite primary key. Foreign keys restrict deletion of referenced products and lists. Actor IDs become null if users are deleted. Timestamps record creation and most recent update; full price history is deferred.

Prices are positive integer minor units, with the list's explicit currency and minor-unit exponent. For EGP, 3,199.00 EGP is 319900 minor units. The signed 32-bit upper limit permits 21,474,836.47 EGP; fractional minor units, zero, negative and out-of-range amounts are rejected without rounding. The schema supports additional lists, currencies, and 0–3 decimal currency scales; list management is not exposed yet. Future list configuration must validate ISO currency codes and their standard minor-unit exponent.

Authenticated endpoints (admin and employee only; accountants and suppliers denied):
- GET /products/:productId/retail-prices — includes active retail lists even if no price exists (amountMinor is null).
- PUT /products/:productId/retail-prices/:priceListId — body { "amountMinor": 319900 }; currency is derived from the list, not accepted from clients. The atomic upsert replaces the current price, not creates a duplicate. Missing/inactive lists and missing/inactive products cannot be priced.

Price readiness indicates only an active SKU, positive configured price and confirmed tax treatment; it is not publication readiness. Nothing is exposed anonymously. Legacy public attachment route is unchanged and remains a separate pre-launch security concern.

## Internal B2B prices

A second additive migration creates `product_b2b_prices` and seeds the separate wholesale list only. The composite product/list/tier primary key enforces one current value per SKU and tier. Channel-matching foreign keys prevent B2B records from being stored in the retail table or retail lists from being used in the B2B table. No actual prices are seeded, and existing retail prices are preserved.

Authenticated endpoints (admin and employee only; not included in public storefront contracts):
- GET /products/:productId/b2b-prices — includes all three tiers for each active wholesale list even when the amount is null. 50+ has minimumQuantity 50, 100+ has minimumQuantity 100. Bulk returns minimumQuantity null and manualOnly true.
- PUT /products/:productId/b2b-prices/:priceListId/:tier — tier is one of 50_plus, 100_plus, bulk; body { "amountMinor": 250000 }. Positive exact minor units, atomic per-tier upsert, current actor tracked.

Quantities are metadata here, not an order calculation. Later B2B order pricing must evaluate the count for the same product ID only, and bulk must be explicitly authorized/selected. There is no automatic discount calculation, threshold for bulk, or requirement that all tiers be configured. This step does not enforce cross-tier price ordering or introduce customer-specific quote logic. The future public API must use only the retail pricing projection; no B2B data may be exposed. Nothing is exposed anonymously today.

## Step 1.1b — Angular product interface

- Product Details shows configured selling prices and missing-price states for admin/employee roles only. Edit Product shows an independent pricing editor, with one Save price action per row and positive exact decimal validation. Other roles do not load or display these endpoints.
- Retail and B2B sections are clearly separated; the bulk row has no quantity threshold. Each edit uses only its own SKU/list/tier endpoint; the legacy product form remains independent.
- Newly created products must be saved first to obtain their product ID, then prices can be configured from Edit Product. Clearing a configured price is not supported by the current API. The price editor does not implement order pricing or public store publication.
- Supplier unit cost keeps its procurement currency; the existing legacy single-piece and bulk price labels display EGP as confirmed. Products List uses EGP as the source currency for those legacy fields; it does not fetch individual commerce prices.
- UI tests use mocked HTTP and exercise exact minor-unit conversion, endpoint separation, per-tier save, error/retry, permissions, and SKU changes.

## Migration and verification

The migration uses automatic file discovery in the current app. Do not start the feature-branch API against production: AppModule has migrationsRun enabled. Revert the B2B migration before the retail migration. Each migration refuses rollback if its price records exist; otherwise export and approve a rollback strategy first.

Run in the local repository, on the feature branch:
```powershell
cd D:\Ahmed\project\kora-world
git fetch origin
git switch --track origin/feature/commerce-product-catalog # first checkout only
git pull --ff-only
cd api
npm ci
npm run build
npm test -- --runInBand
```

Optional real PostgreSQL rehearsal: use a disposable local PostgreSQL database named kora_test, with explicit DATABASE_HOST (loopback only), DATABASE_PORT, DATABASE_NAME=kora_test, DATABASE_USER and DATABASE_PASSWORD provided privately in the shell. The test checks current_database(), creates a random isolated schema in a transaction, exercises both new migrations and constraints, and rolls it back. It does not import environment files or run the other migrations.
```powershell
$env:COMMERCE_PRICING_INTEGRATION_TEST = '1'
npm test -- --runInBand commerce-pricing.integration.spec.ts
Remove-Item Env:COMMERCE_PRICING_INTEGRATION_TEST
```

This rehearsal uses minimal fixture tables mirroring the legacy product keys and money columns. Full regression against a migrated disposable ERP database and manual browser verification remain required for Step 1.1 acceptance. No production migration, deployment or merge is authorized.
