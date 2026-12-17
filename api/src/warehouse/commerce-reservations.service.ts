import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';

type Item = {productId:number; quantity:number};
type Input = {reference:string; items:Item[]};
type Action = 'confirm'|'cancel'|'fulfill';
type Line = {product_id:number;location_id:number;quantity:number;warehouse_id:number;eligible:boolean};

@Injectable()
export class CommerceReservationsService {
  constructor(private readonly db:DataSource) {}
  private reference(value:string) {
    if(typeof value!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,99}$/.test(value))
      throw new BadRequestException('Invalid reservation reference');
    return value;
  }
  private items(dto:Input):Item[] {
    if(!Array.isArray(dto?.items)||!dto.items.length||dto.items.length>50||
      dto.items.some(i=>!i||!Number.isInteger(i.productId)||i.productId<1||i.productId>2147483647||
        !Number.isInteger(i.quantity)||i.quantity<1||i.quantity>100000)||
      new Set(dto.items.map(i=>i.productId)).size!==dto.items.length)
      throw new BadRequestException('Choose 1–50 distinct SKUs and positive whole quantities');
    return dto.items.map(i=>({productId:i.productId,quantity:i.quantity})).sort((a,b)=>a.productId-b.productId);
  }
  private async lockReference(m:EntityManager,reference:string) {
    await m.query("SELECT pg_advisory_xact_lock(hashtextextended('commerce-reservation:'||$1,0))",[reference]);
  }
  private async lockProducts(m:EntityManager,items:Item[]) {
    for(const i of items){
      const [p]=await m.query('SELECT id,is_active FROM products WHERE id=$1 FOR NO KEY UPDATE',[i.productId]);
      if(!p)throw new NotFoundException('Product not found: '+i.productId);
    }
  }
  private async read(m:EntityManager,reference:string) {
    const [row]=await m.query(`SELECT reference,CASE WHEN status='held' AND expires_at<=clock_timestamp() THEN 'expired' ELSE status END AS status,
      expires_at AS "expiresAt",created_at AS "createdAt",updated_at AS "updatedAt",requested
      FROM commerce_stock_reservations WHERE reference=$1`,[reference]);
    if(!row)throw new NotFoundException('Reservation not found');
    const lines=await m.query(`SELECT l.product_id AS "productId",l.location_id AS "locationId",w.warehouse_id AS "warehouseId",l.quantity
      FROM commerce_stock_reservation_lines l JOIN warehouse_locations w ON w.id=l.location_id
      WHERE l.reference=$1 ORDER BY l.product_id,l.location_id`,[reference]);
    return {...row,lines};
  }
  get(reference:string) {
    return this.db.transaction('REPEATABLE READ',m=>this.read(m,this.reference(reference)));
  }
  async reserve(dto:Input,userId:number) {
    return this.db.transaction('READ COMMITTED',m=>this.reserveInTransaction(m,dto,userId));
  }
  // Online order creation owns the transaction and its reservation. Standalone stock endpoints
  // cannot take ownership of or mutate an order's reservation.
  async reserveInTransaction(m:EntityManager,dto:Input,userId:number|null,orderOwned=false) {
      const reference=this.reference(dto?.reference),items=this.items(dto);
      await this.lockReference(m,reference);
      const [old]=await m.query('SELECT requested,order_owned FROM commerce_stock_reservations WHERE reference=$1',[reference]);
      if(old){
        if(old.order_owned!==orderOwned)throw new ConflictException('Reservation belongs to a different workflow');
        if(!Array.isArray(old.requested)||old.requested.length!==items.length||
          items.some((i,index)=>i.productId!==old.requested[index].productId||i.quantity!==old.requested[index].quantity))
          throw new ConflictException('Reservation reference already used for different items');
        return this.read(m,reference);
      }
      await this.lockProducts(m,items);
      // Lock balances before reading any reservation/event peaks. Physical writers and event reservation creation
      // use the same physical row locks. Do not mix with product FK key-share locks.
      const locked:{location_id:number;product_id:number}[]=await m.query(`SELECT s.location_id,s.product_id FROM warehouse_stock s
        WHERE s.product_id=ANY($1::int[]) ORDER BY s.product_id,s.location_id FOR UPDATE OF s`,[items.map(i=>i.productId)]);
      const lines:{productId:number;locationId:number;quantity:number}[]=[];
      for(const i of items){
        const [plan]=await m.query(`SELECT online,b2b,retail,buffer FROM commerce_channel_allocation_revisions
          WHERE product_id=$1 ORDER BY revision DESC LIMIT 1`,[i.productId]);
        const [holds]=await m.query(`SELECT COALESCE(SUM(l.quantity),0) AS quantity
          FROM commerce_stock_reservation_lines l JOIN commerce_stock_reservations r USING(reference)
          WHERE l.product_id=$1 AND (r.status='confirmed' OR (r.status='held' AND r.expires_at>statement_timestamp()))`,[i.productId]);
        const locations=await m.query(`SELECT s.location_id,GREATEST(s.quantity-warehouse_reserved_peak(s.location_id,s.product_id,NULL,statement_timestamp(),'infinity'::timestamptz,NULL)
          -commerce_reserved_quantity(s.location_id,s.product_id),0) AS available
          FROM warehouse_stock s JOIN warehouse_locations l ON l.id=s.location_id JOIN warehouse_sites w ON w.id=l.warehouse_id
          JOIN products p ON p.id=s.product_id WHERE s.product_id=$1 AND p.is_active AND l.is_active AND w.is_active AND s.location_id=ANY($2::int[])
          ORDER BY s.location_id`,[i.productId,locked.filter(l=>l.product_id===i.productId).map(l=>l.location_id)]);
        const physicalFree=locations.reduce((sum:number,l:{available:string})=>sum+Number(l.available),0);
        const limit=plan?Math.max(0,Math.min(plan.online-Number(holds.quantity),physicalFree-plan.b2b-plan.retail-plan.buffer)):0;
        if(i.quantity>limit)throw new ConflictException('Insufficient online stock for SKU '+i.productId);
        let remaining=i.quantity;
        for(const loc of locations){
          const quantity=Math.min(remaining,Number(loc.available));
          if(quantity>0){lines.push({productId:i.productId,locationId:loc.location_id,quantity});remaining-=quantity;}
          if(!remaining)break;
        }
        if(remaining)throw new ConflictException('Insufficient physical stock for SKU '+i.productId);
      }
      await m.query(`INSERT INTO commerce_stock_reservations(reference,requested,expires_at,created_by_id,updated_by_id,order_owned)
        VALUES($1,$2::jsonb,clock_timestamp()+interval '15 minutes',$3,$3,$4)`,[reference,JSON.stringify(items),userId,orderOwned]);
      for(const l of lines){
        // Touch the locked stock version so concurrent repeatable-read reducers must retry.
        await m.query('UPDATE warehouse_stock SET quantity=quantity WHERE product_id=$1 AND location_id=$2',[l.productId,l.locationId]);
        await m.query('INSERT INTO commerce_stock_reservation_lines(reference,product_id,location_id,quantity) VALUES($1,$2,$3,$4)',
          [reference,l.productId,l.locationId,l.quantity]);
      }
      return this.read(m,reference);
  }
  async transition(ref:string,action:Action,userId:number) {
    return this.db.transaction('READ COMMITTED',m=>this.transitionInTransaction(m,ref,action,userId));
  }
  async transitionInTransaction(m:EntityManager,ref:string,action:Action,userId:number|null,orderOwned=false) {
      const reference=this.reference(ref);
      await this.lockReference(m,reference);
      const [row]=await m.query('SELECT * FROM commerce_stock_reservations WHERE reference=$1 FOR UPDATE',[reference]);
      if(!row)throw new NotFoundException('Reservation not found');
      if(row.order_owned!==orderOwned)throw new ConflictException('Use the owning order workflow for this reservation');
      const target=action==='confirm'?'confirmed':action==='cancel'?'cancelled':'fulfilled';
      if(row.status===target||(action==='confirm'&&row.status==='fulfilled'))return this.read(m,reference);
      if(row.status==='cancelled'||row.status==='fulfilled'||(action==='fulfill'&&row.status!=='confirmed'))
        throw new ConflictException('Invalid reservation transition');
      const items:Item[]=row.requested;
      await this.lockProducts(m,items);
      await m.query(`SELECT s.product_id,s.location_id FROM warehouse_stock s JOIN commerce_stock_reservation_lines r
        ON r.product_id=s.product_id AND r.location_id=s.location_id WHERE r.reference=$1
        ORDER BY s.product_id,s.location_id FOR UPDATE OF s`,[reference]);
      const [time]=await m.query('SELECT expires_at<=clock_timestamp() AS expired FROM commerce_stock_reservations WHERE reference=$1',[reference]);
      if(row.status==='held'&&time.expired){
        if(action==='cancel')return this.read(m,reference);
        throw new ConflictException('Reservation expired; do not confirm payment against it');
      }
      const lines:Line[]=await m.query(`SELECT r.product_id,r.location_id,r.quantity,l.warehouse_id,
        (p.is_active AND l.is_active AND w.is_active) AS eligible
        FROM commerce_stock_reservation_lines r JOIN products p ON p.id=r.product_id
        JOIN warehouse_locations l ON l.id=r.location_id JOIN warehouse_sites w ON w.id=l.warehouse_id
        WHERE r.reference=$1 ORDER BY r.product_id,r.location_id`,[reference]);
      if(action!=='cancel'&&lines.some(l=>!l.eligible))throw new ConflictException('Reservation contains inactive stock; review manually');
      if(action==='confirm'){
        // A hold has to remain live at the exact transition statement, not merely at transaction start.
        const [updated]=await m.query(`WITH changed AS (UPDATE commerce_stock_reservations SET status='confirmed',updated_at=clock_timestamp(),updated_by_id=$2
          WHERE reference=$1 AND status='held' AND expires_at>clock_timestamp() RETURNING reference) SELECT reference FROM changed`,[reference,userId]);
        if(!updated)throw new ConflictException('Reservation expired; do not confirm payment against it');
        for(const l of lines)await m.query('UPDATE warehouse_stock SET quantity=quantity WHERE product_id=$1 AND location_id=$2',[l.product_id,l.location_id]);
        return this.read(m,reference);
      }
      await m.query('UPDATE commerce_stock_reservations SET status=$2,updated_at=clock_timestamp(),updated_by_id=$3 WHERE reference=$1',[reference,target,userId]);
      if(action==='fulfill'){
        // Release only this hold in the same transaction before consuming its physical balance.
        for(const l of lines){
          const [balance]=await m.query('SELECT quantity FROM warehouse_stock WHERE product_id=$1 AND location_id=$2',[l.product_id,l.location_id]);
          if(!balance||balance.quantity<l.quantity)throw new ConflictException('Reserved physical stock is missing');
          await m.query('UPDATE warehouse_stock SET quantity=quantity-$3 WHERE product_id=$1 AND location_id=$2',[l.product_id,l.location_id,l.quantity]);
          await m.query(`INSERT INTO warehouse_movements(warehouse_id,location_id,product_id,quantity_change,movement_type,reference,notes,performed_by_id)
            VALUES($1,$2,$3,$4,'issue',$5,'Online reservation fulfillment',$6)`,[l.warehouse_id,l.location_id,l.product_id,-l.quantity,'WEB-'+reference,userId]);
        }
        for(const i of items){
          const [plan]=await m.query('SELECT * FROM commerce_channel_allocation_revisions WHERE product_id=$1 ORDER BY revision DESC LIMIT 1',[i.productId]);
          if(!plan||plan.online<i.quantity)throw new ConflictException('Online allocation changed; review manually');
          await m.query(`INSERT INTO commerce_channel_allocation_revisions(product_id,revision,online,b2b,retail,buffer,updated_by_id)
            VALUES($1,$2,$3,$4,$5,$6,$7)`,[i.productId,plan.revision+1,plan.online-i.quantity,plan.b2b,plan.retail,plan.buffer,userId]);
        }
      }
      return this.read(m,reference);
  }
}
