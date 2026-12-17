# Phase 2.6 — commerce payments foundation and Paymob test checkout

## Operational behavior
- Existing staff verified capture/refund flows remain available and write an immutable-by-application ledger in the same order transaction. Existing references are backfilled with source legacy and the available historic timestamp (no invented actor). Payment amounts are the frozen full EGP order total including shipping. No partial payments/refunds.
- COD collection and courier settlement are separate. Admin records gross, fee, net and external settlement reference once per order; gross must match verified collection, net = gross - fee. A statement reference may be shared across multiple orders; split settlements, adjustments and bank/accounting journals are not implemented. Existing refunded COD orders can still receive settlement of prior collections, if independently verified. Refund recording is independent of settlement.
- Paymob hosted test checkout is opt-in and hard disabled when NODE_ENV=production, or if credentials are not test credentials. Do not enable on a database with real orders. No live payments, real refunds or card data handled by this branch.
- Staff-only initiation creates one durable attempt per order before calling Paymob. A checkout URL is returned once and never persisted; copy/open it immediately. On uncertain creation, do not retry automatically: review the provider dashboard. No new checkout or manual payment on an order with an existing attempt. Do not create a replacement order until confirming no customer funds were taken. This is intentionally conservative pending retry/reconciliation tooling.
- Signed transaction callbacks use Paymob HMAC SHA-512 and the signed Paymob order ID, exact amount/currency and configured integration ID. Only immediate standalone capture while reservation is live marks order paid and confirms stock in one transaction. Duplicate signatures and successful reference replay do not double-confirm. Declines do not release reservations ahead of expiry. Late, mismatched, duplicate-payment or unsupported transactions enter review; no automatic warehouse change. Review blocks packing/dispatch and requires operational investigation; a separate admin review resolution workflow is still needed. Unknown provider order returns 404 for retry; provider dashboard must be checked if the attempt creation response was lost. Browser redirects never verify payment.
- Gateway refunds, voids, authorization/capture, disputes, partial payments/refunds, retry/reissue and live enablement are deferred. Staff can record an externally verified full refund only using existing eligible order flows; unresolved/late charges require provider-dashboard reconciliation and refund outside the order workflow. No automatic money movement or accounting journals.

## Isolated test setup (not production)
Use an isolated test database and NODE_ENV=test or development. Environment variables:
- COMMERCE_PAYMOB_TEST_ENABLED=true
- PAYMOB_SECRET_KEY (test secret)
- PAYMOB_PUBLIC_KEY (test public key)
- PAYMOB_HMAC_SECRET
- PAYMOB_INTEGRATION_ID (test immediate-payment integration ID)
- PAYMOB_NOTIFICATION_URL (HTTPS reachable test API /commerce-payment-webhooks/paymob)
- PAYMOB_REDIRECTION_URL (HTTPS test result page)
Never commit values or share secret keys in chat. The notification and redirect URLs must be explicitly configured; return page is informational only. Admin can create test checkout on eligible prepaid orders with an email and at least 60 seconds remaining. Test only with provider-approved test cards. No credentials or live provider calls are included in CI.

References: https://developers.paymob.com/paymob-docs/developers/intention-apis/create-intention ; https://developers.paymob.com/paymob-docs/developers/webhook-callbacks-and-hmac/transaction-callbacks ; https://github.com/PaymobAccept/Paymob-AI-Integration-Skill/blob/main/skills/paymob-integration/references/hmac-verification.md

Before live operation: complete merchant sandbox end-to-end testing, review exception handling, implement provider refund verification and idempotent retry/settlement workflows, configure environment and secret storage, and receive explicit approval for production activation.
