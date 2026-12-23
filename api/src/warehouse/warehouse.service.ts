import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';

const allocationChannels = ['online', 'b2b', 'retail', 'buffer'] as const;
type ChannelQuantities = Record<typeof allocationChannels[number], number>;
type AllocationInput = ChannelQuantities & { expectedRevision: number };

type AvailabilityQuantities = {
  physical: number;
  excluded: number;
  eventProtected: number;
  available: number;
  eventShortfall: number;
};
type WarehouseAvailability = AvailabilityQuantities & {
  warehouseId: number;
  warehouseCode: string;
  warehouseName: string;
  isActive: boolean;
};

type StockAction = 'receipt' | 'issue' | 'return' | 'adjustment';
type StockInput = { locationId: number; productId: number; quantity: number; reference?: string; notes?: string };

@Injectable()
export class WarehouseService {
  constructor(private readonly db: DataSource) {}

  private positiveId(value: number, field: string): void {
    if (!Number.isSafeInteger(value) || value < 1) throw new BadRequestException('Invalid ' + field);
  }

  async report(warehouseId:number) {
    return this.db.transaction('REPEATABLE READ',async m=>{
      const [site]=await m.query('SELECT id FROM warehouse_sites WHERE id=$1',[warehouseId]);
      if(!site)throw new NotFoundException('Warehouse not found');
      const stock=await m.query(`
        WITH inventory AS (
          SELECT 'product' AS kind,s.product_id AS item_id,p.article_number AS code,p.name,s.location_id,s.quantity
          FROM warehouse_stock s JOIN products p ON p.id=s.product_id
          UNION ALL
          SELECT 'equipment',s.equipment_id,e.code,e.name,s.location_id,s.quantity
          FROM warehouse_equipment_stock s JOIN warehouse_equipment e ON e.id=s.equipment_id
        )
        SELECT i.kind,i.item_id AS "itemId",i.code,i.name,l.code AS "locationCode",i.quantity AS physical,
          warehouse_reserved_peak(i.location_id,CASE WHEN i.kind='product' THEN i.item_id END,CASE WHEN i.kind='equipment' THEN i.item_id END,NOW(),'infinity'::timestamptz,NULL)::int AS "reservedPeak",
          COALESCE((SELECT SUM(r.quantity) FROM event_stock_reservations r WHERE r.location_id=i.location_id AND r.status='dispatched' AND ((i.kind='product' AND r.product_id=i.item_id) OR (i.kind='equipment' AND r.equipment_id=i.item_id))),0)::int AS dispatched
        FROM inventory i JOIN warehouse_locations l ON l.id=i.location_id WHERE l.warehouse_id=$1 ORDER BY i.kind,i.code,l.code
      `,[warehouseId]);
      const events=await m.query(`SELECT r.event_id AS "eventId",e.title,r.status,COALESCE(p.name,q.name) AS name,r.quantity,r.starts_at AS "startsAt",r.ends_at AS "endsAt",c.returned,c.damaged,c.missing,c.consumed,c.notes
        FROM event_stock_reservations r JOIN events e ON e.id=r.event_id LEFT JOIN products p ON p.id=r.product_id LEFT JOIN warehouse_equipment q ON q.id=r.equipment_id
        LEFT JOIN event_stock_reconciliations c ON c.reservation_id=r.id WHERE r.warehouse_id=$1 ORDER BY r.id DESC`,[warehouseId]);
      return {stock,events};
    });
  }

  async warehouses() {
    return this.db.query('SELECT * FROM warehouse_sites ORDER BY name, id');
  }

  async createWarehouse(dto: { code: string; name: string; address?: string }) {
    if (!/^[A-Za-z0-9_-]{2,40}$/.test(dto?.code || '') || !dto?.name?.trim() || dto.name.trim().length > 160)
      throw new BadRequestException('Provide a valid warehouse code and name');
    const rows = await this.db.query(
      'INSERT INTO warehouse_sites (code, name, address) VALUES ($1, $2, $3) RETURNING *',
      [dto.code.trim().toUpperCase(), dto.name.trim(), dto.address?.trim() || null],
    );
    return rows[0];
  }

