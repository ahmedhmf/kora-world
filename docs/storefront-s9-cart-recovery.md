# S9 — opt-in saved-cart recovery
Deploy the KORA World migration/API first, with the feature disabled. Deploy the website and verify the private recovery routes, then enable on an approved environment.

Existing S6 Brevo sender, API key, HTTPS origin and disabled tracking configuration are reused. In the VPS server-side .env:
```dotenv
COMMERCE_CART_RECOVERY_ENABLED=false
COMMERCE_CART_RECOVERY_SECRET=<stable random secret>
```
Generate the secret with `openssl rand -hex 32`. Keep it server-side and backed up securely; do not rotate casually because email suppression hashes depend on it. Configure `COMMERCE_CART_RECOVERY_ENABLED=true` only after rollout and privacy review, and recreate the API container using the existing pipeline. The backend requires checkout and storefront enabled plus valid S6 email settings. No new Brevo API key is required. Never add keys to Hostinger website files.

## Operation
One explicitly requested reminder is queued two hours after consent, expires seven days after consent, and is limited to one per email in seven days. No automatic capture of checkout email, no mailing list signup, no stock reservation, no automatic discount. Turnstile verification is separate from checkout; request limits and keyed email deduplication apply. The customer can explicitly stop future reminders; tokens are hashed in the database, and no contact or pricing data is returned by recovery. A matching order by email or credential suppresses a pending send. Once a send has already reached the provider it cannot be recalled. Orders placed using different email/device with no shared credential cannot be matched. Email ownership is not separately confirmed, so a mistyped address is possible; review consent and local requirements before enabling.

The worker checks current catalog availability and stock, claims queued work atomically, and retries known 429 responses only (up to four attempts). Ambiguous delivery requires review in Brevo; no automatic retry. Email address is removed after accepted/failed/uncertain send or cancellation; cart IDs retained until expiry or conversion/opt-out. Hourly cleanup removes expired contact/cart data, and removes reminder records after 90 days. Suppression HMAC remains to respect opt-outs; keep the secret stable. Existing links remain usable until expiry even if disabled; disabling stops new requests and sends. Queued work may resume if re-enabled within validity.

KORA World → E-commerce → Cart Recovery shows aggregate counts and paid/delivered link-attributed revenue. No contact data displayed. Provider acceptance is not delivery; link attribution is not proof of incremental revenue. 

## Acceptance
Use only test recipient addresses in a controlled environment with Brevo access. Request opt-in in each language, check one queued row, verify duplicate suppression, wait two hours (or adjust **only a test row** send_after in an isolated test database), verify provider acceptance, private restore with current prices and stock, and place a test order. Verify link attribution, order-before-send suppression, sold-out cancellation, opt-out before sending, invalid/expired links, no consent/no send, and feature disabled. Use actual PostgreSQL migration/API integration and controlled Brevo smoke test before production enablement. The migration cannot be rolled back after consent/opt-out records exist.
