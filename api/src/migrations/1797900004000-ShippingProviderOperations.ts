import {MigrationInterface,QueryRunner} from 'typeorm';

export class ShippingProviderOperations1797900004000 implements MigrationInterface {
 async up(q:QueryRunner){
  await q.query(`
   CREATE TABLE commerce_shipping_providers (
     code varchar(40) PRIMARY KEY CHECK(code ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
     name varchar(100) NOT NULL, mode varchar(20) NOT NULL CHECK(mode IN ('internal','external_manual')),
     active boolean NOT NULL DEFAULT false, revision integer NOT NULL DEFAULT 1,
     updated_by_id integer REFERENCES users(id) ON DELETE SET NULL, updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
   );
   CREATE UNIQUE INDEX commerce_shipping_provider_name_unique ON commerce_shipping_providers(lower(name));
   INSERT INTO commerce_shipping_providers(code,name,mode,active) VALUES('kora-direct','KORA Delivery','internal',true);
   CREATE TABLE commerce_shipping_bookings (
     id uuid PRIMARY KEY, order_id integer NOT NULL REFERENCES commerce_orders(id) ON DELETE RESTRICT,
     provider_code varchar(40) NOT NULL REFERENCES commerce_shipping_providers(code) ON DELETE RESTRICT,
     provider_name varchar(100) NOT NULL, mode varchar(20) NOT NULL CHECK(mode IN ('internal','external_manual')),
     tracking_number varchar(120) NOT NULL, booking_reference varchar(160),
     status varchar(12) NOT NULL DEFAULT 'booked' CHECK(status IN ('booked','handed_off','cancelled')),
     estimated_delivery date, pickup_status varchar(14) NOT NULL DEFAULT 'not_requested' CHECK(pickup_status IN ('not_requested','requested','scheduled')),
     pickup_date date, pickup_reference varchar(160), cancel_reference varchar(160),
     actual_cost_minor integer CHECK(actual_cost_minor>=0), cost_reference varchar(160),
     revision integer NOT NULL DEFAULT 1, actor_id integer REFERENCES users(id) ON DELETE SET NULL,
     created_at timestamptz NOT NULL DEFAULT clock_timestamp(), updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
     CHECK((actual_cost_minor IS NULL)=(cost_reference IS NULL)),
     CHECK((status='cancelled')=(cancel_reference IS NOT NULL)),
     CHECK(mode='internal' OR booking_reference IS NOT NULL),
     CHECK((pickup_status='scheduled')=(pickup_date IS NOT NULL))
   );
   CREATE UNIQUE INDEX commerce_shipping_booking_active ON commerce_shipping_bookings(order_id) WHERE status<>'cancelled';
   CREATE UNIQUE INDEX commerce_shipping_booking_tracking ON commerce_shipping_bookings(provider_code,lower(tracking_number));
   CREATE TABLE commerce_shipping_booking_events (
     id bigserial PRIMARY KEY, booking_id uuid NOT NULL REFERENCES commerce_shipping_bookings(id) ON DELETE RESTRICT,
     action varchar(30) NOT NULL, actor_id integer REFERENCES users(id) ON DELETE SET NULL,
     occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
   );
  `);
 }
 async down(q:QueryRunner){
  const [r]=await q.query("SELECT EXISTS(SELECT 1 FROM commerce_shipping_bookings) OR EXISTS(SELECT 1 FROM commerce_shipping_providers WHERE code<>'kora-direct' OR revision<>1) AS used");
  if(r.used)throw new Error('Cannot revert shipping provider operations after use');
  await q.query('DROP TABLE commerce_shipping_booking_events; DROP TABLE commerce_shipping_bookings; DROP TABLE commerce_shipping_providers');
 }
}