  async locations(warehouseId: number) {
    this.positiveId(warehouseId, 'warehouse');
    if (!(await this.db.query('SELECT id FROM warehouse_sites WHERE id = $1', [warehouseId])).length)
      throw new NotFoundException('Warehouse not found');
    return this.db.query('SELECT * FROM warehouse_locations WHERE warehouse_id = $1 ORDER BY code', [warehouseId]);
  }

  async createLocation(warehouseId: number, dto: { code: string; name: string }) {
    this.positiveId(warehouseId, 'warehouse');
    if (!/^[A-Za-z0-9_-]{1,40}$/.test(dto?.code || '') || !dto?.name?.trim() || dto.name.trim().length > 160)
      throw new BadRequestException('Provide a valid location code and name');
    const warehouse = await this.db.query('SELECT id FROM warehouse_sites WHERE id = $1 AND is_active', [warehouseId]);
    if (!warehouse.length) throw new NotFoundException('Active warehouse not found');
    const rows = await this.db.query(
      'INSERT INTO warehouse_locations (warehouse_id, code, name) VALUES ($1, $2, $3) RETURNING *',
      [warehouseId, dto.code.trim().toUpperCase(), dto.name.trim()],
    );
    return rows[0];
  }

  // Phase 2.1: read-only, before channel allocation and checkout reservations.
  // Use the same future event peak per location as the warehouse stock-reduction trigger.
  // Dispatched events have already reduced physical stock, so never subtract them again.
  async productAvailability(productId: number) {
    this.positiveId(productId, 'product');
    if (productId > 2147483647) throw new BadRequestException('Invalid product');
    return this.db.transaction('REPEATABLE READ', async m => this.availabilitySnapshot(m, productId));
  }

  // Bulk storefront availability, with the same location-clamped formula used by reservation creation.
  // Caller supplies the consistent catalog snapshot. Never return the underlying internal balances.
  async onlineStockQuantities(m:EntityManager,productIds:number[]):Promise<Map<number,number>>{
    if(!productIds.length)return new Map();
    const rows:{id:number;online_available:string}[]=await m.query(`
      WITH requested AS (SELECT DISTINCT unnest($1::int[]) AS id),
      held AS (
        SELECT l.product_id, SUM(l.quantity) AS quantity
        FROM commerce_stock_reservation_lines l JOIN commerce_stock_reservations r USING(reference)
        JOIN requested req ON req.id=l.product_id
        WHERE r.status='confirmed' OR (r.status='held' AND r.expires_at>statement_timestamp())
        GROUP BY l.product_id
      ), free AS (
        SELECT s.product_id,SUM(GREATEST(s.quantity-warehouse_reserved_peak(s.location_id,s.product_id,NULL,statement_timestamp(),'infinity'::timestamptz,NULL)
          -commerce_reserved_quantity(s.location_id,s.product_id),0)) AS quantity
        FROM warehouse_stock s JOIN requested req ON req.id=s.product_id
        JOIN warehouse_locations l ON l.id=s.location_id AND l.is_active
        JOIN warehouse_sites w ON w.id=l.warehouse_id AND w.is_active
        GROUP BY s.product_id
      )
      SELECT p.id,CASE WHEN p.is_active THEN GREATEST(0,LEAST(COALESCE(plan.online,0)-COALESCE(held.quantity,0),
        COALESCE(free.quantity,0)-COALESCE(plan.b2b,0)::bigint-COALESCE(plan.retail,0)-COALESCE(plan.buffer,0))) ELSE 0 END AS online_available
      FROM requested req JOIN products p ON p.id=req.id
      LEFT JOIN LATERAL (SELECT online,b2b,retail,buffer FROM commerce_channel_allocation_revisions
        WHERE product_id=p.id ORDER BY revision DESC LIMIT 1) plan ON TRUE
      LEFT JOIN held ON held.product_id=p.id LEFT JOIN free ON free.product_id=p.id
    `,[productIds]);
    return new Map(rows.map(r=>[r.id,Number(r.online_available)]));
  }
  async onlineStockFlags(m:EntityManager,productIds:number[]):Promise<Map<number,boolean>>{
    const quantities=await this.onlineStockQuantities(m,productIds);
    return new Map([...quantities].map(([id,quantity])=>[id,quantity>0]));
  }

