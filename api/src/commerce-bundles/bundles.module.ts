import {BadRequestException,ConflictException,Body,Controller,Get,Injectable,Module,Param,Post,Put,Query,Req,UseGuards,ParseIntPipe,Header} from '@nestjs/common';
import {DataSource} from 'typeorm';
import {AuthGuard} from '../auth/auth.guard';
import {RolesGuard} from '../auth/roles.guard';
import {Roles} from '../auth/roles.decorator';
import type {AuthenticatedRequest} from '../auth/interfaces/authenticated-request.interface';
import {CommerceListingsModule} from '../commerce-listings/commerce-listings.module';
import {CommerceListingsService} from '../commerce-listings/commerce-listings.service';
import {WarehouseModule} from '../warehouse/warehouse.module';
import {WarehouseService} from '../warehouse/warehouse.service';
import {promotionLock} from '../commerce-promotions/promotion-pricing';
import {activeBundles,bundleDiscount,bundlesEnabled} from './bundle-pricing';
const fail=():never=>{throw new BadRequestException('Invalid bundle or recommendation settings');};
const integer=(v:unknown,min=1,max=2147483647):number=>typeof v==='number'&&Number.isInteger(v)&&v>=min&&v<=max?v:fail();
const str=(v:unknown,max:number,min=0):string=>typeof v==='string'&&v.trim().length>=min&&v.trim().length<=max?v.trim():fail();
function object(v:unknown):Record<string,unknown>{return v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:fail();}
export function bundleInput(raw:unknown){
 const b=object(raw),kind=b.kind;
 if((kind!=='fixed_price'&&kind!=='percent')||typeof b.enabled!=='boolean'||!Array.isArray(b.components)||!b.components.length||b.components.length>10)return fail();
 const components=b.components.map(v=>{const c=object(v);return {listingId:integer(c.listingId),productId:integer(c.productId),quantity:integer(c.quantity,1,20)};});
 const units=components.reduce((s,c)=>s+c.quantity,0);
 if(units<2||units>20||new Set(components.map(c=>c.productId)).size!==components.length)return fail();
 return {nameEn:str(b.nameEn,120,1),nameAr:str(b.nameAr,120,1),descriptionEn:str(b.descriptionEn??'',500),descriptionAr:str(b.descriptionAr??'',500),kind:kind as 'fixed_price'|'percent',value:integer(b.value,1,kind==='percent'?10000:2147483647),enabled:b.enabled,revision:integer(b.revision,0),components};
}
@Injectable()
export class BundlesService{
 constructor(private db:DataSource,private listings:CommerceListingsService,private warehouse:WarehouseService){}
 async options(){return {listings:await this.db.query("SELECT id,slug,state FROM store_listings WHERE market_code='EG' AND slug IS NOT NULL ORDER BY slug"),products:await this.db.query(`SELECT l.id AS "listingId",p.id AS "productId",p.name,p.article_number AS "articleNumber",l.slug FROM store_listing_variants v JOIN store_listings l ON l.id=v.listing_id JOIN products p ON p.id=v.product_id WHERE l.market_code='EG' ORDER BY l.slug,p.name`)};}
 async list(){return this.db.query(`SELECT b.id,b.revision,b.name_en AS "nameEn",b.name_ar AS "nameAr",b.description_en AS "descriptionEn",b.description_ar AS "descriptionAr",b.kind,b.value,b.enabled,
 (SELECT jsonb_agg(jsonb_build_object('listingId',c.listing_id,'productId',c.product_id,'quantity',c.quantity) ORDER BY c.product_id) FROM commerce_bundle_components c WHERE c.bundle_id=b.id) AS components,
 COUNT(r.order_id)::int AS orders,COALESCE(SUM(r.sets),0)::text AS sets,COUNT(r.order_id) FILTER(WHERE o.state='cancelled')::int AS cancelled,
 COUNT(r.order_id) FILTER(WHERE o.state='fulfilled' AND s.status='delivered' AND o.payment_status='paid')::int AS "deliveredPaid",
 COALESCE(SUM(r.discount_minor) FILTER(WHERE o.state='fulfilled' AND s.status='delivered' AND o.payment_status='paid'),0)::text AS "deliveredDiscountMinor"
 FROM commerce_bundles b LEFT JOIN commerce_bundle_redemptions r ON r.bundle_id=b.id LEFT JOIN commerce_orders o ON o.id=r.order_id LEFT JOIN commerce_shipments s ON s.order_id=o.id GROUP BY b.id ORDER BY b.id DESC`);}
 async save(raw:unknown,actor:number,id?:number){
 const b=bundleInput(raw);
 return this.db.transaction(async m=>{
 await promotionLock(m);
 if(id===undefined&&b.revision!==0)return fail();
 if(id!==undefined){const [old]=await m.query('SELECT revision FROM commerce_bundles WHERE id=$1',[id]);if(!old||old.revision!==b.revision)throw new ConflictException('Bundle changed; reload');}
 let retail=0;
 for(const c of b.components){
 const [row]=await m.query("SELECT l.slug FROM store_listings l JOIN products p ON p.id=$2 WHERE l.id=$1 AND l.market_code='EG'",[c.listingId,c.productId]);if(!row)return fail();
 if(b.enabled){const p=await this.listings.publishedProjectionInTransaction(m,row.slug,'en');const v=p?.variants.find(v=>v.productId===c.productId);if(!v)throw new BadRequestException('Select published, priced variants');retail+=v.price.amountMinor*c.quantity;}
 }
 if(b.enabled&&(!bundleDiscount(b.kind,b.value,retail)||retail>2147483647))throw new BadRequestException('Bundle must provide a positive discount');
 if(b.enabled){const [r]=await m.query('SELECT count(*)::int AS count FROM commerce_bundles WHERE enabled AND ($1::int IS NULL OR id<>$1)',[id??null]);if(r.count>=200)throw new BadRequestException('Maximum 200 active bundles');}
 const values=[b.nameEn,b.nameAr,b.descriptionEn,b.descriptionAr,b.kind,b.value,b.enabled,actor];
 if(id===undefined){const [r]=await m.query('INSERT INTO commerce_bundles(name_en,name_ar,description_en,description_ar,kind,value,enabled,updated_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id',values);id=r.id;}
 else{await m.query('UPDATE commerce_bundles SET name_en=$1,name_ar=$2,description_en=$3,description_ar=$4,kind=$5,value=$6,enabled=$7,updated_by=$8,revision=revision+1,updated_at=clock_timestamp() WHERE id=$9',[...values,id]);await m.query('DELETE FROM commerce_bundle_components WHERE bundle_id=$1',[id]);}
 for(const c of b.components)await m.query('INSERT INTO commerce_bundle_components(bundle_id,listing_id,product_id,quantity) VALUES($1,$2,$3,$4)',[id,c.listingId,c.productId,c.quantity]);
 return {id};});
 }
 related(){return this.db.query('SELECT source_id AS "sourceId",target_id AS "targetId",sort_order AS "sortOrder",enabled,revision FROM commerce_related_products ORDER BY source_id,sort_order,target_id');}
 async saveRelated(raw:unknown,actor:number){const b=object(raw),source=integer(b.sourceId),target=integer(b.targetId),sort=integer(b.sortOrder,0,1000),revision=integer(b.revision,0);if(source===target||typeof b.enabled!=='boolean')return fail();
 return this.db.transaction(async m=>{await promotionLock(m);const rows=await m.query("SELECT id,state FROM store_listings WHERE id=ANY($1::int[]) AND market_code='EG'",[[source,target]]);if(rows.length!==2||b.enabled&&rows.some(r=>r.state!=='published'))return fail();
 const [old]=await m.query('SELECT revision FROM commerce_related_products WHERE source_id=$1 AND target_id=$2',[source,target]);if((old?.revision??0)!==revision)throw new ConflictException('Recommendation changed; reload');
 await m.query('INSERT INTO commerce_related_products(source_id,target_id,sort_order,enabled,updated_by) VALUES($1,$2,$3,$4,$5) ON CONFLICT(source_id,target_id) DO UPDATE SET sort_order=EXCLUDED.sort_order,enabled=EXCLUDED.enabled,updated_by=EXCLUDED.updated_by,revision=commerce_related_products.revision+1',[source,target,sort,b.enabled,actor]);return {sourceId:source,targetId:target};});}
 async public(locale:string,source:string){
 if(locale!=='en'&&locale!=='ar')return fail();
 const slugs=source?source.split(','):[];if(slugs.length>10||slugs.some(s=>s.length>120||!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s)))return fail();
 if(!bundlesEnabled())return {enabled:false,bundles:[],related:[]};
 return this.db.transaction('REPEATABLE READ',async m=>{
 const candidates=(await activeBundles(m)).filter(b=>!slugs.length||b.components.some(c=>slugs.includes(c.slug))).slice(0,30);
 const cache=new Map<string,Awaited<ReturnType<CommerceListingsService['publishedProjectionInTransaction']>>>();
 const projection=async(slug:string)=>{if(!cache.has(slug))cache.set(slug,await this.listings.publishedProjectionInTransaction(m,slug,locale));return cache.get(slug);};
 const image=(p:NonNullable<Awaited<ReturnType<typeof projection>>>)=>{const i=p.media.find(i=>i.primary);return i?{path:'/storefront/v1/products/'+p.slug+'/media/'+i.id,alt:i.alt}:null;};
 const relatedRows:{slug:string}[]=slugs.length?await m.query(`SELECT t.slug FROM commerce_related_products r JOIN store_listings s ON s.id=r.source_id JOIN store_listings t ON t.id=r.target_id WHERE r.enabled AND s.slug=ANY($1::text[]) AND NOT(t.slug=ANY($1::text[])) AND s.state='published' AND t.state='published' GROUP BY t.slug ORDER BY min(r.sort_order),t.slug LIMIT 12`,[slugs]):[];
 for(const slug of new Set([...candidates.flatMap(b=>b.components.map(c=>c.slug)),...relatedRows.map(r=>r.slug)]))await projection(slug);
 const quantities=await this.warehouse.onlineStockQuantities(m,[...new Set([...cache.values()].flatMap(p=>p?.variants.map(v=>v.productId)??[]))]);
 const bundles=candidates.flatMap(b=>{
 const components=b.components.flatMap(c=>{const p=cache.get(c.slug),v=p?.variants.find(v=>v.productId===c.productId);if(!p||!v)return [];return [{slug:c.slug,productId:c.productId,quantity:c.quantity,name:p.name,size:v.size,color:v.color,unitPriceMinor:v.price.amountMinor,maxOrderQuantity:Math.min(20,quantities.get(c.productId)??0),image:image(p)}];});
 if(components.length!==b.components.length)return [];
 const retailMinor=components.reduce((s,c)=>s+c.quantity*c.unitPriceMinor,0),discountMinor=bundleDiscount(b.kind,b.value,retailMinor);
 const maxSets=Math.min(Math.floor(20/components.reduce((s,c)=>s+c.quantity,0)),...components.map(c=>Math.floor(c.maxOrderQuantity/c.quantity)));
 return maxSets>0&&discountMinor>0&&retailMinor<=2147483647?[{id:b.id,name:locale==='ar'?b.nameAr:b.nameEn,description:locale==='ar'?b.descriptionAr:b.descriptionEn,retailMinor,priceMinor:retailMinor-discountMinor,discountMinor,maxSets,components}]:[];}).slice(0,12);
 const related=relatedRows.flatMap(r=>{const p=cache.get(r.slug);if(!p)return [];const variants=p.variants.filter(v=>(quantities.get(v.productId)??0)>0);return variants.length?[{slug:r.slug,name:p.name,image:image(p),priceMinor:Math.min(...variants.map(v=>v.price.amountMinor)),variantCount:p.variants.length,...(p.variants.length===1?{quickAdd:{slug:r.slug,productId:variants[0].productId,quantity:1,name:p.name,size:variants[0].size,color:variants[0].color,unitPriceMinor:variants[0].price.amountMinor,maxOrderQuantity:Math.min(20,quantities.get(variants[0].productId)??0),image:image(p)}}:{})}]:[];}).slice(0,6);
 return {enabled:true,bundles,related};});
 }
}
@Controller('commerce-bundles') @UseGuards(AuthGuard,RolesGuard) @Roles('admin','employee')
class BundlesController{
 constructor(private s:BundlesService){}
 @Get() list(){return this.s.list();}
 @Get('options') options(){return this.s.options();}
 @Get('related') related(){return this.s.related();}
 @Post('related') @Roles('admin') saveRelated(@Body() b:unknown,@Req() r:AuthenticatedRequest){return this.s.saveRelated(b,r.user.sub);}
 @Post() @Roles('admin') create(@Body() b:unknown,@Req() r:AuthenticatedRequest){return this.s.save(b,r.user.sub);}
 @Put(':id') @Roles('admin') update(@Param('id',ParseIntPipe) id:number,@Body() b:unknown,@Req() r:AuthenticatedRequest){return this.s.save(b,r.user.sub,id);}
}
@Controller('storefront/v1/merchandising')
class PublicMerchandisingController{
 constructor(private s:BundlesService){}
 @Get() @Header('Cache-Control','no-store') get(@Query('locale') locale='en',@Query('slugs') slugs=''){if(typeof locale!=='string'||typeof slugs!=='string')return fail();return this.s.public(locale,slugs);}
}
@Module({imports:[CommerceListingsModule,WarehouseModule],controllers:[BundlesController,PublicMerchandisingController],providers:[BundlesService]})
export class BundlesModule{}
