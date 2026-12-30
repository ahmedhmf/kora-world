# S13 — Customer support management

S13 builds on S16 customer accounts. Public guest support and authenticated account
support are separate. Guest ticket creation requires Turnstile, and Brevo sends a
private email link. The visitor must explicitly confirm that link before the ticket
is open and staff can send customer replies. The link is a high-entropy bearer
credential (only its hash is stored), expires after 90 days and is reusable to
access just that ticket. Account users use their existing HttpOnly customer
session and can see only their own tickets. The existing guest checkout is unchanged.

## Staff workflow

E-commerce > Customer support: search by reference, name, email or subject;
filter by status, priority, category; assign admin/employee; reply to customers or
record internal notes; review activity and email status. Replies and status changes
queue generic localized notices, not message content. First response time begins
at email verification and ends at the first public staff reply; resolution time
is measured to the current resolution/closure; dashboard averages use completed
events in the preceding 30 days. Reopened requests lose their current resolution
timestamp. Assignment and updates use optimistic revisions and events are recorded.
Pending guest requests permit only assignment, priority and staff notes until
verified. Failed/uncertain verification sends can be manually requeued after 15 min
(maximum three verification sends per ticket); a replacement link invalidates the
previous link when dispatched. No automatic resend on uncertain provider outcomes.
Staff can open a localized WhatsApp draft when a verified ticket has an Egyptian
mobile; they send manually and record external exchanges as internal notes.
No WhatsApp API integration or automatic sending.

Order / shipment / return context is displayed from ERP records. Account linking
requires ownership via S16; guest linking requires an unexpired private checkout or
recovery credential and matching email. Numeric order IDs alone never grant access.
Warranty/manufacturing defect tickets are triage requests, not automatic approvals,
refunds, replacements, or stock changes. Photo evidence for returns remains in S11;
S13 is text-based, and separate warranty attachment upload is not implemented.

## Rollout

Migration 1797900008000 is additive and refuses a rollback if tickets exist.
Merge and deploy backend/migration first, then website. Keep
COMMERCE_SUPPORT_ENABLED=false until both are deployed and tested. Enable with:
- COMMERCE_SUPPORT_ENABLED=true
- COMMERCE_STOREFRONT_ENABLED=true
- COMMERCE_CUSTOMER_ACCOUNTS_ENABLED=true (optional for guest support, required for account support)
- Existing COMMERCE_BREVO_API_KEY, COMMERCE_ORDER_EMAIL_SENDER=shop@korafc.com,
  COMMERCE_ORDER_EMAIL_ORIGIN=https://korafc.com,
  COMMERCE_ORDER_EMAIL_LINK_TRACKING_DISABLED=true; actual Brevo click tracking must be disabled.
- Existing COMMERCE_CHECKOUT_TURNSTILE_SECRET and allowed hosts, origin allowlist.
No new provider keys. Restart/recreate the API container after configuration.
The staff inbox remains available if the flag is turned off, but customer access
and email dispatch are paused. Confirm privacy notice, access roles, retention and
support operating procedures before enabling. Never ask customers for card data,
passwords, or sensitive identifiers. Manual company replies must not expose internal data.

## Acceptance checks

Test signed-in and guest creation, guest email confirmation and re-opening an email
link, expired link denial, two customer identities, linked order and return ownership,
staff unauthorized denial, private-note exclusion, priority and assignment, status
change and public response, reopening, stale revision, email queue status and
manual resend cooldown, WhatsApp manual draft, and dashboard. Confirm actual Brevo
delivery and Hostinger /support and /support-link.html after deployment, in EN and AR.