  private async availabilitySnapshot(m: EntityManager, productId: number) {
      const [product] = await m.query('SELECT id, is_active AS "isActive", NOW() AS "asOf" FROM products WHERE id=$1', [productId]);
      if (!product) throw new NotFoundException('Product not found');
      const rows = await m.query(`
        WITH balances AS (
          SELECT l.warehouse_id, s.quantity,
            ($2::boolean AND l.is_active AND w.is_active) AS eligible,
            CASE WHEN $2::boolean AND l.is_active AND w.is_active
              THEN warehouse_reserved_peak(l.id, s.product_id, NULL::int, NOW(), 'infinity'::timestamptz, NULL)
              ELSE 0 END AS peak
          FROM warehouse_stock s
          JOIN warehouse_locations l ON l.id=s.location_id
          JOIN warehouse_sites w ON w.id=l.warehouse_id
          WHERE s.product_id=$1
        )
        SELECT w.id AS "warehouseId", w.code AS "warehouseCode", w.name AS "warehouseName", w.is_active AS "isActive",
          COALESCE(SUM(b.quantity),0) AS physical,
          COALESCE(SUM(CASE WHEN NOT b.eligible THEN b.quantity ELSE 0 END),0) AS excluded,
          COALESCE(SUM(CASE WHEN b.eligible THEN LEAST(b.quantity,b.peak) ELSE 0 END),0) AS "eventProtected",
          COALESCE(SUM(CASE WHEN b.eligible THEN GREATEST(b.quantity-b.peak,0) ELSE 0 END),0) AS available,
          COALESCE(SUM(CASE WHEN b.eligible THEN GREATEST(b.peak-b.quantity,0) ELSE 0 END),0) AS "eventShortfall"
        FROM warehouse_sites w LEFT JOIN balances b ON b.warehouse_id=w.id
        WHERE w.is_active OR b.warehouse_id IS NOT NULL
        GROUP BY w.id,w.code,w.name,w.is_active ORDER BY w.name,w.id
      `, [productId, product.isActive]);
      const warehouses: WarehouseAvailability[] = rows.map(row => ({
        warehouseId: row.warehouseId, warehouseCode: row.warehouseCode, warehouseName: row.warehouseName, isActive: row.isActive,
        physical: Number(row.physical), excluded: Number(row.excluded), eventProtected: Number(row.eventProtected),
        available: Number(row.available), eventShortfall: Number(row.eventShortfall),
      }));
      const totals = warehouses.reduce<AvailabilityQuantities>((acc, w) => ({
        physical: acc.physical + w.physical,
        excluded: acc.excluded + w.excluded,
        eventProtected: acc.eventProtected + w.eventProtected,
        available: acc.available + w.available,
        eventShortfall: acc.eventShortfall + w.eventShortfall,
      }), {physical:0, excluded:0, eventProtected:0, available:0, eventShortfall:0});
      const [plan] = await m.query(`
        SELECT revision,online,b2b,retail,buffer,updated_at AS "updatedAt",updated_by_id AS "updatedById"
        FROM commerce_channel_allocation_revisions WHERE product_id=$1 ORDER BY revision DESC LIMIT 1
      `, [productId]);
      const allocation = plan ?? {revision:0, online:0, b2b:0, retail:0, buffer:0, updatedAt:null, updatedById:null};
      const allocated = allocationChannels.reduce((total, key) => total + Number(allocation[key]), 0);
      const [holds] = await m.query(`
        SELECT COALESCE(SUM(l.quantity) FILTER (WHERE r.status='held' AND r.expires_at>statement_timestamp()),0) AS temporary,
          COALESCE(SUM(l.quantity) FILTER (WHERE r.status='confirmed'),0) AS confirmed
        FROM commerce_stock_reservation_lines l JOIN commerce_stock_reservations r USING(reference)
        WHERE l.product_id=$1
      `,[productId]);
      const temporary=Number(holds.temporary), confirmed=Number(holds.confirmed), held=temporary+confirmed;
      // Use location-clamped remaining physical quantities; do not borrow from a shortfall elsewhere.
      const [free] = await m.query(`
        SELECT COALESCE(SUM(GREATEST(s.quantity-warehouse_reserved_peak(s.location_id,s.product_id,NULL,statement_timestamp(),'infinity'::timestamptz,NULL)
          -commerce_reserved_quantity(s.location_id,s.product_id),0)),0) AS quantity
        FROM warehouse_stock s JOIN warehouse_locations l ON l.id=s.location_id JOIN warehouse_sites w ON w.id=l.warehouse_id
        WHERE s.product_id=$1 AND $2::boolean AND l.is_active AND w.is_active
      `,[productId,product.isActive]);
      const onlineAvailable=Math.max(0,Math.min(allocation.online-held,Number(free.quantity)-allocation.b2b-allocation.retail-allocation.buffer));
      return {productId, isActive: product.isActive, asOf: product.asOf, totals, warehouses,
        reservation: {temporary,confirmed,held,onlineAvailable},
        allocation: {...allocation, allocated, unallocated: Math.max(totals.available-allocated,0),
          shortfall: Math.max(allocated-totals.available,0)}};
  }

