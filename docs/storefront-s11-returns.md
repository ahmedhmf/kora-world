# S11 — Returns, exchanges and verified refunds

Builds on S10, independently of S9. Deploy the KORA World migration and API before the website. Public requests default to disabled. Do not enable until a return policy, support process and evidence-retention procedure are agreed.

## Configuration

- E-commerce → Returns & exchanges → Settings (administrator): enable guest requests and optionally set a 1–90 day window from recorded delivery. An empty window has no extra cutoff, but the existing private tracking credential still expires. Staff can create a case outside the self-service window.
- Optional: set `COMMERCE_RETURN_EMAIL_ENABLED=true` on KORA World and restart the API using the existing S6 Brevo configuration. No new key is required. Existing private order links can create support cases but do not grant any financial or staff permissions.
- Customer requests are only available for delivered orders. Failed delivery/return-to-sender continues through the existing shipment workflow. Once a non-rejected case exists, legacy full return and refund actions are blocked for that order.

## Operations

1. Review the selected quantities, reason and optional evidence. Approve or reject; add an internal note and optionally a customer-facing message.
2. On physical receipt, inspect all approved quantities in the case. Classify them as saleable, damaged or discarded. Only saleable items are restored to original active locations as unallocated stock; decide online allocation separately. Damaged/discarded quantities appear in the disposition register, not available stock. Split returns into distinct cases if they arrive separately.
3. Administrator: verify the actual external refund (or verify no payment was collected), choose the shipping refund if applicable and record its reference. The amount is computed from the original discounted merchandise snapshot; a case cannot refund more than the original collection or repeat an earlier refund. Partial refunds preserve the paid state and ledger history; fully refunded orders become refunded.
4. For exchanges, create a separate confirmed replacement order for the same customer, then link it. Review the difference in value. The original refund and replacement payment are independent, with no automatic credit offset.

## Safety and limitations

- No courier return-label integration, provider refund initiation, automatic exchange settlement, or accounting journal/write-off posting. The recorded refund must be independently verified against the actual transfer.
- Evidence is private, resized and re-encoded in the database with a maximum of two photos per case. Determine retention/deletion policy before enabling; no automatic purge is implemented. Do not request identity documents.
- Affiliates with any recorded order refund are excluded from earned totals conservatively; review already-paid commissions manually. No automatic prorated reversal.
- Migration rollback is blocked once cases or settings changes exist. Back up before deployment.
- Return notifications use the existing private order link and Brevo. Superseded queued events are skipped; uncertain delivery requires provider-log review.
- Unit suites and builds can be run locally; the guarded PostgreSQL E2E fixture covers partial and cumulative refund, stock disposition, idempotency, and role checks. Run it against a disposable migrated test DB before enabling; never use production data.

## Acceptance checks

Delivered guest COD order → request partial quantity → try exceeding ordered units → approve → inspect saleable and damaged stock → verify stock allocation → record verified refund → reject duplicate/stale action → inspect remaining quantity and verify total refund. Repeat using a discounted order, an exchange, and unpaid COD. Verify English/Arabic private tracking links, privacy of photos, staff permissions and optional Brevo delivery.
