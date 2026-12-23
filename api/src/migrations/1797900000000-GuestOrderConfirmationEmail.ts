import { MigrationInterface, QueryRunner } from 'typeorm';

export class GuestOrderConfirmationEmail1797900000000 implements MigrationInterface {
  async up(q:QueryRunner){
    await q.query(`
      CREATE TABLE commerce_guest_order_emails (
        order_id integer PRIMARY KEY REFERENCES commerce_guest_checkouts(order_id) ON DELETE RESTRICT,
        locale varchar(2) NOT NULL CHECK(locale IN ('en','ar')),
        status varchar(12) NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','sending','sent','failed','review','cancelled')),
        attempts integer NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 4),
        next_attempt_at timestamptz NOT NULL DEFAULT clock_timestamp(),
        updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
        created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
        recovery_hash char(64) UNIQUE,
        provider_message_id varchar(255),
        failure_code varchar(32)
      );
      CREATE INDEX commerce_guest_order_email_queue ON commerce_guest_order_emails(next_attempt_at) WHERE status='queued';
    `);
  }
  async down(q:QueryRunner){
    const [row]=await q.query('SELECT EXISTS(SELECT 1 FROM commerce_guest_order_emails) AS used');
    if(row.used)throw new Error('Cannot revert order emails after notification jobs exist');
    await q.query('DROP TABLE commerce_guest_order_emails');
  }
}