  // An allocation is an internal planning limit, not a physical stock movement or reservation.
  // Serialize allocation edits for the same SKU, recheck the current warehouse snapshot and reject stale edits.
  async setChannelAllocation(productId: number, dto: AllocationInput, userId: number) {
    this.positiveId(productId, 'product');
    this.positiveId(userId, 'user');
    if (productId > 2147483647 || !dto || !Number.isInteger(dto.expectedRevision) ||
        dto.expectedRevision < 0 || dto.expectedRevision >= 2147483647 ||
        allocationChannels.some(key => !Number.isInteger(dto[key]) || dto[key] < 0 || dto[key] > 2147483647)) {
      throw new BadRequestException('Supply a revision and four non-negative whole-number channel quantities');
    }
    const requested = allocationChannels.reduce((total,key)=>total+dto[key],0);
    return this.db.transaction('READ COMMITTED', async m => {
      // Existing warehouse writers are intentionally not blocked by allocation plans.
      // Product row lock serializes allocation edits only; each new snapshot uses committed stock.
      const [product] = await m.query('SELECT id FROM products WHERE id=$1 FOR NO KEY UPDATE',[productId]);
      if (!product) throw new NotFoundException('Product not found');
      const current = await this.availabilitySnapshot(m, productId);
      if (current.allocation.revision !== dto.expectedRevision) {
        throw new ConflictException('Allocation changed; refresh and review the current plan');
      }
      if (dto.online < current.reservation.held) throw new ConflictException('Online allocation cannot be less than active stock reservations');
      if (requested > current.totals.available) {
        throw new BadRequestException('Allocation exceeds currently available stock');
      }
      if (current.allocation.revision > 0 && allocationChannels.every(key=>current.allocation[key]===dto[key])) return current;
      await m.query(`
        INSERT INTO commerce_channel_allocation_revisions(product_id,revision,online,b2b,retail,buffer,updated_by_id)
        VALUES ($1,$2,$3,$4,$5,$6,$7)
      `, [productId,dto.expectedRevision+1,dto.online,dto.b2b,dto.retail,dto.buffer,userId]);
      return this.availabilitySnapshot(m, productId);
    });
  }

