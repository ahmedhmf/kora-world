# Commerce Phase 1 — release gate (Step 1.5)

## Scope and integration
- Latest-main snapshot `56d0310637f3920c3ebd9d928bb8dd6d34523971` includes the dashboard, removed sourcing/tech-pack features, account/supplier changes and unified design shell. Integrate into the commerce feature branch only; do not merge PR #21 or deploy.
- Commerce migrations are unreleased and renumbered to `1797552000003`–`1797552000007`, after main's latest migration. No already-applied main migrations changed. **Stop if any earlier commerce migration names have already been applied in a target database**; do not rerun or edit migration history blindly.
- Keep existing products, SKU IDs, supplier values, legacy prices, warehouse and financial records; no automatic price/content/image backfill.

## Verification
- Fresh isolated PostgreSQL 16.16: full migration history ran successfully; second run reported no pending migrations; all three commerce integration fixtures passed. This uses synthetic data only.
- CI runs full API unit tests, full Angular build + regression suite, real database rehearsal and Nest HTTP e2e tests. Final status must be checked at PR head.
- Manual staff smoke: as admin/employee open Product Catalog, set tax-inclusive EGP retail and 50+/100+/manual bulk independently, create/edit group and select variants, open Store Listing, enter EN/AR content, save/reload draft, select active priced variants, upload JPEG/PNG/WebP, reorder media, set primary/alt, approve as admin, publish, preview each language, archive/return to draft. Verify non-staff cannot access commerce resources. Check desktop/mobile, errors and stale revision conflicts.

## Deployment prerequisites (owner approval required)
- Verify target database name, host, current migration history and exact checked-out SHA; check earlier commerce migration names are absent. Test on a staging clone with sanitized or synthetic data; never send a production dump to the chat.
- Take a timestamped verified database + uploads backup before release. Catalog media is included in PostgreSQL; validate restore to a separate disposable instance and confirm images, price/listing data and existing ERP records. If restore cannot be verified, do not deploy.
- Check storage headroom (up to 48 MiB encoded data/listing plus DB overhead); monitor backup growth and retention. Keep marketing masters separately. Ensure host reverse proxy permits the 8 MiB multipart image upload, e.g. 10m for catalog upload route. Verify actual active VPS config with nginx -t before reload, only on approved release.
- Public storefront and anonymous image endpoints are intentionally not exposed; general legacy attachment public endpoint needs its separate security review before launch.
- Confirm production deployment workflow remains manually gated. Rollback: do not run destructive migrations down against real configured catalog data. If application rollback is needed, retain additive schema or restore the verified pre-release backup according to the agreed recovery plan, including any intervening transactions.
- Obtain explicit owner approval for merge and then production deployment. Phase 2 inventory/reservations is out of scope.
