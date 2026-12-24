import { MigrationInterface, QueryRunner } from 'typeorm';

export class GuestShippingNotifications1797900001000 implements MigrationInterface {
  async up(q:QueryRunner){
    await q.query(`
      ALTER TABLE commerce_shipments DROP CONSTRAINT commerce_shipments_status_check,
        ALTER COLUMN status TYPE varchar(20), ADD COLUMN out_for_delivery_at timestamptz;
      ALTER TABLE commerce_shipments ADD CONSTRAINT commerce_shipments_status_check
        CHECK(status IN ('packed','dispatched','out_for_delivery','delivered','failed','returned','cancelled'));
      ALTER TABLE commerce_order_history DROP CONSTRAINT commerce_order_shipping_history_check;
      ALTER TABLE commerce_order_history ADD CONSTRAINT commerce_order_shipping_history_check CHECK(action IN
        ('created','payment_recorded','cancelled','refund_recorded','fulfilled','cod_confirmed','packed','dispatched','out_for_delivery','delivered','delivery_failed','returned','return_refund_recorded'));
      CREATE TABLE commerce_guest_shipping_emails (
        order_id integer NOT NULL REFERENCES commerce_guest_order_emails(order_id) ON DELETE RESTRICT,
        event varchar(20) NOT NULL CHECK(event IN ('packed','dispatched','out_for_delivery','delivered','failed','returned','cancelled')),
        status varchar(12) NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','sending','sent','failed','review','cancelled')),
        attempts integer NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 4),
        next_attempt_at timestamptz NOT NULL DEFAULT clock_timestamp(),
        updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
        created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
        recovery_hash char(64) UNIQUE,
        provider_message_id varchar(255),
        failure_code varchar(32),
        PRIMARY KEY(order_id,event)
      );
      CREATE INDEX commerce_guest_shipping_email_queue ON commerce_guest_shipping_emails(next_attempt_at) WHERE status='queued';
    `);
  }
  async down(q:QueryRunner){
    const [r]=await q.query("SELECT (EXISTS(SELECT 1 FROM commerce_guest_shipping_emails) OR EXISTS(SELECT 1 FROM commerce_order_history WHERE action='out_for_delivery')) AS used");
    if(r.used)throw new Error('Cannot revert shipping notifications after use');
    await q.query(`
      DROP TABLE commerce_guest_shipping_emails;
      ALTER TABLE commerce_shipments DROP CONSTRAINT commerce_shipments_status_check, DROP COLUMN out_for_delivery_at, ALTER COLUMN status TYPE varchar(12);
      ALTER TABLE commerce_shipments ADD CONSTRAINT commerce_shipments_status_check CHECK(status IN ('packed','dispatched','delivered','failed','returned','cancelled'));
      ALTER TABLE commerce_order_history DROP CONSTRAINT commerce_order_shipping_history_check;
      ALTER TABLE commerce_order_history ADD CONSTRAINT commerce_order_shipping_history_check CHECK(action IN
        ('created','payment_recorded','cancelled','refund_recorded','fulfilled','cod_confirmed','packed','dispatched','delivered','delivery_failed','returned','return_refund_recorded'));
    `);
  }
}