  async stock(warehouseId: number) {
    this.positiveId(warehouseId, 'warehouse');
    if (!(await this.db.query('SELECT id FROM warehouse_sites WHERE id = $1', [warehouseId])).length)
      throw new NotFoundException('Warehouse not found');
    return this.db.query(`
      SELECT l.id AS "locationId", l.code AS "locationCode", p.id AS "productId",
             p.article_number AS "articleNumber", p.name AS "productName", s.quantity
      FROM warehouse_stock s
      JOIN warehouse_locations l ON l.id = s.location_id
      JOIN products p ON p.id = s.product_id
      WHERE l.warehouse_id = $1 ORDER BY l.code, p.article_number
    `, [warehouseId]);
  }

  async movements(warehouseId: number) {
    this.positiveId(warehouseId, 'warehouse');
    if (!(await this.db.query('SELECT id FROM warehouse_sites WHERE id = $1', [warehouseId])).length)
      throw new NotFoundException('Warehouse not found');
    return this.db.query(`
      SELECT m.id::text, m.location_id AS "locationId", m.product_id AS "productId",
             m.quantity_change AS "quantityChange", m.movement_type AS "type",
             m.reference, m.notes, m.performed_by_id AS "performedById", m.created_at AS "createdAt"
      FROM warehouse_movements m WHERE m.warehouse_id = $1 ORDER BY m.id DESC LIMIT 500
    `, [warehouseId]);
  }

  async record(warehouseId: number, action: StockAction, dto: StockInput, userId: number) {
    return this.db.transaction(manager => this.recordInTransaction(manager, warehouseId, action, dto, userId));
  }

  async recordInTransaction(manager: EntityManager, warehouseId: number, action: StockAction, dto: StockInput, userId: number) {
    this.positiveId(warehouseId, 'warehouse');
    this.positiveId(dto?.locationId, 'location');
    this.positiveId(dto?.productId, 'product');
    this.positiveId(userId, 'user');
    if (!Number.isSafeInteger(dto.quantity) || dto.quantity === 0 || Math.abs(dto.quantity) > 100000)
      throw new BadRequestException('Quantity must be a non-zero whole number within 100000');
    if (action !== 'adjustment' && dto.quantity < 0)
      throw new BadRequestException('Quantity must be positive for this operation');
    if (action === 'adjustment' && !dto.notes?.trim())
      throw new BadRequestException('Adjustments require an explanation');
    if ((dto.reference?.length || 0) > 160 || (dto.notes?.length || 0) > 2000)
      throw new BadRequestException('Reference or notes too long');
    const delta = action === 'issue' ? -dto.quantity : dto.quantity;
    const location = await manager.query(`
      SELECT l.id FROM warehouse_locations l JOIN warehouse_sites w ON w.id = l.warehouse_id
      WHERE l.id = $1 AND l.warehouse_id = $2 AND l.is_active AND w.is_active
    `, [dto.locationId, warehouseId]);
    if (!location.length) throw new NotFoundException('Active warehouse location not found');
    if (!(await manager.query('SELECT id FROM products WHERE id = $1', [dto.productId])).length)
      throw new NotFoundException('Product not found');
    await manager.query(`
      INSERT INTO warehouse_stock (location_id, product_id, quantity)
      VALUES ($1, $2, 0) ON CONFLICT (location_id, product_id) DO NOTHING
    `, [dto.locationId, dto.productId]);
    const [balance] = await manager.query(
      'SELECT quantity FROM warehouse_stock WHERE location_id = $1 AND product_id = $2 FOR UPDATE',
      [dto.locationId, dto.productId],
    );
    if (balance.quantity + delta < 0) throw new BadRequestException('Insufficient warehouse stock');
    await manager.query(
      'UPDATE warehouse_stock SET quantity = quantity + $3 WHERE location_id = $1 AND product_id = $2',
      [dto.locationId, dto.productId, delta],
    );
    const [movement] = await manager.query(`
      INSERT INTO warehouse_movements
        (warehouse_id, location_id, product_id, quantity_change, movement_type, reference, notes, performed_by_id)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *
    `, [warehouseId, dto.locationId, dto.productId, delta, action, dto.reference?.trim() || null,
      dto.notes?.trim() || null, userId]);
    return { movement, quantityBefore: balance.quantity, quantityAfter: balance.quantity + delta };
  }

