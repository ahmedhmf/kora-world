import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { ActiveUser } from '../auth/interfaces/authenticated-request.interface';
import { dashboardAccess } from './dashboard.service';
import { parseTarget, periodBounds } from './dashboard-performance.model';

@Injectable()
export class DashboardPerformanceService {
  constructor(private readonly db: DataSource) {}

  async overview(user: ActiveUser, month: unknown, period: unknown) {
    if (!dashboardAccess(user).finance) throw new ForbiddenException();
    const bounds = periodBounds(month, period);
    const params = [bounds.start, bounds.end];
    // Aggregate report quantities and settlement values separately so JSON line items never multiply revenue.
    const [products, productValues, customers, customerValues, balances, revenue, newCustomers, targets] = await Promise.all([
      this.db.query(`
        WITH sold AS (
          SELECT (i.item->>'productId')::int AS id, MAX(i.item->>'productName') AS name,
            MAX(i.item->>'articleNumber') AS article, SUM((i.item->>'quantity')::int)::int AS units
          FROM weekly_sales_reports r CROSS JOIN LATERAL jsonb_array_elements(r.items) AS i(item)
          WHERE r.status='approved' AND r.week_end >= $1::date AND r.week_end < $2::date
          GROUP BY 1
        )
        SELECT COALESCE(p.id,s.id) AS id, COALESCE(p.name,s.name,'Product #' || s.id) AS name,
          COALESCE(p.article_number,s.article,'') AS "articleNumber", p.category,
          p.id IS NOT NULL AS "exists", COALESCE(p.is_active,false) AS active, COALESCE(s.units,0)::int AS units
        FROM products p FULL JOIN sold s ON s.id=p.id WHERE p.is_active OR s.id IS NOT NULL
        ORDER BY COALESCE(s.units,0) DESC,COALESCE(p.name,s.name),COALESCE(p.id,s.id)
      `, params),
      this.db.query(`
        SELECT (i.item->>'productId')::int AS id,s.currency,
          SUM((i.item->>'totalCents')::bigint)::text AS cents
        FROM sales_settlements s JOIN weekly_sales_reports r ON r.id=s.report_id
        CROSS JOIN LATERAL jsonb_array_elements(s.lines) AS i(item)
        WHERE s.status='active' AND r.status='approved' AND r.week_end >= $1::date AND r.week_end < $2::date
        GROUP BY 1,2 ORDER BY 1,2
      `, params),
      this.db.query(`
        SELECT r.account_id AS id,COALESCE(a.company_name,'Customer #' || r.account_id) AS name,
          a.id IS NOT NULL AS "exists", COALESCE(SUM((i.item->>'quantity')::int),0)::int AS units
        FROM weekly_sales_reports r LEFT JOIN accounts a ON a.id=r.account_id
        CROSS JOIN LATERAL jsonb_array_elements(r.items) AS i(item)
        WHERE r.status='approved' AND r.week_end >= $1::date AND r.week_end < $2::date
        GROUP BY r.account_id,a.id,a.company_name ORDER BY units DESC,name,r.account_id
      `, params),
      this.db.query(`
        SELECT s.account_id AS id,s.currency,SUM(s.total_cents)::text AS cents
        FROM sales_settlements s JOIN weekly_sales_reports r ON r.id=s.report_id
        WHERE s.status='active' AND r.status='approved' AND r.week_end >= $1::date AND r.week_end < $2::date
        GROUP BY 1,2 ORDER BY 1,2
      `, params),
      this.db.query(`
        WITH allocated AS (SELECT settlement_id,SUM(amount_cents) AS cents FROM payment_allocations GROUP BY settlement_id)
        SELECT s.account_id AS id,s.currency,SUM(s.total_cents-COALESCE(a.cents,0))::text AS cents
        FROM sales_settlements s LEFT JOIN allocated a ON a.settlement_id=s.id
        WHERE s.status='active' GROUP BY 1,2 ORDER BY 1,2
      `),
      this.db.query(`
        SELECT s.currency,SUM(s.total_cents)::text AS cents
        FROM sales_settlements s JOIN weekly_sales_reports r ON r.id=s.report_id
        WHERE s.status='active' AND r.status='approved' AND r.week_end >= $1::date AND r.week_end < $2::date
        GROUP BY 1 ORDER BY 1
      `, params),
      this.db.query(`
        SELECT COUNT(*)::int AS count FROM accounts
        WHERE (created_at AT TIME ZONE 'Africa/Cairo')::date >= $1::date
          AND (created_at AT TIME ZONE 'Africa/Cairo')::date < $2::date
      `, params),
      this.db.query(`
        SELECT id,metric,scope_key AS scope,scope_label AS label,target_value::text AS value,
          updated_at AS "updatedAt" FROM dashboard_company_targets
        WHERE period_type=$1 AND period_start=$2::date ORDER BY metric,scope_key
      `, [bounds.period,bounds.start]),
    ]);
    const byId = (rows: {id:number;currency:string;cents:string}[]) => {
      const result = new Map<number, {currency:string;cents:string}[]>();
      for (const row of rows) {
        const list = result.get(row.id) ?? [];
        list.push({ currency:row.currency, cents:row.cents });
        result.set(row.id,list);
      }
      return result;
    };
    const productMoney = byId(productValues);
    const customerMoney = byId(customerValues);
    const customerBalances = byId(balances);
    const balls = products.reduce((sum: number, row: {category:string;units:number}) =>
      sum + (['football','handball'].includes(row.category) ? row.units : 0), 0);
    const units = products.reduce((sum: number, row: {units:number}) => sum + row.units, 0);
    const productUnits = new Map<number, number>(products.map((p: {id:number;units:number}) => [p.id,p.units]));
    const revenueByCurrency = new Map<string,string>(revenue.map((r: {currency:string;cents:string}) => [r.currency,r.cents]));
    const count = newCustomers[0]?.count ?? 0;
    const currencies = [...new Set<string>(['EGP','EUR','USD', ...revenue.map((r: {currency:string}) => r.currency),
      ...balances.map((r: {currency:string}) => r.currency), ...targets.filter((t: {metric:string}) => t.metric==='revenue').map((t: {scope:string}) => t.scope)])].sort();
    return {
      ...bounds, canManageTargets:user.role==='admin', currencies, balls, units, newCustomers:count, revenue,
      products:products.map((p: {id:number}) => ({...p, revenue:productMoney.get(p.id) ?? []})),
      customers:customers.map((c: {id:number}) => ({...c,revenue:customerMoney.get(c.id) ?? [],outstanding:customerBalances.get(c.id) ?? []})),
      targets:targets.map((t: {metric:string;scope:string}) => ({...t,
        actual:t.metric==='balls' ? String(balls) : t.metric==='new_customers' ? String(count) :
          t.metric==='revenue' ? revenueByCurrency.get(t.scope) ?? '0' : String(productUnits.get(Number(t.scope)) ?? 0)
      })),
    };
  }

