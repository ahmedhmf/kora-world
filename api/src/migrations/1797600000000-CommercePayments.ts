import { MigrationInterface, QueryRunner } from 'typeorm';

export class CommercePayments1797600000000 implements MigrationInterface {
  async up(q: QueryRunner) {
    await q.query(`
      CREATE TABLE commerce_payment_transactions (
        id serial PRIMARY KEY,
        order_id integer NOT NULL REFERENCES commerce_orders(id) ON DELETE RESTRICT,
        kind varchar(12) NOT NULL CHECK(kind IN ('capture','refund')),
        provider varchar(32) NOT NULL CHECK(provider IN ('manual','cod','paymob')),
        external_reference varchar(160) NOT NULL,
        amount_minor integer NOT NULL CHECK(amount_minor>0),
        currency char(3) NOT NULL CHECK(currency='EGP'),
        source varchar(12) NOT NULL CHECK(source IN ('legacy','staff','webhook')),
        actor_id integer REFERENCES users(id) ON DELETE SET NULL,
        recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
        UNIQUE(order_id,kind), UNIQUE(provider,kind,external_reference)
      );
      INSERT INTO commerce_payment_transactions(order_id,kind,provider,external_reference,amount_minor,currency,source,recorded_at)
        SELECT id,'capture',CASE WHEN payment_method='cod' THEN 'cod' ELSE 'manual' END,payment_reference,total_minor,currency,'legacy',
          COALESCE((SELECT min(occurred_at) FROM commerce_order_history WHERE order_id=o.id AND action='payment_recorded'),o.updated_at)
        FROM commerce_orders o WHERE payment_reference IS NOT NULL;
      INSERT INTO commerce_payment_transactions(order_id,kind,provider,external_reference,amount_minor,currency,source,recorded_at)
        SELECT id,'refund','manual',refund_reference,total_minor,currency,'legacy',
          COALESCE((SELECT min(occurred_at) FROM commerce_order_history WHERE order_id=o.id AND action IN ('refund_recorded','return_refund_recorded')),o.updated_at)
        FROM commerce_orders o WHERE refund_reference IS NOT NULL;
      CREATE TABLE commerce_payment_attempts (
        order_id integer PRIMARY KEY REFERENCES commerce_orders(id) ON DELETE RESTRICT,
        provider varchar(32) NOT NULL CHECK(provider='paymob'),
        provider_order_id varchar(64) UNIQUE,
        status varchar(20) NOT NULL CHECK(status IN ('creating','checkout_ready','declined','captured','review')),
        amount_minor integer NOT NULL CHECK(amount_minor>0),
        actor_id integer REFERENCES users(id) ON DELETE SET NULL,
        created_at timestamptz NOT NULL DEFAULT clock_timestamp()
      );
      CREATE TABLE commerce_payment_events (
        id serial PRIMARY KEY,
        order_id integer REFERENCES commerce_orders(id) ON DELETE RESTRICT,
        provider varchar(32) NOT NULL,
        provider_order_id varchar(64) NOT NULL,
        transaction_reference varchar(160) NOT NULL,
        signature_hash char(64) NOT NULL UNIQUE,
        amount_minor integer NOT NULL CHECK(amount_minor>=0),
        currency varchar(12) NOT NULL,
        outcome varchar(32) NOT NULL,
        received_at timestamptz NOT NULL DEFAULT clock_timestamp()
      );
      CREATE TABLE commerce_cod_settlements (
        order_id integer PRIMARY KEY REFERENCES commerce_orders(id) ON DELETE RESTRICT,
        courier varchar(100) NOT NULL,
        settlement_reference varchar(160) NOT NULL,
        gross_minor integer NOT NULL CHECK(gross_minor>0),
        fee_minor integer NOT NULL CHECK(fee_minor>=0),
        net_minor integer NOT NULL CHECK(net_minor>=0 AND net_minor=gross_minor-fee_minor),
        actor_id integer REFERENCES users(id) ON DELETE SET NULL,
        recorded_at timestamptz NOT NULL DEFAULT clock_timestamp()
      );
    `);
  }
  async down(q: QueryRunner) {
    const [r]=await q.query("SELECT EXISTS(SELECT 1 FROM commerce_payment_transactions WHERE source<>'legacy') OR EXISTS(SELECT 1 FROM commerce_cod_settlements) OR EXISTS(SELECT 1 FROM commerce_payment_attempts) OR EXISTS(SELECT 1 FROM commerce_payment_events) AS used");
    if(r.used)throw new Error('Cannot revert commerce payments after recording transactions');
    await q.query('DROP TABLE commerce_cod_settlements; DROP TABLE commerce_payment_events; DROP TABLE commerce_payment_attempts; DROP TABLE commerce_payment_transactions;');
  }
}
