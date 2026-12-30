import {MigrationInterface,QueryRunner} from 'typeorm';
export class CommerceCustomers1797900007000 implements MigrationInterface{
 async up(q:QueryRunner){await q.query(`
 CREATE TABLE commerce_customers(
   id uuid PRIMARY KEY,email varchar(254) NOT NULL UNIQUE CHECK(email=lower(email)),name varchar(160) NOT NULL,
   phone varchar(40),password_hash varchar(256) NOT NULL,verified_at timestamptz NOT NULL DEFAULT clock_timestamp(),
   active boolean NOT NULL DEFAULT true,revision integer NOT NULL DEFAULT 1,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
 );
 CREATE TABLE commerce_customer_sessions(
   token_hash char(64) PRIMARY KEY,customer_id uuid NOT NULL REFERENCES commerce_customers(id) ON DELETE CASCADE,
   expires_at timestamptz NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp()
 );
 CREATE INDEX commerce_customer_sessions_customer ON commerce_customer_sessions(customer_id);
 CREATE TABLE commerce_customer_challenges(
   id uuid PRIMARY KEY,email varchar(254) NOT NULL,kind varchar(10) NOT NULL CHECK(kind IN ('register','reset')),
   locale varchar(2) NOT NULL CHECK(locale IN ('en','ar')),status varchar(12) NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','sending','sent','review','failed','used','cancelled')),
   token_hash char(64) UNIQUE,expires_at timestamptz,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
 );
 CREATE INDEX commerce_customer_challenges_email ON commerce_customer_challenges(email,kind,created_at DESC);
 CREATE INDEX commerce_customer_challenges_queue ON commerce_customer_challenges(status,created_at);
 CREATE TABLE commerce_customer_login_limits(email varchar(254) PRIMARY KEY,window_started_at timestamptz NOT NULL DEFAULT clock_timestamp(),attempts integer NOT NULL DEFAULT 1);
 CREATE TABLE commerce_customer_addresses(
   id uuid PRIMARY KEY,customer_id uuid NOT NULL REFERENCES commerce_customers(id) ON DELETE CASCADE,
   label varchar(60) NOT NULL,recipient_name varchar(160) NOT NULL,phone varchar(40) NOT NULL,governorate varchar(100) NOT NULL,city varchar(100) NOT NULL,address varchar(500) NOT NULL,
   revision integer NOT NULL DEFAULT 1,created_at timestamptz NOT NULL DEFAULT clock_timestamp()
 );
 CREATE INDEX commerce_customer_addresses_owner ON commerce_customer_addresses(customer_id);
 CREATE TABLE commerce_customer_orders(
   order_id integer PRIMARY KEY REFERENCES commerce_orders(id) ON DELETE RESTRICT,
   customer_id uuid NOT NULL REFERENCES commerce_customers(id) ON DELETE RESTRICT,linked_at timestamptz NOT NULL DEFAULT clock_timestamp()
 );
 CREATE INDEX commerce_customer_orders_owner ON commerce_customer_orders(customer_id,order_id DESC);
 `);}
 async down(q:QueryRunner){const [r]=await q.query('SELECT EXISTS(SELECT 1 FROM commerce_customers) OR EXISTS(SELECT 1 FROM commerce_customer_challenges) AS used');if(r.used)throw Error('Cannot revert customer accounts after use');await q.query('DROP TABLE commerce_customer_orders,commerce_customer_addresses,commerce_customer_login_limits,commerce_customer_challenges,commerce_customer_sessions,commerce_customers');}
}
