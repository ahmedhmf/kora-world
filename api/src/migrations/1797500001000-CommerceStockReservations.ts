import { MigrationInterface, QueryRunner } from 'typeorm';

export class CommerceStockReservations1797500001000 implements MigrationInterface {
  async up(q: QueryRunner) {
    await q.query(`
      CREATE TABLE commerce_stock_reservations (
        reference varchar(100) PRIMARY KEY,
        status varchar(12) NOT NULL DEFAULT 'held' CHECK(status IN ('held','confirmed','cancelled','fulfilled')),
        requested jsonb NOT NULL,
        expires_at timestamptz NOT NULL,
        created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
        updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
        created_by_id integer REFERENCES users(id) ON DELETE SET NULL,
        updated_by_id integer REFERENCES users(id) ON DELETE SET NULL
      );
      CREATE TABLE commerce_stock_reservation_lines (
        reference varchar(100) NOT NULL REFERENCES commerce_stock_reservations(reference) ON DELETE RESTRICT,
        product_id integer NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
        location_id integer NOT NULL REFERENCES warehouse_locations(id) ON DELETE RESTRICT,
        quantity integer NOT NULL CHECK(quantity>0),
        PRIMARY KEY(reference,product_id,location_id)
      );
      CREATE INDEX commerce_reservation_location_idx ON commerce_stock_reservation_lines(location_id,product_id);
      CREATE INDEX commerce_reservation_product_idx ON commerce_stock_reservation_lines(product_id);
      CREATE FUNCTION commerce_reserved_quantity(p_location integer,p_product integer)
      RETURNS bigint LANGUAGE sql STABLE AS $$
        SELECT COALESCE(SUM(l.quantity),0) FROM commerce_stock_reservation_lines l
        JOIN commerce_stock_reservations r USING(reference)
        WHERE l.location_id=p_location AND l.product_id=p_product
          AND (r.status='confirmed' OR (r.status='held' AND r.expires_at>statement_timestamp()))
      $$;
      CREATE FUNCTION commerce_protect_reserved_stock() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE remaining integer; held bigint; event_peak bigint;
      BEGIN
        IF TG_OP='DELETE' THEN remaining:=0; ELSE remaining:=NEW.quantity; END IF;
        IF remaining<OLD.quantity THEN
          SELECT commerce_reserved_quantity(OLD.location_id,OLD.product_id) INTO held;
          IF held>0 THEN
            SELECT warehouse_reserved_peak(OLD.location_id,OLD.product_id,NULL,statement_timestamp(),'infinity'::timestamptz,NULL) INTO event_peak;
            IF remaining<held+event_peak THEN
              RAISE EXCEPTION 'Stock is reserved for online orders' USING ERRCODE='23514';
            END IF;
          END IF;
        END IF;
        IF TG_OP='DELETE' THEN RETURN OLD; END IF;
        RETURN NEW;
      END $$;
      CREATE TRIGGER protect_commerce_product_reservations BEFORE UPDATE OF quantity OR DELETE ON warehouse_stock
        FOR EACH ROW EXECUTE FUNCTION commerce_protect_reserved_stock();
      -- Direct event inserts and edits also serialize on the same physical balance.
      -- Preserve legacy event-only behavior when no commerce hold exists.
      CREATE FUNCTION commerce_protect_event_reservations() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE physical integer; held bigint; event_peak bigint;
      BEGIN
        IF NEW.product_id IS NULL OR NEW.status<>'active' OR NEW.ends_at<=statement_timestamp() THEN RETURN NEW; END IF;
        SELECT quantity INTO physical FROM warehouse_stock WHERE location_id=NEW.location_id AND product_id=NEW.product_id FOR UPDATE;
        SELECT commerce_reserved_quantity(NEW.location_id,NEW.product_id) INTO held;
        IF held>0 THEN
          SELECT warehouse_reserved_peak(NEW.location_id,NEW.product_id,NULL,statement_timestamp(),'infinity'::timestamptz,NULL) INTO event_peak;
          IF COALESCE(physical,0)<held+event_peak THEN
            RAISE EXCEPTION 'Event reservation conflicts with online stock holds' USING ERRCODE='23514';
          END IF;
        END IF;
        RETURN NEW;
      END $$;
      CREATE TRIGGER protect_commerce_event_reservations AFTER INSERT OR UPDATE ON event_stock_reservations
        FOR EACH ROW EXECUTE FUNCTION commerce_protect_event_reservations();
    `);
  }
  async down(q: QueryRunner) {
    const [row]=await q.query('SELECT COUNT(*) AS count FROM commerce_stock_reservations');
    if(Number(row.count)) throw new Error('Cannot revert while stock reservation history exists');
    await q.query(`
      DROP TRIGGER protect_commerce_event_reservations ON event_stock_reservations;
      DROP TRIGGER protect_commerce_product_reservations ON warehouse_stock;
      DROP FUNCTION commerce_protect_event_reservations();
      DROP FUNCTION commerce_protect_reserved_stock();
      DROP FUNCTION commerce_reserved_quantity(integer,integer);
      DROP TABLE commerce_stock_reservation_lines;
      DROP TABLE commerce_stock_reservations;
    `);
  }
}
