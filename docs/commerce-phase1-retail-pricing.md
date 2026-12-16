# Commerce Phase 1 — Step 1.1a: separate retail pricing

## Confirmed decisions (16 December 2026)

- Egypt retail prices are tax-inclusive. No tax rate or tax calculation is assumed.
- One active Egypt EGP consumer price list initially.
- Legacy onePcPrice and bulkPrice are EGP according to Ahmed; keep both unchanged, along with all other legacy fields. No backfill or FX conversion.
- Existing product IDs remain SKU identifiers. No change to product, stock, purchase, consignment, or supplier API contracts.

## Schema and API

The additive migration creates `price_lists` and `product_prices`, seeding only the Egypt list. Each SKU/list pair has one current price, enforced by a composite primary key. Foreign keys restrict deletion of referenced products and lists. Actor IDs become null if users are deleted. Timestamps record creation and most recent update; full price history is deferred.

Prices are positive integer minor units, with the list's explicit currency and minor-unit exponent. For EGP, 3,199.00 EGP is 319900 minor units. The signed 32-bit upper limit permits 21,474,836.47 EGP; fractional minor units, zero, negative and out-of-range amounts are rejected without rounding. The schema supports additional lists, currencies, and 0–3 decimal currency scales; list management is not exposed yet. Future list configuration must validate ISO currency codes and their standard minor-unit exponent.

Authenticated endpoints (admin and employee only; accountants and suppliers denied):
- GET /products/:productId/retail-prices — includes active retail lists even if no price exists (amountMinor is null).
- PUT /products/:productId/retail-prices/:priceListId — body { "amountMinor": 319900 }; currency is derived from the list, not accepted from clients. The atomic upsert replaces the current price, not creates a duplicate. Missing/inactive lists and missing/inactive products cannot be priced.

Price readiness indicates only an active SKU, positive configured price and confirmed tax treatment; it is not publication readiness. Nothing is exposed anonymously. Legacy public attachment route is unchanged and remains a separate pre-launch security concern.

## Migration and verification

The migration uses automatic file discovery in the current app. Do not start the feature-branch API against production: AppModule has migrationsRun enabled. Reverting the migration is permitted only when no product prices exist; otherwise export and approve a rollback strategy first.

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

Optional real PostgreSQL rehearsal: use a disposable local PostgreSQL database named kora_test, with explicit DATABASE_HOST (loopback only), DATABASE_PORT, DATABASE_NAME=kora_test, DATABASE_USER and DATABASE_PASSWORD provided privately in the shell. The test checks current_database(), creates a random isolated schema in a transaction, exercises the new migration and constraints, and rolls it back. It does not import environment files or run the other migrations.
```powershell
$env:COMMERCE_PRICING_INTEGRATION_TEST = '1'
npm test -- --runInBand commerce-pricing.integration.spec.ts
Remove-Item Env:COMMERCE_PRICING_INTEGRATION_TEST
```

This rehearsal uses minimal fixture tables mirroring the legacy product keys and money columns. Full regression against a migrated disposable ERP database and Angular UI work remain required for Step 1.1 acceptance. No production migration, deployment or merge is authorized.
