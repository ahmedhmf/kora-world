import {BadRequestException,ConflictException,Controller,Get,Post,Put,Body,Param,ParseIntPipe,Req,UseGuards,Injectable} from '@nestjs/common';
import {DataSource} from 'typeorm';
import {AuthGuard} from '../auth/auth.guard';
import {RolesGuard} from '../auth/roles.guard';
import {Roles} from '../auth/roles.decorator';
import type {AuthenticatedRequest} from '../auth/interfaces/authenticated-request.interface';
import {promotionCode,promotionLock} from './promotion-pricing';

const fail=()=>{throw new BadRequestException('Invalid promotion settings');};
const int=(n:unknown,min:number,max:number,optional=false):number|null=>{
 if(optional&&(n===null||n===undefined))return null;
 if(typeof n!=='number'||!Number.isInteger(n)||n<min||n>max)return fail();
 return n;
};
const text=(n:unknown,max:number):string=>typeof n==='string'&&n.trim().length>0&&n.trim().length<=max&&!/[\x00-\x1f\x7f]/.test(n)?n.trim():fail();
const date=(v:unknown)=>{if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/.test(v)||!Number.isFinite(Date.parse(v)))return fail();return new Date(v).toISOString();};
export function promotionInput(raw:unknown){
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return fail();
 const b=raw as Record<string,unknown>,name=text(b.name,120),code=promotionCode(b.code)??null;
 const kind=b.kind,scope=b.scope;
 if(!['percent','fixed','free_shipping'].includes(String(kind))||!['all','category','listing','sku'].includes(String(scope))||typeof b.enabled!=='boolean')return fail();
 const value=int(b.value,kind==='free_shipping'?0:1,kind==='percent'?10000:kind==='free_shipping'?0:2147483647)!;
 const min=int(b.minSubtotalMinor,0,2147483647)!,cap=int(b.maxDiscountMinor,1,2147483647,true);
 const category=scope==='category'?text(b.category,12):null,slug=scope==='listing'?text(b.listingSlug,120):null;
 if(category&&!['football','handball','lifestyle'].includes(category)||slug&&!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug))return fail();
 if(scope==='sku'&&(!Array.isArray(b.skuIds)||!b.skuIds.length||b.skuIds.length>200))return fail();
 const skuIds=scope==='sku'?[...new Set((b.skuIds as unknown[]).map(v=>int(v,1,2147483647)!))].sort((a,b)=>a-b):[];
 const start=date(b.startsAt),end=date(b.endsAt),uses=int(b.maxUses,1,1000000,true),phone=int(b.perPhone,1,1000,true),campaign=int(b.campaignId,1,2147483647,true);
 if(start>=end||kind==='free_shipping'&&cap!==null||!code&&phone!==null||uses!==null&&phone!==null&&phone>uses)return fail();
 return {name,code,kind,scope,value,min,cap,category,slug,skuIds,start,end,uses,phone,campaign,enabled:b.enabled,revision:int(b.revision,0,2147483647)!};
}
@Injectable()
export class PromotionsService{
 constructor(private readonly db:DataSource){}
 async list(){
  return this.db.query(`SELECT p.id,p.name,p.code,p.kind,p.value,p.scope,p.category,p.listing_slug AS "listingSlug",p.sku_ids AS "skuIds",
    p.min_subtotal_minor AS "minSubtotalMinor",p.max_discount_minor AS "maxDiscountMinor",p.starts_at AS "startsAt",p.ends_at AS "endsAt",
    p.max_uses AS "maxUses",p.per_phone AS "perPhone",p.enabled,p.campaign_id AS "campaignId",c.name AS "campaignName",p.revision,
    COUNT(r.order_id)::int AS redemptions,COUNT(r.order_id) FILTER(WHERE o.state='fulfilled' AND s.status='delivered' AND o.payment_status='paid')::int AS "deliveredPaid",
    COALESCE(SUM(r.discount_minor::bigint+r.shipping_discount_minor) FILTER(WHERE o.state='fulfilled' AND s.status='delivered' AND o.payment_status='paid'),0)::text AS "deliveredDiscountMinor",
    COALESCE(SUM(o.subtotal_minor-o.discount_minor) FILTER(WHERE o.state='fulfilled' AND s.status='delivered' AND o.payment_status='paid'),0)::text AS "deliveredRevenueMinor"
    FROM commerce_promotions p LEFT JOIN marketing_campaigns c ON c.id=p.campaign_id LEFT JOIN commerce_promotion_redemptions r ON r.promotion_id=p.id
    LEFT JOIN commerce_orders o ON o.id=r.order_id LEFT JOIN commerce_shipments s ON s.order_id=o.id GROUP BY p.id,c.name ORDER BY p.id DESC`);
 }
 async options(){
   const [products,listings,campaigns]=await Promise.all([
    this.db.query('SELECT id,name,article_number AS "articleNumber" FROM products WHERE is_active ORDER BY name,id'),
    this.db.query("SELECT slug FROM store_listings WHERE market_code='EG' AND slug IS NOT NULL ORDER BY slug"),
    this.db.query('SELECT id,name FROM marketing_campaigns ORDER BY id DESC')]);
   return {products,listings,campaigns};
 }
 async save(raw:unknown,userId:number,id?:number){
  const b=promotionInput(raw);
  try{return await this.db.transaction('READ COMMITTED',async m=>{
   await promotionLock(m);
   if(b.skuIds.length){const rows=await m.query('SELECT id FROM products WHERE id=ANY($1::int[]) AND is_active',[b.skuIds]);if(rows.length!==b.skuIds.length)throw new BadRequestException('Select active variants');}
   if(b.slug&&!(await m.query("SELECT 1 FROM store_listings WHERE market_code='EG' AND slug=$1",[b.slug])).length)throw new BadRequestException('Listing not found');
   if(b.campaign&&!(await m.query('SELECT 1 FROM marketing_campaigns WHERE id=$1',[b.campaign])).length)throw new BadRequestException('Campaign not found');
   const values=[b.name,b.code,b.kind,b.value,b.min,b.cap,b.scope,b.category,b.slug,b.skuIds,b.start,b.end,b.uses,b.phone,b.enabled,b.campaign,userId];
   if(id===undefined){
    if(b.revision!==0)throw new ConflictException('Refresh promotion');
    const [row]=await m.query(`INSERT INTO commerce_promotions(name,code,kind,value,min_subtotal_minor,max_discount_minor,scope,category,listing_slug,sku_ids,starts_at,ends_at,max_uses,per_phone,enabled,campaign_id,updated_by)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) RETURNING id`,values);
    return row;
   }
   const [old]=await m.query('SELECT revision,code,campaign_id FROM commerce_promotions WHERE id=$1',[id]);
   if(!old||old.revision!==b.revision)throw new ConflictException('Promotion changed; reload');
   // Preserve code and attribution after any redemptions.
   if((old.code!==b.code||old.campaign_id!==b.campaign)&&(await m.query('SELECT 1 FROM commerce_promotion_redemptions WHERE promotion_id=$1 LIMIT 1',[id])).length)throw new ConflictException('Code and campaign are frozen after first use');
   await m.query(`UPDATE commerce_promotions SET name=$1,code=$2,kind=$3,value=$4,min_subtotal_minor=$5,max_discount_minor=$6,scope=$7,category=$8,listing_slug=$9,sku_ids=$10,starts_at=$11,ends_at=$12,max_uses=$13,per_phone=$14,enabled=$15,campaign_id=$16,updated_by=$17,revision=revision+1,updated_at=clock_timestamp() WHERE id=$18`,[...values,id]);
   return {id};
  });}catch(e){if((e as {code?:string})?.code==='23505')throw new ConflictException('Promotion code already exists');throw e;}
 }
}
@Controller('commerce-promotions')
@UseGuards(AuthGuard,RolesGuard)
@Roles('admin','employee')
export class PromotionsController{
 constructor(private readonly service:PromotionsService){}
 @Get() list(){return this.service.list();}
 @Get('options') options(){return this.service.options();}
 @Post() @Roles('admin') create(@Body() body:unknown,@Req() req:AuthenticatedRequest){return this.service.save(body,req.user.sub);}
 @Put(':id') @Roles('admin') update(@Param('id',ParseIntPipe) id:number,@Body() body:unknown,@Req() req:AuthenticatedRequest){return this.service.save(body,req.user.sub,id);}
}
