# S7 — Shipping updates and customer tracking
The existing Online Orders shipping actions remain the authority for stock,
payment, returns and COD settlement. S7 adds a manual **Out for delivery**
action available after dispatch. Confirm only after the courier reports it;
a delivery/failure can still be recorded directly after dispatch. No courier
API or automatic courier status synchronization is enabled.

## Release and activation
1. Deploy KORA World with the migration, leaving the new flag false; existing
   S6 credentials and existing tracking links remain valid.
2. Deploy the website S7 update. Verify /shop, checkout and /order, including
   the existing private email recovery link.
3. When ready, add to the private VPS production .env:
   ```dotenv
   COMMERCE_SHIPPING_EMAIL_ENABLED=true
   ```
   Keep existing S6 configuration (both S6 flags true, verified sender,
   existing Brevo API key, authorized VPS IP, link rewriting disabled).
   Recreate the API container using the existing Compose deployment.
4. Create controlled COD orders in EN and AR. Pack, wait for the email,
   dispatch with a fixture courier and tracking number, wait for the email,
   mark out for delivery, then delivered. Verify timeline and email links
   in another browser. Use separate test orders for failure, cancellation
   and return. Test order without email, disabled flag and direct delivery
   after dispatch. Confirm COD settlement still requires delivery.

## Eligibility and delivery
For guest orders that have an S6 confirmation-email record, each real
shipping transition inserts an idempotent email job atomically with the
order. No jobs are backfilled. Orders without email or without an S6 email
record do not receive shipping emails. Enabled S7 and S6 flags are required
to queue; both plus valid Brevo configuration are required to send.
Queued outdated or expired milestones are cancelled instead of sending
stale emails (an already in-flight request cannot be recalled).
Each event has a separate durable claim, at most four attempts for explicit
rate limiting, and independent random read-only tracking credential hashed
in the database. Its expiry is the original guest tracking expiry. Existing
confirmation links are not rotated. Payment actions cannot use these links.
The emails use customer checkout language, no address/phone/internal
failure or inspection notes. Return and cancellation do not promise a refund.
The worker uses the S6 provider configuration and shared send function.
The ERP displays accepted / failed / review / superseded and attempts.
Accepted means Brevo accepted, not inbox delivery. Review ambiguous outcomes
manually in Brevo; no automatic ambiguous retries or resend UI. Turning off
S7 pauses the worker and prevents new jobs; old valid links remain usable.
Existing S6 confirmation emails remain independently enabled.

## Courier integration boundary
Manual courier name and tracking number, stock issue, returns and COD
settlement are already supported. Actual Bosta or other courier booking,
labels, pickups, signed webhooks and automatic reconciliation are deferred
until a provider and credentials are selected; do not make real carrier
requests as part of testing S7.
