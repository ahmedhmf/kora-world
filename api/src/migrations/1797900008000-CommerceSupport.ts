import {MigrationInterface,QueryRunner} from 'typeorm';
export class CommerceSupport1797900008000 implements MigrationInterface{
 async up(q:QueryRunner){await q.query(`
 CREATE TABLE commerce_support_tickets(
  id uuid PRIMARY KEY, number bigserial UNIQUE NOT NULL, request_key uuid UNIQUE NOT NULL,request_hash char(64) NOT NULL,
  customer_id uuid REFERENCES commerce_customers(id) ON DELETE RESTRICT,
  order_id integer REFERENCES commerce_orders(id) ON DELETE RESTRICT,
  return_id uuid, FOREIGN KEY(return_id,order_id) REFERENCES commerce_return_cases(id,order_id) ON DELETE RESTRICT,
  CHECK(return_id IS NULL OR order_id IS NOT NULL),
  name varchar(160) NOT NULL,email varchar(254) NOT NULL,phone varchar(40),locale varchar(2) NOT NULL CHECK(locale IN ('en','ar')),
  category varchar(24) NOT NULL CHECK(category IN ('general','order','shipping','return','warranty','product')),
  subject varchar(160) NOT NULL, status varchar(24) NOT NULL CHECK(status IN ('pending_verification','open','in_progress','waiting_customer','resolved','closed')),
  priority varchar(10) NOT NULL DEFAULT 'normal' CHECK(priority IN ('low','normal','high','urgent')),
  assigned_to integer REFERENCES users(id) ON DELETE SET NULL,revision integer NOT NULL DEFAULT 1,
  guest_hash char(64) UNIQUE,guest_expires_at timestamptz,verified_at timestamptz,
  first_response_at timestamptz,resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK(customer_id IS NULL OR (verified_at IS NOT NULL AND guest_hash IS NULL)),
  CHECK((guest_hash IS NULL)=(guest_expires_at IS NULL))
 );
 CREATE INDEX commerce_support_queue ON commerce_support_tickets(status,updated_at DESC);
 CREATE INDEX commerce_support_customer ON commerce_support_tickets(customer_id,updated_at DESC);
 CREATE INDEX commerce_support_email ON commerce_support_tickets(email,created_at DESC);
 CREATE TABLE commerce_support_messages(
   id bigserial PRIMARY KEY,ticket_id uuid NOT NULL REFERENCES commerce_support_tickets(id) ON DELETE RESTRICT,
   kind varchar(10) NOT NULL CHECK(kind IN ('customer','staff','note')),actor_id integer REFERENCES users(id) ON DELETE SET NULL,
   body varchar(4000) NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp()
 );
 CREATE INDEX commerce_support_messages_ticket ON commerce_support_messages(ticket_id,id);
 CREATE TABLE commerce_support_events(
   id bigserial PRIMARY KEY,ticket_id uuid NOT NULL REFERENCES commerce_support_tickets(id) ON DELETE RESTRICT,
   actor_id integer REFERENCES users(id) ON DELETE SET NULL,action varchar(24) NOT NULL, detail jsonb NOT NULL DEFAULT '{}',
   created_at timestamptz NOT NULL DEFAULT clock_timestamp()
 );
 CREATE INDEX commerce_support_events_ticket ON commerce_support_events(ticket_id,id);
 CREATE TABLE commerce_support_emails(
   id bigserial PRIMARY KEY,ticket_id uuid NOT NULL REFERENCES commerce_support_tickets(id) ON DELETE RESTRICT,
   kind varchar(20) NOT NULL CHECK(kind IN ('verify','received','reply','status')),
   status varchar(12) NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','sending','sent','failed','review','cancelled')),
   created_at timestamptz NOT NULL DEFAULT clock_timestamp(),updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
 );
 CREATE INDEX commerce_support_emails_queue ON commerce_support_emails(status,id);
 `);}
 async down(q:QueryRunner){const [r]=await q.query('SELECT EXISTS(SELECT 1 FROM commerce_support_tickets) AS used');if(r.used)throw Error('Cannot revert support with existing tickets');await q.query('DROP TABLE commerce_support_emails,commerce_support_events,commerce_support_messages,commerce_support_tickets');}
}
