import { MigrationInterface, QueryRunner } from 'typeorm';

export class CommerceOnlineOrders1797500002000 implements MigrationInterface {
  async up(q:QueryRunner) {
    await q.query(`
      ALTER TABLE commerce_stock_reservations ADD COLUMN order_owned boolean NOT NULL DEFAULT false;
      CREATE TABLE commerce_orders (
        id serial PRIMARY KEY,
        request_key uuid NOT NULL UNIQUE,
        request_hash char(64) NOT NULL,
        reservation_reference varchar(100) NOT NULL UNIQUE REFERENCES commerce_stock_reservations(reference) ON DELETE RESTRICT,
        customer_name varchar(160) NOT NULL,
        customer_phone varchar(40) NOT NULL,
        customer_email varchar(254),
        shipping_address varchar(500) NOT NULL,
        shipping_city varchar(100) NOT NULL,
        shipping_governorate varchar(100) NOT NULL,
        shipping_country char(2) NOT NULL DEFAULT 'EG' CHECK(shipping_country='EG'),
        currency char(3) NOT NULL DEFAULT 'EGP' CHECK(currency='EGP'),
        subtotal_minor integer NOT NULL CHECK(subtotal_minor>0),
        shipping_minor integer NOT NULL CHECK(shipping_minor>=0),
        total_minor integer NOT NULL CHECK(total_minor=subtotal_minor+shipping_minor),
        state varchar(20) NOT NULL DEFAULT 'awaiting_payment' CHECK(state IN ('awaiting_payment','confirmed','fulfilled','cancelled')),
        payment_status varchar(12) NOT NULL DEFAULT 'pending' CHECK(payment_status IN ('pending','paid','refunded')),
        payment_reference varchar(160) UNIQUE,
        refund_reference varchar(160) UNIQUE,
        cancel_reason varchar(500),
        created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
        updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
        created_by_id integer REFERENCES users(id) ON DELETE SET NULL,
        CHECK((state='awaiting_payment' AND payment_status='pending') OR
          (state IN ('confirmed','fulfilled') AND payment_status='paid') OR
          (state='cancelled' AND payment_status IN ('pending','refunded'))),
        CHECK((payment_status='pending' AND payment_reference IS NULL AND refund_reference IS NULL) OR
          (payment_status='paid' AND payment_reference IS NOT NULL AND refund_reference IS NULL) OR
          (payment_status='refunded' AND payment_reference IS NOT NULL AND refund_reference IS NOT NULL))
      );
      CREATE TABLE commerce_order_lines (
        order_id integer NOT NULL REFERENCES commerce_orders(id) ON DELETE RESTRICT,
        product_id integer NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
        article_number varchar(200) NOT NULL,
        product_name varchar(500) NOT NULL,
        size_label text,
        color_label text,
        quantity integer NOT NULL CHECK(quantity>0),
        unit_price_minor integer NOT NULL CHECK(unit_price_minor>0),
        line_total_minor integer NOT NULL CHECK(line_total_minor=quantity*unit_price_minor),
        price_list_code varchar(40) NOT NULL CHECK(price_list_code='EG-RETAIL-EGP'),
        PRIMARY KEY(order_id,product_id)
      );
      CREATE TABLE commerce_order_history (
        id bigserial PRIMARY KEY,
        order_id integer NOT NULL REFERENCES commerce_orders(id) ON DELETE RESTRICT,
        action varchar(30) NOT NULL CHECK(action IN ('created','payment_recorded','cancelled','refund_recorded','fulfilled')),
        actor_id integer REFERENCES users(id) ON DELETE SET NULL,
        occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
      );
      CREATE INDEX commerce_orders_state_idx ON commerce_orders(state,id DESC);
      CREATE INDEX commerce_order_history_idx ON commerce_order_history(order_id,id);
    `);
  }
  async down(q:QueryRunner){
    const [row]=await q.query('SELECT COUNT(*) AS count FROM commerce_orders');
    if(Number(row.count))throw new Error('Cannot revert while online order history exists');
    await q.query('DROP TABLE commerce_order_history; DROP TABLE commerce_order_lines; DROP TABLE commerce_orders; ALTER TABLE commerce_stock_reservations DROP COLUMN order_owned');
  }
}
