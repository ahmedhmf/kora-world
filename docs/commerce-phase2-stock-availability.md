# Commerce Phase 2 — Step 2.1: Stock availability

## Scope
Read-only internal endpoint `GET /warehouses/products/:productId/availability` and a SKU-specific panel on Product Details. It uses existing warehouse and event tables and the existing reservation peak function. No new migration, stock movement, price change, or public endpoints. Access follows existing warehouse authorization: administrators, employees, and accountants with warehouseView permission; suppliers and unauthenticated callers are denied.

## Calculation
Read the product and warehouse snapshot using REPEATABLE READ; report the snapshot timestamp.
For each location holding this SKU:
- Physical = existing warehouse_stock.quantity; separate product IDs are never combined.
- Eligible = active SKU, active warehouse, active location.
- Excluded = physical quantity for ineligible locations.
- For eligible locations, peak = warehouse_reserved_peak(location, product, NULL, NOW(), infinity, NULL); maximum simultaneous active future event reservations, not the sum of all future event quantities.
- Event-protected = min(physical, peak).
- Available = max(physical - peak, 0), calculated per location.
- Event shortfall = max(peak - physical, 0), calculated per location (an inconsistency to review, not negative availability).
- Ineligible locations have zero availability and are not double-counted as event-protected.

Sum location quantities by warehouse, and warehouses to SKU totals. Include active warehouses with zero balances and inactive warehouses with existing stock rows. Physical = available + event-protected + excluded. Dispatched event quantities and warehouse deliveries already reflected in physical stock are not subtracted again. Customer/consignment balances and inbound purchase orders are not warehouse stock.

## Boundaries
This is available warehouse stock **before sales-channel allocation**, not an e-commerce sellable guarantee. Do not expose this endpoint publicly or use it for checkout authorization. Draft B2B deliveries, channel allocations, safety buffers and checkout reservations are not yet deducted. Existing warehouse movements and protections remain unchanged. Future steps must atomically coordinate reservations and actual stock mutations with all existing warehouse writers; a read-only snapshot cannot prevent concurrent sales.

## Verification
- PostgreSQL fixture uses actual migrated tables; verifies separate SKUs, active/inactive storage, nonoverlapping and overlapping event peaks, past/cancelled/dispatched commitments, inconsistent reservation shortfall, no-stock and inactive SKU, read-only snapshot.
- HTTP contract internal authentication, warehouse-view authorization, validation and SKU forwarding.
- Angular panel load, refresh/error and request cancellation when changing SKU.
- No merge or deployment without approval.
