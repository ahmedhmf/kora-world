import { MigrationInterface, QueryRunner } from 'typeorm';

export class CommerceGuestCheckout1797700000000 implements MigrationInterface {
  async up(q:QueryRunner){
    await q.query(`
      CREATE TABLE commerce_guest_checkouts (
        request_key uuid PRIMARY KEY,
        token_hash char(64) NOT NULL UNIQUE,
        created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
        expires_at timestamptz NOT NULL,
        order_id integer UNIQUE REFERENCES commerce_orders(id) ON DELETE RESTRICT,
        request_hash char(64),
        public_lines jsonb,
        tracking_expires_at timestamptz,
        CHECK((order_id IS NULL AND request_hash IS NULL AND public_lines IS NULL AND tracking_expires_at IS NULL)
          OR (order_id IS NOT NULL AND request_hash IS NOT NULL AND public_lines IS NOT NULL AND tracking_expires_at IS NOT NULL))
      );
      CREATE INDEX commerce_guest_checkout_expiry_idx ON commerce_guest_checkouts(expires_at) WHERE order_id IS NULL;
    `);
  }
  async down(q:QueryRunner){
    const [r]=await q.query('SELECT EXISTS(SELECT 1 FROM commerce_guest_checkouts WHERE order_id IS NOT NULL) AS used');
    if(r.used)throw new Error('Cannot revert guest checkout after creating orders');
    await q.query('DROP TABLE commerce_guest_checkouts');
  }
}
