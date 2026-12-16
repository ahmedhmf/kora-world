import { MigrationInterface, QueryRunner } from 'typeorm';

export class DashboardCompanyTargets1795800000001 implements MigrationInterface {
  name = 'DashboardCompanyTargets1795800000001';
  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE dashboard_company_targets (
        id serial PRIMARY KEY,
        period_type varchar(12) NOT NULL CHECK (period_type IN ('month','quarter','year')),
        period_start date NOT NULL,
        metric varchar(24) NOT NULL CHECK (metric IN ('balls','revenue','product_units','new_customers')),
        scope_key varchar(20) NOT NULL DEFAULT '',
        scope_label varchar(250),
        target_value bigint NOT NULL CHECK (target_value > 0),
        created_by_id integer NOT NULL,
        updated_by_id integer NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT dashboard_target_scope CHECK (
          (metric IN ('balls','new_customers') AND scope_key='')
          OR (metric='revenue' AND scope_key ~ '^[A-Z]{3}$')
          OR (metric='product_units' AND scope_key ~ '^[1-9][0-9]{0,9}$')
        ),
        CONSTRAINT dashboard_target_period CHECK (
          EXTRACT(DAY FROM period_start)=1 AND
          (period_type='month' OR (period_type='quarter' AND EXTRACT(MONTH FROM period_start) IN (1,4,7,10))
            OR (period_type='year' AND EXTRACT(MONTH FROM period_start)=1))
        ),
        UNIQUE(period_type, period_start, metric, scope_key)
      )
    `);
  }
  async down(q: QueryRunner): Promise<void> {
    await q.query('DROP TABLE dashboard_company_targets');
  }
}
