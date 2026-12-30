# S16 — Customer accounts and order history

Separate customer identity from staff/ERP authentication. Guest checkout remains unchanged.
The migration creates customer, session, verification/reset challenge, login rate-limit,
saved address and order-ownership tables. Account passwords are scrypt hashes; secrets
are SHA-256 digests in the database. Sessions are host-only, HttpOnly, SameSite=Lax,
Secure in production and scoped to /api/storefront/v1/account in production
(/storefront/v1/account for the direct local API).
Registration verifies email before accepting a password; password resets revoke all
sessions. Verification links expire after 30 minutes and are single-use.
Brevo delivery is asynchronous and uncertain outcomes are not resent automatically.

## Enable only after both PRs are merged, CI passes and website is deployed

Keep COMMERCE_CUSTOMER_ACCOUNTS_ENABLED=false by default. Existing storefront,
Brevo and Turnstile environment values are reused:
- COMMERCE_STOREFRONT_ENABLED=true
- COMMERCE_CUSTOMER_ACCOUNTS_ENABLED=true
- COMMERCE_STOREFRONT_ORIGINS=https://korafc.com,https://www.korafc.com
- COMMERCE_CHECKOUT_TURNSTILE_SECRET and allowed hosts (existing checkout)
- COMMERCE_BREVO_API_KEY, COMMERCE_ORDER_EMAIL_SENDER=shop@korafc.com,
  COMMERCE_ORDER_EMAIL_ORIGIN=https://korafc.com,
  COMMERCE_ORDER_EMAIL_LINK_TRACKING_DISABLED=true
- Brevo link tracking must actually be disabled; authorize production VPS IP.

No new API key is required. Deploy backend/migration before website; recreate API
container after environment changes. The feature flag can be turned off without
deleting accounts or affecting guest checkout. Do not roll back migration after use.
Check existing privacy notice and retention practices before enabling; self-service
email change/account deletion are not included. Administrator may disable/reactivate
accounts; disabling revokes sessions. No B2B accounts or ERP staff access is granted.

## Verification

Register in English/Arabic, verify link once, sign out/in and reset password.
Test wrong/expired/replayed links, bad origin, failed login limits, guest checkout,
saved-address edit/delete and shipping-rate changes. Order linking requires both
verified matching order email and a valid original/recovery credential. Do not link
orders by email alone. Already linked orders remain accessible after guest token
expiry. No historical bulk linking. Order history is read-only except existing return
requests via the authenticated account. For a signed-in checkout, the website attempts
linking after confirmed order creation; if the request fails, link manually from Account
while the private order credential is available. Use a second account to verify isolation.
Staff directory is under E-commerce > Customers; admin can disable accounts.