  // Gifts may only consume unallocated free stock. Serialize with online reservations and allocation changes
  // using their product/stock lock order, then reuse the existing audited issue path in the caller's transaction.
  async issueMarketingGiftInTransaction(manager: EntityManager, items: Array<StockInput & {warehouseId:number}>, reference: string, userId: number) {
    if (!items.length || items.some(i=>!Number.isSafeInteger(i.quantity)||i.quantity<1||i.quantity>1000) ||
      new Set(items.map(i=>`${i.productId}:${i.locationId}`)).size!==items.length)
      throw new BadRequestException('Marketing gifts require unique product/location lines and positive quantities');
    const ordered = [...items].sort((a,b)=>a.productId-b.productId || a.locationId-b.locationId);
    const productIds = [...new Set(ordered.map(i=>i.productId))];
    for (const productId of productIds) {
      const [product] = await manager.query('SELECT id,is_active FROM products WHERE id=$1 FOR NO KEY UPDATE',[productId]);
      if (!product?.is_active) throw new ConflictException('Gift product is inactive or missing');
    }
    await manager.query('SELECT location_id,product_id FROM warehouse_stock WHERE product_id=ANY($1::int[]) ORDER BY product_id,location_id FOR UPDATE',[productIds]);
    for (const productId of productIds) {
      const locations: Array<{locationId:number;warehouseId:number;free:number}> = await manager.query(`
        SELECT s.location_id AS "locationId",l.warehouse_id AS "warehouseId",
          GREATEST(s.quantity-warehouse_reserved_peak(s.location_id,s.product_id,NULL,statement_timestamp(),'infinity'::timestamptz,NULL)
            -commerce_reserved_quantity(s.location_id,s.product_id),0)::int AS free
        FROM warehouse_stock s JOIN warehouse_locations l ON l.id=s.location_id AND l.is_active
        JOIN warehouse_sites w ON w.id=l.warehouse_id AND w.is_active WHERE s.product_id=$1
      `,[productId]);
      const [plan] = await manager.query('SELECT online,b2b,retail,buffer FROM commerce_channel_allocation_revisions WHERE product_id=$1 ORDER BY revision DESC LIMIT 1',[productId]);
      const [holds] = await manager.query(`SELECT coalesce(sum(l.quantity),0)::int AS held FROM commerce_stock_reservation_lines l
        JOIN commerce_stock_reservations r USING(reference) WHERE l.product_id=$1
        AND (r.status='confirmed' OR (r.status='held' AND r.expires_at>statement_timestamp()))`,[productId]);
      const free = locations.reduce((sum,l)=>sum+Number(l.free),0);
      const allocated = plan ? Math.max(0,Number(plan.online)-Number(holds.held))+Number(plan.b2b)+Number(plan.retail)+Number(plan.buffer) : 0;
      const lines = ordered.filter(line=>line.productId===productId);
      if (lines.reduce((sum,line)=>sum+line.quantity,0)>Math.max(0,free-allocated))
        throw new ConflictException('Insufficient unallocated stock for gift product '+productId);
      for (const line of lines) {
        const loc=locations.find(l=>l.locationId===line.locationId && l.warehouseId===line.warehouseId);
        if (!loc || loc.free<line.quantity) throw new ConflictException('Insufficient unreserved stock at the selected gift location');
      }
    }
    const result: Array<{productId:number;locationId:number;movementId:string}> = [];
    for (const line of ordered) {
      const issued = await this.recordInTransaction(manager,line.warehouseId,'issue',{...line,reference,notes:'Marketing gift dispatch'},userId);
      result.push({productId:line.productId,locationId:line.locationId,movementId:String(issued.movement.id)});
    }
    return result;
  }

