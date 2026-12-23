# S6 — Guest confirmation emails and private order recovery

New guest orders with an email address enqueue a durable confirmation job in
the order transaction when enabled. COD orders qualify when confirmed;
prepaid orders qualify only after verified payment and confirmation.
The email uses the saved order snapshot and checkout locale. The order can
be created even when Brevo is down. No historical orders are backfilled.

## Release in this order

1. Review and deploy the matching kora-website S6 change first. Verify
   https://korafc.com/track-order.html is available without third-party scripts.
2. Deploy KORA World with the migration and email sending disabled.
3. In Brevo, verify the sender/domain and create a transactional API key.
   Configure domain authentication per Brevo's instructions. Disable link
   tracking/rewriting for transactional messages (and preferably open tracking).
4. Store the following in the VPS's private production environment file,
   never in Git, Hostinger website files or browser code.

```dotenv
COMMERCE_ORDER_EMAIL_ENABLED=false
COMMERCE_BREVO_API_KEY=<private Brevo API key>
COMMERCE_ORDER_EMAIL_SENDER=<verified KORA sender address>
COMMERCE_ORDER_EMAIL_ORIGIN=https://korafc.com
COMMERCE_ORDER_EMAIL_LINK_TRACKING_DISABLED=false
```

5. Confirm link tracking is disabled on Brevo before setting
   COMMERCE_ORDER_EMAIL_LINK_TRACKING_DISABLED=true. Set
   COMMERCE_ORDER_EMAIL_ENABLED=true only when ready for new orders.
   Recreate the API container with the updated environment.
6. Make synthetic COD test orders in both languages with an inbox you control.
   Verify the original email link is not rewritten, the numbers and locale
   match, the link opens a fresh browser session, and no contact details or
   payment actions are exposed. A malformed or expired link must fail.
   Verify an order without email still succeeds and creates no email job.
   Test prepaid only with the separately approved payment sandbox.

## Delivery and privacy

ERP Online Orders shows queued/sending/sent/failed/review/cancelled and attempts.
Sent means accepted by Brevo, not delivered to the inbox. Only an explicit
rate-limit rejection is retried, after five minutes, at most four attempts.
Other explicit rejections fail. Timeouts, uncertain responses and stale
claims need manual review in Brevo; no automatic resend avoids duplicates.
There is no resend UI or delivery/bounce webhook in S6.

The private link is a high-entropy read-only bearer credential. Only its
SHA-256 hash is stored. The fragment is stripped before navigation and the
API receives it in an Authorization header; it expires with the original
guest tracking period (90 days). Anyone possessing the link can view the
order summary and delivery status, so do not forward it. The confirmation
email and public tracking omit customer contact details and street address.
Brevo necessarily receives the email content and destination; do not enable
link rewriting or log authorization headers. Original checkout credentials
are not shared with Brevo. Recovery cannot initiate payment or mutate orders.

Turning off the feature prevents new email jobs and pauses the worker.
Previously sent links remain functional until expiry, subject to the existing
storefront/checkout availability flags.
