# Storefront S5 — COD readiness and guest Paymob sandbox

## Release boundary

This change is **not live card-payment activation**. The production Compose file forwards the previously missing checkout/Turnstile settings, defaulting checkout to off, and explicitly disables both Paymob flags. No existing environment, database, gateway account or deployment has been changed. Deploy the ERP first after review, then the storefront (older storefronts ignore the added response fields).

### COD readiness
1. Confirm public catalog, released Egypt EGP retail prices, actual online allocations and active shipping rates/free-delivery thresholds in KORA World.
2. On the VPS, configure `COMMERCE_STOREFRONT_ENABLED=true`, exact storefront origins, `COMMERCE_CHECKOUT_ENABLED=true` only after approval, `COMMERCE_CHECKOUT_TURNSTILE_SECRET` and approved host names. Match the separate checkout site key in Hostinger's existing private `turnstile-keys.php` (`checkout_site_key`). Never put a secret in the website or repository.
3. On staging, verify stock, order creation with exact price/shipping, one order per submitted token, auto-confirmed COD, packing/dispatch/delivery, COD collection and courier settlement. Review rate limits, customer support, privacy and fulfillment operations before real orders.

### Isolated Paymob sandbox
Use a dedicated nonproduction database with synthetic customers and stock only. Set both checkout flags, both Paymob test flags, test secret and public keys, HMAC secret, test immediate-capture integration ID, and HTTPS endpoints:
- `PAYMOB_NOTIFICATION_URL=https://<test-api-host>/api/commerce-payment-webhooks/paymob` (omit /api if the test reverse proxy does not use it).
- `PAYMOB_REDIRECTION_URL=https://<test-shop-host>/payment-return.php` (must be on the checkout Turnstile allowed host list).
- CORS origins, hostname allowlist, separate test Turnstile widget and website API configuration must match the test deployment. The test website must serve PHP and its own canonical hostname, not redirect to production. Real production KORA hosts are rejected by the guest payment configuration.
- Do not use production credentials, real customer data or real cards. Do not log request authorization, bodies, provider query strings or returned secrets at the application/proxy layer.

GET /storefront/v1/checkout/governorates advertises paymentMethods. POST /storefront/v1/checkout/payment takes the existing opaque bearer token, derives the order server-side, and returns a hosted test URL once. No new public order ID, card entry or client-provided amount. Tracking adds paymentAttemptStatus and paymentStartAvailable. The return route is informational; the storefront reads the verified ERP order.

### Verification and operational exceptions
Run sandbox scenarios: happy path and signed callback replay; declined test card; forged signature; mismatch amount/currency; lost intention response; expired hold and late capture; reload/return before webhook; no second payment on uncertain or declined attempt; full manual refund and COD settlement.
The existing provider validates signed transaction data, and the ledger/reservation transition is atomic. Unknown/late/mismatched payment requires staff review. The payments queue also includes creating, checkout_ready and declined attempts, even if the order has expired. Compare amount, currency, provider order ID, transaction ID and settlement records in the Paymob dashboard. Do not pack/dispatch an unverified order, create another payment intention, or make a replacement order until absence of funds is independently verified. Staff can record eligible externally verified full refunds, not initiate gateway refunds from KORA World. An ambiguous/late charge may require dashboard refund and separate investigation; automated review resolution, retry/reissue, partial refunds, gateway refund APIs and settlement import are separate future work. No live Paymob activation until sandbox verification and approval.