  async transfer(warehouseId: number, dto: { fromLocationId: number; toLocationId: number; productId: number; quantity: number; notes?: string }, userId: number) {
    this.positiveId(warehouseId, 'warehouse');
    this.positiveId(dto?.fromLocationId, 'source location');
    this.positiveId(dto?.toLocationId, 'destination location');
    this.positiveId(dto?.productId, 'product');
    this.positiveId(userId, 'user');
    if (dto.fromLocationId === dto.toLocationId) throw new BadRequestException('Select different locations');
    if (!Number.isSafeInteger(dto.quantity) || dto.quantity < 1 || dto.quantity > 100000)
      throw new BadRequestException('Invalid transfer quantity');
    if ((dto.notes?.length || 0) > 2000) throw new BadRequestException('Notes too long');
    return this.db.transaction(async manager => {
      const locations = await manager.query(`
        SELECT l.id FROM warehouse_locations l JOIN warehouse_sites w ON w.id = l.warehouse_id
        WHERE l.id = ANY($1::int[]) AND l.warehouse_id = $2 AND l.is_active AND w.is_active
      `, [[dto.fromLocationId, dto.toLocationId], warehouseId]);
      if (locations.length !== 2) throw new NotFoundException('Active locations not found in this warehouse');
      if (!(await manager.query('SELECT id FROM products WHERE id = $1', [dto.productId])).length)
        throw new NotFoundException('Product not found');
      const sorted = [dto.fromLocationId, dto.toLocationId].sort((a, b) => a - b);
      for (const id of sorted) await manager.query(`
        INSERT INTO warehouse_stock (location_id, product_id, quantity) VALUES ($1,$2,0)
        ON CONFLICT (location_id, product_id) DO NOTHING
      `, [id, dto.productId]);
      const rows: Array<{ location_id: number; quantity: number }> = [];
      for (const id of sorted) rows.push((await manager.query(
        'SELECT location_id, quantity FROM warehouse_stock WHERE location_id = $1 AND product_id = $2 FOR UPDATE',
        [id, dto.productId],
      ))[0]);
      const source = rows.find(x => x.location_id === dto.fromLocationId);
      if (!source || source.quantity < dto.quantity) throw new BadRequestException('Insufficient stock for transfer');
      await manager.query(
        'UPDATE warehouse_stock SET quantity = quantity - $3 WHERE location_id = $1 AND product_id = $2',
        [dto.fromLocationId, dto.productId, dto.quantity],
      );
      await manager.query(
        'UPDATE warehouse_stock SET quantity = quantity + $3 WHERE location_id = $1 AND product_id = $2',
        [dto.toLocationId, dto.productId, dto.quantity],
      );
      const movementIds: string[] = [];
      for (const [id, change, type] of [
        [dto.fromLocationId, -dto.quantity, 'transfer_out'],
        [dto.toLocationId, dto.quantity, 'transfer_in'],
      ] as const) {
        const [movement] = await manager.query(`
          INSERT INTO warehouse_movements
            (warehouse_id, location_id, product_id, quantity_change, movement_type, notes, performed_by_id)
          VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id::text
        `, [warehouseId, id, dto.productId, change, type, dto.notes?.trim() || null, userId]);
        movementIds.push(movement.id);
      }
      return { movementIds, quantityTransferred: dto.quantity };
    });
  }
}
