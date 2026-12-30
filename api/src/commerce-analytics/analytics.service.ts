import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { WarehouseService } from '../warehouse/warehouse.service';
import { AnalyticsFilters, parseCostInput } from './analytics-policy';
import { buildAnalytics, OrderFact, LineFact, CaseFact, CaseLine, CashFact, StockFact, CostAssumptions } from './analytics-report';

// Inclusive Cairo order-created cohort; event-time payment ledger uses its own date filter.
const dimensions="($3::text='' OR o.payment_method=$3::text) AND ($4::text='' OR o.shipping_governorate=$4::text)";
const range=(field:string)=>field+">=($1::date::timestamp AT TIME ZONE 'Africa/Cairo') AND "+field+"<(($2::date+1)::timestamp AT TIME ZONE 'Africa/Cairo')";
const params=(f:AnalyticsFilters)=>[f.from,f.to,f.payment,f.governorate];
const MAX_ORDERS=25000,MAX_LINES=150000;
@Injectable()
export class CommerceAnalyticsService {
  constructor(private readonly db:DataSource,private readonly warehouse:WarehouseService){}
  async report(f:AnalyticsFilters,admin:boolean){
    return this.db.transaction('REPEATABLE READ',async m=>{
      const orders:OrderFact[]=await m.query(`SELECT o.id,to_char(o.created_at AT TIME ZONE 'Africa/Cairo','YYYY-MM-DD') AS day,
        o.state,s.status AS shipment,o.payment_method AS payment,o.shipping_governorate AS governorate,
        o.subtotal_minor AS subtotal,o.discount_minor AS discount,o.shipping_minor AS shipping,o.total_minor AS total,
        COALESCE(t.captured,0)::int AS captured,COALESCE(t.refunded,0)::int AS refunded,COALESCE(t.legacy_refund,0)::int AS "legacyRefund",
        c.gross_minor AS "settledGross",c.fee_minor AS "settlementFee",${admin?'b.actual_cost_minor':'NULL::int'} AS "actualShipping",s.restocked AS "legacyRestocked",
        (o.state='awaiting_payment' AND r.status='held' AND r.expires_at<=statement_timestamp()) AS expired,
        p.promotion_id AS "promoId",p.name AS "promoName",p.code AS "promoCode",p.shipping_discount_minor AS "shippingDiscount"
        FROM commerce_orders o JOIN commerce_stock_reservations r ON r.reference=o.reservation_reference
        LEFT JOIN commerce_shipments s ON s.order_id=o.id
        LEFT JOIN LATERAL (SELECT sum(amount_minor) FILTER(WHERE kind='capture') AS captured,sum(amount_minor) FILTER(WHERE kind='refund') AS refunded,
          sum(amount_minor) FILTER(WHERE kind='refund' AND return_case_id IS NULL) AS legacy_refund FROM commerce_payment_transactions WHERE order_id=o.id) t ON TRUE
        LEFT JOIN commerce_cod_settlements c ON c.order_id=o.id LEFT JOIN commerce_promotion_redemptions p ON p.order_id=o.id
        LEFT JOIN commerce_shipping_bookings b ON b.order_id=o.id AND b.status='handed_off'
        WHERE ${range('o.created_at')} AND ${dimensions} ORDER BY o.id DESC LIMIT ${MAX_ORDERS+1}`,params(f));
      if(orders.length>MAX_ORDERS)throw new BadRequestException('Too many orders for one report; narrow the date range');
      const ids=orders.map(o=>o.id);
      const lines:LineFact[]=ids.length?await m.query(`SELECT order_id AS "orderId",product_id AS "productId",product_name AS name,article_number AS article,size_label AS size,color_label AS color,quantity,line_total_minor AS gross
        FROM commerce_order_lines WHERE order_id=ANY($1::int[]) ORDER BY order_id DESC,product_id LIMIT ${MAX_LINES+1}`,[ids]):[];
      if(lines.length>MAX_LINES)throw new BadRequestException('Too many items for one report; narrow the date range');
      const cases:CaseFact[]=ids.length?await m.query(`SELECT r.id,r.order_id AS "orderId",r.kind,r.status,r.reason,
        (SELECT min(e.id)::text FROM commerce_return_events e WHERE e.case_id=r.id AND e.action='inspected') AS "inspectionOrder",
        COALESCE(t.amount_minor,0) AS refund,r.shipping_refund_minor AS "shippingRefund"
        FROM commerce_return_cases r LEFT JOIN commerce_payment_transactions t ON t.return_case_id=r.id WHERE r.order_id=ANY($1::int[]) LIMIT ${MAX_LINES+1}`,[ids]):[];
      const caseLines:CaseLine[]=ids.length?await m.query(`SELECT x.case_id AS "caseId",x.product_id AS "productId",x.quantity,x.saleable,x.damaged,x.discarded
        FROM commerce_return_lines x WHERE x.order_id=ANY($1::int[]) LIMIT ${MAX_LINES+1}`,[ids]):[];
      if(cases.length>MAX_LINES||caseLines.length>MAX_LINES)throw new BadRequestException('Too many returns for one report; narrow the date range');
      const rawCash=await m.query(`SELECT to_char(t.recorded_at AT TIME ZONE 'Africa/Cairo','YYYY-MM-DD') AS day,
        COALESCE(sum(t.amount_minor) FILTER(WHERE t.kind='capture'),0) AS captured,
        COALESCE(sum(t.amount_minor) FILTER(WHERE t.kind='refund'),0) AS refunded
        FROM commerce_payment_transactions t JOIN commerce_orders o ON o.id=t.order_id
        WHERE ${range('t.recorded_at')} AND ${dimensions} GROUP BY 1 ORDER BY 1`,params(f));
      const cash:CashFact[]=rawCash.map((r:{day:string;captured:string;refunded:string})=>({day:r.day,captured:Number(r.captured),refunded:Number(r.refunded)}));
      const rows=await m.query(`SELECT p.id AS "productId",p.name,p.article_number AS article,p.size,v.color_label AS color,
        COALESCE(plan.online,0) AS allocated,COALESCE(holds.held,0)::int AS held,
        EXISTS(SELECT 1 FROM store_listing_variants sv JOIN store_listings sl ON sl.id=sv.listing_id WHERE sv.product_id=p.id AND sl.market_code='EG' AND sl.state='published') AS listed
        FROM products p LEFT JOIN product_group_variants v ON v.product_id=p.id
        LEFT JOIN LATERAL (SELECT online FROM commerce_channel_allocation_revisions WHERE product_id=p.id ORDER BY revision DESC LIMIT 1) plan ON TRUE
        LEFT JOIN LATERAL (SELECT sum(l.quantity) AS held FROM commerce_stock_reservation_lines l JOIN commerce_stock_reservations r USING(reference)
          WHERE l.product_id=p.id AND (r.status='confirmed' OR (r.status='held' AND r.expires_at>statement_timestamp()))) holds ON TRUE WHERE p.is_active`);
      const online=rows.filter((r:StockFact)=>r.allocated>0||r.held>0||r.listed);
      const available=await this.warehouse.onlineStockQuantities(m,online.map((r:StockFact)=>r.productId));
      const stock:StockFact[]=online.map((r:StockFact)=>({...r,available:available.get(r.productId)??0}));
      const governorates=(await m.query('SELECT DISTINCT shipping_governorate AS name FROM commerce_orders ORDER BY name')).map((r:{name:string})=>r.name);
      let costs:CostAssumptions|null=null;
      if(admin){const settings=await this.costDefaults(m);const unit=await m.query('SELECT product_id,amount_minor FROM commerce_analytics_unit_costs');
        costs={packagingMinor:settings.packagingMinor,shippingMinor:settings.shippingMinor,unitCosts:new Map(unit.map((u:{product_id:number;amount_minor:number})=>[u.product_id,u.amount_minor]))};}
      const report=buildAnalytics(f,orders,lines,cases,caseLines,cash,stock,costs,governorates);
      // Protect precise integer-minor-unit totals even if extraordinary quantities/cost assumptions are entered.
      if((report.profitability&&Object.values(report.profitability).some(v=>!Number.isSafeInteger(v)))||report.products.some(p=>p.profitability&&Object.values(p.profitability).some(v=>!Number.isSafeInteger(v))))throw new BadRequestException('Estimated costs exceed safe reporting range; narrow the report');
      return report;
    });
  }
  private async costDefaults(m:EntityManager){
    const [s]=await m.query('SELECT revision,packaging_minor AS "packagingMinor",shipping_minor AS "shippingMinor",updated_at AS "updatedAt" FROM commerce_analytics_settings WHERE id=1');return s;
  }
  private async costView(m:EntityManager){
    const defaults=await this.costDefaults(m);
    const products=await m.query(`SELECT p.id AS "productId",p.name,p.article_number AS article,p.size,v.color_label AS color,p.is_active AS active,
      c.amount_minor AS "amountMinor",c.source_note AS "sourceNote",c.updated_at AS "updatedAt"
      FROM products p LEFT JOIN product_group_variants v ON v.product_id=p.id LEFT JOIN commerce_analytics_unit_costs c ON c.product_id=p.id
      WHERE p.is_active OR c.product_id IS NOT NULL OR EXISTS(SELECT 1 FROM commerce_order_lines l WHERE l.product_id=p.id)
      ORDER BY p.is_active DESC,p.name,p.id`);
    return {...defaults,products};
  }
  settings(){return this.db.transaction('REPEATABLE READ',m=>this.costView(m));}
  async configure(raw:unknown,actor:number){
    const b=parseCostInput(raw);
    return this.db.transaction(async m=>{
      const [old]=await m.query('SELECT revision FROM commerce_analytics_settings WHERE id=1 FOR UPDATE');
      if(old.revision!==b.revision)throw new ConflictException('Cost assumptions changed; reload settings');
      if(b.kind==='defaults')await m.query('UPDATE commerce_analytics_settings SET packaging_minor=$1,shipping_minor=$2 WHERE id=1',[b.packagingMinor,b.shippingMinor]);
      else{
        const [p]=await m.query('SELECT id FROM products WHERE id=$1 FOR SHARE',[b.productId]);if(!p)throw new NotFoundException('Product not found');
        if(b.amountMinor===null)await m.query('DELETE FROM commerce_analytics_unit_costs WHERE product_id=$1',[b.productId]);
        else await m.query(`INSERT INTO commerce_analytics_unit_costs(product_id,amount_minor,source_note,updated_by_id) VALUES($1,$2,$3,$4)
          ON CONFLICT(product_id) DO UPDATE SET amount_minor=EXCLUDED.amount_minor,source_note=EXCLUDED.source_note,updated_by_id=EXCLUDED.updated_by_id,updated_at=clock_timestamp()`,[b.productId,b.amountMinor,b.sourceNote,actor]);
      }
      await m.query('UPDATE commerce_analytics_settings SET revision=revision+1,updated_by_id=$1,updated_at=clock_timestamp() WHERE id=1',[actor]);return this.costView(m);
    });
  }
}
