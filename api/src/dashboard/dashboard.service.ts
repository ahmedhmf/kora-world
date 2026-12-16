import { ForbiddenException, Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { ActiveUser } from '../auth/interfaces/authenticated-request.interface';
import { hasPermission, type Permission } from '../auth/permissions';

export function dashboardAccess(user: ActiveUser) {
  const internal = user.role === 'admin' || user.role === 'employee';
  const can = (permission: Permission) => internal || hasPermission(user, permission);
  return {
    finance: can('financialReports'),
    warehouse: can('warehouseView'),
    salesApproval: can('weeklySales'),
    delivery: can('deliveryNotes'),
    payment: can('customerPayments') && can('financialReports'),
    purchase: can('purchaseOrders'),
    sample: internal,
    customer: can('customerAccounts'),
  };
}

@Injectable()
export class DashboardService {
  private readonly logger = new Logger(DashboardService.name);
  constructor(private readonly db: DataSource) {}

  async overview(user: ActiveUser, month: string) {
    if (!['admin', 'employee', 'accountant', 'supplier'].includes(user.role)) {
      throw new ForbiddenException();
    }
    const access = dashboardAccess(user);
    // Suppliers must never receive global production records, even with no assigned supplier.
    const supplierId = user.role === 'supplier' ? (user.supplierId ?? 0) : null;
    const start = month + '-01';
    const unavailable: string[] = [];
    const section = async <T>(name: string, enabled: boolean, read: () => Promise<T>): Promise<T | null> => {
      if (!enabled) return null;
      try { return await read(); }
      catch (error) {
        this.logger.error('Dashboard section failed: ' + name, error instanceof Error ? error.stack : undefined);
        unavailable.push(name);
        return null;
      }
    };
    const [sales, finance, inventory, production, approvals, deliveries, customers, monthlyTarget] = await Promise.all([
      section('sales', access.finance, () => this.sales(start)),
      section('finance', access.finance, () => this.finance(start)),
      section('inventory', access.warehouse, () => this.inventory()),
      section('production', true, () => this.production(supplierId)),
      section('approvals', access.salesApproval, () => this.approvals()),
      section('deliveries', access.delivery, () => this.deliveries()),
      section('customers', access.delivery || access.payment, () => this.customers()),
      section('targets', access.finance, () => this.monthlyTarget(start)),
    ]);
    return { month, access, sales, finance, inventory, production, approvals, deliveries, customers, monthlyTarget, unavailable, refreshedAt: new Date().toISOString() };
  }

  private async sales(start: string) {
    // A report belongs to its week-ending month. Reversed/cancelled reports are excluded.
    const [trend, revenue] = await Promise.all([
      this.db.query(`
        SELECT to_char(r.week_end,'YYYY-MM') AS month,
               COALESCE(SUM((i.item->>'quantity')::int),0)::int AS units,
               COALESCE(SUM((i.item->>'quantity')::int) FILTER (WHERE p.category IN ('football','handball')),0)::int AS balls
        FROM weekly_sales_reports r
        CROSS JOIN LATERAL jsonb_array_elements(r.items) AS i(item)
        LEFT JOIN products p ON p.id = (i.item->>'productId')::int
        WHERE r.status = 'approved' AND r.week_end >= $1::date - interval '5 months'
          AND r.week_end < $1::date + interval '1 month'
        GROUP BY 1 ORDER BY 1
      `, [start]),
      this.db.query(`
        SELECT s.currency, (SUM(s.total_cents)::numeric / 100)::text AS amount
        FROM sales_settlements s JOIN weekly_sales_reports r ON r.id=s.report_id
        WHERE s.status='active' AND r.status='approved'
          AND r.week_end >= $1::date AND r.week_end < $1::date + interval '1 month'
        GROUP BY s.currency ORDER BY s.currency
      `, [start]),
    ]);
    return { trend, revenue };
  }

  private async finance(start: string) {
    // Monetary totals stay separated by currency. Allocations are summed before joining.
    const balances = `
      WITH allocated AS (SELECT settlement_id, SUM(amount_cents) AS amount FROM payment_allocations GROUP BY settlement_id),
      balances AS (
        SELECT s.account_id, s.currency, s.total_cents-COALESCE(a.amount,0) AS outstanding
        FROM sales_settlements s LEFT JOIN allocated a ON a.settlement_id=s.id WHERE s.status='active'
      ), payment_allocated AS (
        SELECT payment_id, SUM(amount_cents) AS amount FROM payment_allocations GROUP BY payment_id
      ), credits AS (
        SELECT p.currency, SUM(p.amount_cents-COALESCE(a.amount,0)) AS unallocated,
          SUM(p.amount_cents) FILTER (WHERE p.payment_date >= $1::date AND p.payment_date < $1::date + interval '1 month') AS received
        FROM customer_payments p LEFT JOIN payment_allocated a ON a.payment_id=p.id GROUP BY p.currency
      ), owed AS (SELECT currency, SUM(outstanding) AS amount FROM balances GROUP BY currency)
    `;
    const [currencies, customers] = await Promise.all([
      this.db.query(balances + `
        SELECT COALESCE(o.currency,c.currency) AS currency,
          (COALESCE(o.amount,0)::numeric/100)::text AS outstanding,
          (COALESCE(c.unallocated,0)::numeric/100)::text AS unallocated,
          (COALESCE(c.received,0)::numeric/100)::text AS received
        FROM owed o FULL JOIN credits c ON c.currency=o.currency ORDER BY 1
      `, [start]),
      this.db.query(`
        WITH allocated AS (SELECT settlement_id,SUM(amount_cents) AS amount FROM payment_allocations GROUP BY settlement_id)
        SELECT a.id, a.company_name AS name, s.currency,
          (SUM(s.total_cents-COALESCE(p.amount,0))::numeric/100)::text AS outstanding
        FROM sales_settlements s JOIN accounts a ON a.id=s.account_id
        LEFT JOIN allocated p ON p.settlement_id=s.id WHERE s.status='active'
        GROUP BY a.id,a.company_name,s.currency
        HAVING SUM(s.total_cents-COALESCE(p.amount,0))>0
        ORDER BY s.currency, SUM(s.total_cents-COALESCE(p.amount,0)) DESC, a.id
      `),
    ]);
    return { currencies, customers };
  }

  private async inventory() {
    // Physical stock only, excluding inactive sites/locations. Zero-stock tracked SKUs remain visible.
    const [totals, low] = await Promise.all([
      this.db.query(`
        SELECT COALESCE(SUM(s.quantity),0)::int AS units,
          COUNT(DISTINCT s.product_id) FILTER (WHERE s.quantity>0)::int AS skus
        FROM warehouse_stock s JOIN warehouse_locations l ON l.id=s.location_id
        JOIN warehouse_sites w ON w.id=l.warehouse_id WHERE l.is_active AND w.is_active
      `),
      this.db.query(`
        SELECT p.id,p.name,p.article_number AS "articleNumber",SUM(s.quantity)::int AS quantity,
          COUNT(*) OVER()::int AS total
        FROM warehouse_stock s JOIN warehouse_locations l ON l.id=s.location_id
        JOIN warehouse_sites w ON w.id=l.warehouse_id JOIN products p ON p.id=s.product_id
        WHERE l.is_active AND w.is_active AND p.is_active
        GROUP BY p.id,p.name,p.article_number HAVING SUM(s.quantity)<=10
        ORDER BY SUM(s.quantity),p.name,p.id LIMIT 6
      `),
    ]);
    return { ...totals[0], lowCount: low[0]?.total ?? 0, low };
  }

  private async production(supplierId: number | null) {
    const [counts, samples, orders, recentSamples] = await Promise.all([
      this.db.query(`
        SELECT COUNT(*) FILTER (WHERE status NOT IN ('received','cancelled'))::int AS active,
          COUNT(*) FILTER (WHERE status IN ('sent','confirmed','shipped') AND expected_delivery < (now() AT TIME ZONE 'Africa/Cairo')::date)::int AS overdue
        FROM purchase_orders WHERE ($1::int IS NULL OR supplier_id=$1)
      `, [supplierId]),
      this.db.query(`
        SELECT COUNT(*) FILTER (WHERE status IN ('requested','shipped','received'))::int AS active,
          COUNT(*) FILTER (WHERE status='received')::int AS review
        FROM samples WHERE ($1::int IS NULL OR supplier_id=$1)
      `, [supplierId]),
      this.db.query(`
        SELECT id,po_number AS name,status,to_char(expected_delivery,'YYYY-MM-DD') AS due,
          (status IN ('sent','confirmed','shipped') AND COALESCE(expected_delivery < (now() AT TIME ZONE 'Africa/Cairo')::date,false)) AS overdue
        FROM purchase_orders WHERE ($1::int IS NULL OR supplier_id=$1) AND status NOT IN ('received','cancelled')
        ORDER BY overdue DESC, expected_delivery ASC NULLS LAST, id DESC LIMIT 5
      `, [supplierId]),
      this.db.query(`
        SELECT id,name,status FROM samples WHERE ($1::int IS NULL OR supplier_id=$1)
          AND status IN ('requested','shipped','received')
        ORDER BY (status='received') DESC,id DESC LIMIT 5
      `, [supplierId]),
    ]);
    return { activeOrders: counts[0].active, overdueOrders: counts[0].overdue,
      activeSamples: samples[0].active, reviewSamples: samples[0].review, orders, samples: recentSamples };
  }

  private async approvals() {
    const rows = await this.db.query(`
      SELECT r.id,r.account_id AS "accountId",a.company_name AS name,to_char(r.week_end,'YYYY-MM-DD') AS date,
        COUNT(*) OVER()::int AS total
      FROM weekly_sales_reports r JOIN accounts a ON a.id=r.account_id WHERE r.status='draft'
      ORDER BY r.week_end,r.id LIMIT 5
    `);
    return { total: rows[0]?.total ?? 0, rows };
  }

  private async deliveries() {
    const rows = await this.db.query(`
      SELECT id,account_id AS "accountId",note_number AS name,customer_name AS customer,
        CASE WHEN delivery_source<>'legacy' AND dispatched_at IS NULL THEN 'dispatch' ELSE 'signature' END AS action,
        COUNT(*) OVER()::int AS total
      FROM delivery_notes WHERE signed_file_path IS NULL OR signed_file_path=''
      ORDER BY delivery_date,id LIMIT 5
    `);
    return { total: rows[0]?.total ?? 0, rows };
  }

  private async monthlyTarget(start: string): Promise<number | null> {
    const [row] = await this.db.query(`SELECT target_value::text AS value FROM dashboard_company_targets
      WHERE period_type='month' AND period_start=$1::date AND metric='balls' AND scope_key=''`, [start]);
    return row ? Number(row.value) : null;
  }

  private customers() {
    return this.db.query(`SELECT id,company_name AS name FROM accounts WHERE status='active' ORDER BY company_name,id`);
  }
}
