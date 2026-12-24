import { BadRequestException, Injectable } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { WarehouseService } from '../warehouse/warehouse.service';
import { CommerceListingsService } from '../commerce-listings/commerce-listings.service';

const PAGE_SIZE = 25;
export type WorkspacePage = { offset: number; search: string; filter: string };
export function parseWorkspacePage(raw: Record<string,unknown>, filters: string[]): WorkspacePage {
  const offset = raw.offset ?? '0', search = raw.search ?? '', filter = raw.filter ?? '';
  if (Object.keys(raw).some(k => !['offset','search','filter'].includes(k)) ||
      typeof offset !== 'string' || !/^\d{1,6}$/.test(offset) ||
      typeof search !== 'string' || search.length > 100 ||
      typeof filter !== 'string' || (filter !== '' && !filters.includes(filter))) {
    throw new BadRequestException('Invalid workspace page filters');
  }
  return { offset: Number(offset), search: search.trim(), filter };
}

// Reuse the canonical warehouse calculation for sellable stock. Online scope includes
// active SKUs with an allocation, a live hold, or a published listing selection.
const inventoryCte = `
  WITH active_skus AS (
    SELECT p.id,p.name,p.article_number AS "articleNumber",p.size,
      v.color_label AS color,COALESCE(plan.online,0) AS allocated,
      COALESCE(holds.held,0) AS held,
      EXISTS(SELECT 1 FROM store_listing_variants sv JOIN store_listings sl ON sl.id=sv.listing_id
        WHERE sv.product_id=p.id AND sl.market_code='EG' AND sl.state='published') AS listed
    FROM products p
    LEFT JOIN product_group_variants v ON v.product_id=p.id
    LEFT JOIN LATERAL (SELECT online FROM commerce_channel_allocation_revisions
      WHERE product_id=p.id ORDER BY revision DESC LIMIT 1) plan ON TRUE
    LEFT JOIN LATERAL (SELECT SUM(l.quantity) AS held FROM commerce_stock_reservation_lines l
      JOIN commerce_stock_reservations r USING(reference) WHERE l.product_id=p.id AND
      (r.status='confirmed' OR (r.status='held' AND r.expires_at>statement_timestamp()))) holds ON TRUE
    WHERE p.is_active
  )`;
const onlineScope = '(allocated>0 OR held>0 OR listed)';
type InventoryRow = {id:number;name:string;articleNumber:string;size:string|null;color:string|null;allocated:number;held:string|number;listed:boolean};

@Injectable()
export class CommerceWorkspaceService {
  constructor(private readonly db:DataSource, private readonly warehouse:WarehouseService, private readonly listingService:CommerceListingsService) {}

  private async quantities(m:EntityManager, rows:InventoryRow[]) {
    const quantities = await this.warehouse.onlineStockQuantities(m, rows.map(r => r.id));
    return rows.map(r => ({ ...r, held:Number(r.held), available:quantities.get(r.id) ?? 0 }));
  }

  inventory(page:WorkspacePage) {
    return this.db.transaction('REPEATABLE READ', async m => {
      const rows: InventoryRow[] = await m.query(inventoryCte + `
        SELECT * FROM active_skus WHERE ($1='' OR strpos(lower(name||' '||"articleNumber"),lower($1))>0)
          AND ($2='all' OR ${onlineScope}) ORDER BY id LIMIT $3 OFFSET $4
      `,[page.search,page.filter,PAGE_SIZE+1,page.offset]);
      return {items:await this.quantities(m,rows.slice(0,PAGE_SIZE)),nextOffset:rows.length>PAGE_SIZE?page.offset+PAGE_SIZE:null};
    });
  }

  listings(page:WorkspacePage) {
    return this.listingService.workspacePage(page.search,page.filter,page.offset,PAGE_SIZE);
  }

  overview() {
    return this.db.transaction('REPEATABLE READ', async m => {
      const [orders] = await m.query(`
        SELECT COUNT(*) FILTER (WHERE o.created_at>=statement_timestamp()-interval '30 days')::int AS "recentOrders",
          COUNT(*) FILTER (WHERE o.state='awaiting_payment' AND r.status='held' AND r.expires_at>statement_timestamp())::int AS "awaitingPayment",
          COUNT(*) FILTER (WHERE o.state='confirmed' AND (s.status IS NULL OR s.status='packed'))::int AS "awaitingDispatch",
          COUNT(*) FILTER (WHERE s.status IN ('dispatched','out_for_delivery'))::int AS "inTransit",
          COUNT(*) FILTER (WHERE s.status='failed')::int AS "failedDelivery",
          COUNT(*) FILTER (WHERE a.status='review')::int AS "paymentReview",
          COALESCE(SUM(o.total_minor) FILTER (WHERE o.payment_method='cod' AND o.payment_status='pending'
            AND o.state IN ('confirmed','fulfilled') AND COALESCE(s.status,'') NOT IN ('failed','returned','cancelled')),0) AS "codUncollectedMinor"
        FROM commerce_orders o JOIN commerce_stock_reservations r ON r.reference=o.reservation_reference
        LEFT JOIN commerce_shipments s ON s.order_id=o.id LEFT JOIN commerce_payment_attempts a ON a.order_id=o.id
      `);
      const [money] = await m.query(`
        SELECT COALESCE(SUM(t.amount_minor) FILTER (WHERE t.kind='capture' AND t.recorded_at>=statement_timestamp()-interval '30 days'),0) AS "capturedMinor",
          COALESCE(SUM(t.amount_minor) FILTER (WHERE t.kind='refund' AND t.recorded_at>=statement_timestamp()-interval '30 days'),0) AS "refundedMinor",
          COALESCE(SUM(t.amount_minor) FILTER (WHERE t.kind='capture' AND t.provider='cod' AND c.order_id IS NULL),0) AS "codUnsettledGrossMinor"
        FROM commerce_payment_transactions t LEFT JOIN commerce_cod_settlements c ON c.order_id=t.order_id
      `);
      const [catalog] = await m.query(`
        SELECT COUNT(*) FILTER (WHERE state='published')::int AS published,
          COUNT(*) FILTER (WHERE state='draft')::int AS drafts,
          COUNT(*) FILTER (WHERE state='archived')::int AS archived FROM store_listings WHERE market_code='EG'
      `);
      const rows:InventoryRow[] = await m.query(inventoryCte + ' SELECT * FROM active_skus WHERE '+onlineScope);
      const stock = await this.quantities(m,rows);
      return {
        orders:{...orders,codUncollectedMinor:Number(orders.codUncollectedMinor)},
        money:{capturedMinor:Number(money.capturedMinor),refundedMinor:Number(money.refundedMinor),
          codUnsettledGrossMinor:Number(money.codUnsettledGrossMinor)},
        catalog,
        inventory:{skus:stock.length,available:stock.reduce((n,r)=>n+r.available,0),held:stock.reduce((n,r)=>n+r.held,0),
          low:stock.filter(r=>r.available>0&&r.available<=5).length,out:stock.filter(r=>r.available===0).length},
        settings:{catalogEnabled:process.env.COMMERCE_STOREFRONT_ENABLED==='true',
          checkoutEnabled:process.env.COMMERCE_STOREFRONT_ENABLED==='true'&&process.env.COMMERCE_CHECKOUT_ENABLED==='true',
          turnstileConfigured:!!process.env.COMMERCE_CHECKOUT_TURNSTILE_SECRET}
      };
    });
  }
}
