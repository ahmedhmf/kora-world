# Commerce Phase 1 — Step 1.2: product groups and variants

A group is an internal product family, separate from the existing Product SKU. The migration creates product_groups and product_group_variants without modifying products, stock, price or historical sales rows or seeding catalog data. Standalone products remain valid. Group names are internal, unique after case and whitespace normalization. Product category and collection remain on the existing SKU; grouping does not modify them or require a category migration.

Membership uses product_id as its primary key and a group foreign key. Each SKU can belong to only one group. Optional shopper-facing size and color labels belong to the association, not the physical product. Size defaults to the existing Product.size on initial attach when omitted; the UI prepopulates this value. The optional label is a separate editable snapshot, so subsequent changes to ERP size do not silently alter shopper options. Actual product size and category remain visible to staff. Within a group a normalized size/color combination must be unique (case-insensitive, collapsed whitespace, null treated as empty). One variant with both options missing is allowed; option combinations in other groups are independent. No barcode invention or barcode migration.

Authenticated admin/employee-only endpoints:
- GET /product-groups — summary and variant count
- GET /product-groups/candidates — allowlisted active SKU picker, including current membership
- GET /product-groups/for-product/:productId — membership or null
- GET /product-groups/:groupId — group details and SKU/article number, active status, ERP size and options
- POST /product-groups — { name }
- PUT /product-groups/:groupId — { name }
- PUT /product-groups/:groupId/variants/:productId — { expectedGroupId, sizeLabel?, colorLabel? }. null expectedGroupId means attach standalone; current group ID means edit or explicitly move. A stale membership returns conflict. Existing labels are kept when omitted on edit/move. Inactive SKU cannot be attached/edited but can be detached.
- DELETE /product-groups/:groupId/variants/:productId — removes only association; rejects stale group.

Variant updates lock the SKU row and use an atomic upsert. Moving requires explicit confirmation in the UI and expected source group on the API. Detach never deletes the product. Group deletion is not exposed; empty groups can be prepared. No anonymous API or listing publication. No group category restrictions are enforced; employees choose coherent model families.

UI: Product Catalog > Product Groups. Create/rename model, select group, search active product SKU by name/article/group, attach/move, edit variant options, detach, open original product details. Product Details displays group membership or standalone status. All pricing continues to be managed per existing SKU.

CI: NestJS unit tests, PostgreSQL migration rehearsal in isolated schema (both pricing migrations, group migration, minimal product and warehouse stock fixtures), Angular production build and targeted UI tests. Full migrated ERP database and manual browser regressions remain separate and must precede deployment.

Rollback: refuses to drop the group tables when groups exist. No production migrations or deploy without explicit approval.