  async saveTarget(user: ActiveUser, body: unknown) {
    if (user.role !== 'admin') throw new ForbiddenException('Only administrators can change company targets');
    const target = parseTarget(body);
    let label: string | null = null;
    if (target.metric === 'product_units') {
      const [product] = await this.db.query('SELECT name,article_number FROM products WHERE id=$1', [Number(target.scope)]);
      if (product) label = (product.name + ' · ' + product.article_number).slice(0,250);
      else {
        const [existing] = await this.db.query(`SELECT scope_label FROM dashboard_company_targets
          WHERE period_type=$1 AND period_start=$2::date AND metric='product_units' AND scope_key=$3`,
          [target.period,target.start,target.scope]);
        if (!existing) throw new BadRequestException('Product not found');
        label = existing.scope_label;
      }
    }
    const [saved] = await this.db.query(`
      INSERT INTO dashboard_company_targets (period_type,period_start,metric,scope_key,scope_label,target_value,created_by_id,updated_by_id)
      VALUES ($1,$2::date,$3,$4,$5,$6::bigint,$7,$7)
      ON CONFLICT (period_type,period_start,metric,scope_key) DO UPDATE SET
        target_value=EXCLUDED.target_value,scope_label=EXCLUDED.scope_label,updated_by_id=EXCLUDED.updated_by_id,updated_at=now()
      RETURNING id
    `, [target.period,target.start,target.metric,target.scope,label,target.amount,user.sub]);
    return { id:saved.id };
  }

  async deleteTarget(user: ActiveUser, id: number) {
    if (user.role !== 'admin') throw new ForbiddenException('Only administrators can change company targets');
    if (!Number.isSafeInteger(id) || id < 1 || id > 2147483647) throw new BadRequestException('Invalid target');
    const rows = await this.db.query('WITH deleted AS (DELETE FROM dashboard_company_targets WHERE id=$1 RETURNING id) SELECT id FROM deleted', [id]);
    if (!rows.length) throw new NotFoundException('Target not found');
    return { id };
  }
}
