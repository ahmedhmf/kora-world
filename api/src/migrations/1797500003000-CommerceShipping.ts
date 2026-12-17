import {MigrationInterface,QueryRunner} from 'typeorm';

export class CommerceShipping1797500003000 implements MigrationInterface {
 async up(q:QueryRunner){
  await q.query(`
   CREATE TABLE commerce_shipping_rates (
     id serial PRIMARY KEY, governorate varchar(100) NOT NULL,
     governorate_key varchar(100) NOT NULL UNIQUE,
     rate_minor integer NOT NULL CHECK(rate_minor>=0),
     free_from_minor integer CHECK(free_from_minor>0),
     active boolean NOT NULL DEFAULT true, revision integer NOT NULL DEFAULT 1,
     updated_by_id integer REFERENCES users(id) ON DELETE SET NULL, updated_at timestamptz NOT NULL DEFAULT NOW()
   );
   ALTER TABLE commerce_orders ADD COLUMN payment_method varchar(12) NOT NULL DEFAULT 'prepaid' CHECK(payment_method IN ('prepaid','cod')),
     ADD COLUMN shipping_mode varchar(10) NOT NULL DEFAULT 'manual' CHECK(shipping_mode IN ('manual','zone')),
     ADD COLUMN shipping_rate_id integer REFERENCES commerce_shipping_rates(id),
     ADD COLUMN shipping_rate_revision integer,
     ADD COLUMN shipping_workflow boolean NOT NULL DEFAULT false;
   ALTER TABLE commerce_orders ALTER COLUMN shipping_workflow SET DEFAULT true;
   DO $$ DECLARE c record; BEGIN
     FOR c IN SELECT conname FROM pg_constraint WHERE conrelid='commerce_orders'::regclass AND contype='c'
       AND pg_get_constraintdef(oid) LIKE '%state%' AND pg_get_constraintdef(oid) LIKE '%payment_status%'
       LOOP EXECUTE format('ALTER TABLE commerce_orders DROP CONSTRAINT %I',c.conname); END LOOP;
     FOR c IN SELECT conname FROM pg_constraint WHERE conrelid='commerce_order_history'::regclass AND contype='c'
       AND pg_get_constraintdef(oid) LIKE '%action%' LOOP EXECUTE format('ALTER TABLE commerce_order_history DROP CONSTRAINT %I',c.conname); END LOOP;
   END $$;
   ALTER TABLE commerce_orders ADD CONSTRAINT commerce_order_shipping_state_check CHECK(
     (state='awaiting_payment' AND payment_status='pending' AND payment_method='prepaid') OR
     (state='confirmed' AND (payment_status='paid' OR (payment_method='cod' AND payment_status='pending'))) OR
     (state='fulfilled' AND (payment_status IN ('paid','refunded') OR (payment_method='cod' AND payment_status='pending'))) OR
     (state='cancelled' AND payment_status IN ('pending','refunded'))
   );
   ALTER TABLE commerce_order_history ADD CONSTRAINT commerce_order_shipping_history_check CHECK(action IN
     ('created','payment_recorded','cancelled','refund_recorded','fulfilled','cod_confirmed','packed','dispatched','delivered','delivery_failed','returned','return_refund_recorded'));
   CREATE TABLE commerce_shipments (
     order_id integer PRIMARY KEY REFERENCES commerce_orders(id) ON DELETE RESTRICT,
     status varchar(12) NOT NULL CHECK(status IN ('packed','dispatched','delivered','failed','returned','cancelled')),
     courier varchar(100), tracking_number varchar(120),
     failure_reason varchar(500), return_note varchar(500), restocked boolean,
     packed_at timestamptz NOT NULL DEFAULT clock_timestamp(), dispatched_at timestamptz,
     delivered_at timestamptz, returned_at timestamptz, updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
   );
   CREATE UNIQUE INDEX commerce_shipment_tracking_unique ON commerce_shipments(lower(courier),lower(tracking_number)) WHERE tracking_number IS NOT NULL;
  `);
 }
 async down(q:QueryRunner){
  const [r]=await q.query("SELECT (EXISTS(SELECT 1 FROM commerce_orders WHERE shipping_workflow OR payment_method='cod') OR EXISTS(SELECT 1 FROM commerce_shipments) OR EXISTS(SELECT 1 FROM commerce_shipping_rates)) AS used");
  if(r.used)throw new Error('Cannot revert shipping after use');
  await q.query(`
    DROP TABLE commerce_shipments;
    ALTER TABLE commerce_orders DROP CONSTRAINT commerce_order_shipping_state_check,
      DROP COLUMN payment_method,DROP COLUMN shipping_mode,DROP COLUMN shipping_rate_id,DROP COLUMN shipping_rate_revision,DROP COLUMN shipping_workflow;
    ALTER TABLE commerce_orders ADD CHECK((state='awaiting_payment' AND payment_status='pending') OR (state IN ('confirmed','fulfilled') AND payment_status='paid') OR (state='cancelled' AND payment_status IN ('pending','refunded')));
    ALTER TABLE commerce_order_history DROP CONSTRAINT commerce_order_shipping_history_check;
    ALTER TABLE commerce_order_history ADD CHECK(action IN ('created','payment_recorded','cancelled','refund_recorded','fulfilled'));
    DROP TABLE commerce_shipping_rates;
  `);
 }
}
