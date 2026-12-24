// Canonical M9 earned-order rule. Aliases: commerce_orders o, commerce_shipments s.
// Keep marketing reporting consistent for unpaid COD, failed/returned/refunded orders.
export const earnedAffiliateCondition = "o.payment_status='paid' AND o.state='fulfilled' AND s.status='delivered' AND EXISTS(SELECT 1 FROM commerce_payment_transactions t WHERE t.order_id=o.id AND t.kind='capture' AND t.amount_minor=o.total_minor) AND NOT EXISTS(SELECT 1 FROM commerce_payment_transactions f WHERE f.order_id=o.id AND f.kind='refund')";
