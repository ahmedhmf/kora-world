import {MigrationInterface,QueryRunner} from 'typeorm';
export class CommerceReturnCases1797900005000 implements MigrationInterface{
 async up(q:QueryRunner){
  await q.query(`
   CREATE TABLE commerce_return_settings(id integer PRIMARY KEY CHECK(id=1),enabled boolean NOT NULL DEFAULT false,request_days integer CHECK(request_days BETWEEN 1 AND 90),revision integer NOT NULL DEFAULT 1);
   INSERT INTO commerce_return_settings(id) VALUES(1);
   CREATE TABLE commerce_return_cases(
    id uuid PRIMARY KEY,order_id integer NOT NULL REFERENCES commerce_orders(id) ON DELETE RESTRICT,
    request_key uuid NOT NULL,request_hash char(64) NOT NULL,kind varchar(10) NOT NULL CHECK(kind IN ('return','exchange')),
    reason varchar(24) NOT NULL CHECK(reason IN ('defective','damaged','wrong_item','size','changed_mind','other')),
    customer_note varchar(500) NOT NULL DEFAULT '',locale varchar(2) NOT NULL CHECK(locale IN ('en','ar')),
    status varchar(12) NOT NULL DEFAULT 'requested' CHECK(status IN ('requested','approved','rejected','inspected','completed')),
    staff_note varchar(500),resolution_reference varchar(160),customer_message varchar(500),merchandise_minor integer CHECK(merchandise_minor>=0),shipping_refund_minor integer NOT NULL DEFAULT 0 CHECK(shipping_refund_minor>=0),
    replacement_order_id integer UNIQUE REFERENCES commerce_orders(id) ON DELETE RESTRICT,
    revision integer NOT NULL DEFAULT 1,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    UNIQUE(order_id,request_key),UNIQUE(id,order_id),CHECK(replacement_order_id IS NULL OR replacement_order_id<>order_id)
   );
   CREATE INDEX commerce_return_cases_order ON commerce_return_cases(order_id);
   CREATE INDEX commerce_return_cases_queue ON commerce_return_cases(status,created_at DESC);
   CREATE TABLE commerce_return_lines(
    case_id uuid NOT NULL,order_id integer NOT NULL,product_id integer NOT NULL,quantity integer NOT NULL CHECK(quantity>0),
    saleable integer,damaged integer,discarded integer,
    PRIMARY KEY(case_id,product_id),
    FOREIGN KEY(case_id,order_id) REFERENCES commerce_return_cases(id,order_id) ON DELETE RESTRICT,
    FOREIGN KEY(order_id,product_id) REFERENCES commerce_order_lines(order_id,product_id) ON DELETE RESTRICT,
    CHECK((saleable IS NULL AND damaged IS NULL AND discarded IS NULL) OR (saleable IS NOT NULL AND damaged IS NOT NULL AND discarded IS NOT NULL AND saleable>=0 AND damaged>=0 AND discarded>=0 AND saleable+damaged+discarded=quantity))
   );
   CREATE TABLE commerce_return_restock(
    case_id uuid NOT NULL,product_id integer NOT NULL,location_id integer NOT NULL REFERENCES warehouse_locations(id) ON DELETE RESTRICT,
    quantity integer NOT NULL CHECK(quantity>0),PRIMARY KEY(case_id,product_id,location_id),
    FOREIGN KEY(case_id,product_id) REFERENCES commerce_return_lines(case_id,product_id) ON DELETE RESTRICT
   );
   CREATE TABLE commerce_return_photos(id uuid PRIMARY KEY,case_id uuid NOT NULL REFERENCES commerce_return_cases(id) ON DELETE RESTRICT,content bytea NOT NULL CHECK(octet_length(content)<=1048576),created_at timestamptz NOT NULL DEFAULT clock_timestamp());
   CREATE TABLE commerce_return_events(id bigserial PRIMARY KEY,case_id uuid NOT NULL REFERENCES commerce_return_cases(id) ON DELETE RESTRICT,action varchar(20) NOT NULL,staff_note varchar(500),customer_message varchar(500),actor_id integer REFERENCES users(id) ON DELETE SET NULL,occurred_at timestamptz NOT NULL DEFAULT clock_timestamp());
   ALTER TABLE commerce_payment_transactions DROP CONSTRAINT commerce_payment_transactions_order_id_kind_key;
   ALTER TABLE commerce_payment_transactions ADD COLUMN return_case_id uuid UNIQUE,
     ADD CONSTRAINT commerce_payment_return_case_fk FOREIGN KEY(return_case_id,order_id) REFERENCES commerce_return_cases(id,order_id) ON DELETE RESTRICT,
     ADD CHECK(return_case_id IS NULL OR kind='refund');
   CREATE UNIQUE INDEX commerce_payment_capture_once ON commerce_payment_transactions(order_id) WHERE kind='capture';
   CREATE UNIQUE INDEX commerce_payment_legacy_refund_once ON commerce_payment_transactions(order_id) WHERE kind='refund' AND return_case_id IS NULL;
   CREATE TABLE commerce_return_emails(
    case_id uuid NOT NULL REFERENCES commerce_return_cases(id) ON DELETE RESTRICT,event varchar(12) NOT NULL CHECK(event IN ('requested','approved','rejected','inspected','completed')),
    status varchar(12) NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','sending','sent','failed','review','cancelled')),
    attempts integer NOT NULL DEFAULT 0, recovery_hash char(64) UNIQUE, next_attempt_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),provider_message_id varchar(255),failure_code varchar(32),
    PRIMARY KEY(case_id,event)
   );
  `);
 }
 async down(q:QueryRunner){
  const [r]=await q.query('SELECT EXISTS(SELECT 1 FROM commerce_return_cases) OR EXISTS(SELECT 1 FROM commerce_return_settings WHERE revision<>1) AS used');
  if(r.used)throw Error('Cannot revert returns after use');
  await q.query(`DROP TABLE commerce_return_emails; DROP INDEX commerce_payment_capture_once; DROP INDEX commerce_payment_legacy_refund_once;
   ALTER TABLE commerce_payment_transactions DROP COLUMN return_case_id, ADD UNIQUE(order_id,kind);
   DROP TABLE commerce_return_events,commerce_return_photos,commerce_return_restock,commerce_return_lines,commerce_return_cases,commerce_return_settings;`);
 }
}
