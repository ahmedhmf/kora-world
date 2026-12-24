import {MigrationInterface,QueryRunner} from 'typeorm';
export class GuestCartRecovery1797900003000 implements MigrationInterface{
 async up(q:QueryRunner){
  await q.query(`
    CREATE TABLE commerce_cart_reminder_suppressions (
      email_hash char(64) PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT clock_timestamp()
    );
    CREATE TABLE commerce_cart_reminders (
      id uuid PRIMARY KEY, email_hash char(64) NOT NULL, email varchar(254), items jsonb, locale varchar(2) NOT NULL CHECK(locale IN ('en','ar')),
      consent_version varchar(20) NOT NULL, consent_at timestamptz NOT NULL DEFAULT clock_timestamp(),
      send_after timestamptz NOT NULL, expires_at timestamptz NOT NULL,
      manage_hash char(64) NOT NULL UNIQUE, recovery_hash char(64) UNIQUE,
      status varchar(12) NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','sending','sent','failed','review','cancelled','expired')),
      attempts integer NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 4),
      updated_at timestamptz NOT NULL DEFAULT clock_timestamp(), provider_message_id varchar(255), failure_code varchar(32),
      stopped_at timestamptz, order_id integer REFERENCES commerce_orders(id) ON DELETE RESTRICT,
      conversion varchar(12) CHECK(conversion IN ('browser','link','email')),
      CHECK((order_id IS NULL)=(conversion IS NULL))
    );
    CREATE INDEX commerce_cart_reminder_email_idx ON commerce_cart_reminders(email_hash,consent_at DESC);
    CREATE INDEX commerce_cart_reminder_queue ON commerce_cart_reminders(send_after) WHERE status='queued';
  `);
 }
 async down(q:QueryRunner){
  const [r]=await q.query('SELECT (EXISTS(SELECT 1 FROM commerce_cart_reminders) OR EXISTS(SELECT 1 FROM commerce_cart_reminder_suppressions)) AS used');
  if(r.used)throw new Error('Cannot revert cart recovery after consent or opt-out records exist');
  await q.query('DROP TABLE commerce_cart_reminders; DROP TABLE commerce_cart_reminder_suppressions');
 }
}
