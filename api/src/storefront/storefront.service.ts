import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { CommerceListingsService } from '../commerce-listings/commerce-listings.service';
import { CatalogProjection, Locale } from '../commerce-listings/listing-policy';
import type { RotationFrames } from '../commerce-media/catalog-rotation';
import { PublicImageVariants } from './public-image-variants';
import { MAX_GUEST_ORDER_ITEMS } from './guest-checkout-policy';
import { WarehouseService } from '../warehouse/warehouse.service';

const slugPattern=/^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const uuidPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const categories=['football','handball','lifestyle'];
type Cursor={featuredRank:number;sortOrder:number;id:number};
type PageRow={id:number;slug:string;featured_rank:number;sort_order:number};
function slugCheck(slug:string){if(typeof slug!=='string'||slug.length>120||!slugPattern.test(slug))throw new NotFoundException('Product not found');}
function localeCheck(value:unknown):Locale {
  if(value===undefined)return 'en';
  if(value!=='en'&&value!=='ar')throw new BadRequestException('Locale must be en or ar');
  return value;
}
function cursorEncode(row:PageRow){return Buffer.from(JSON.stringify({featuredRank:row.featured_rank,sortOrder:row.sort_order,id:row.id})).toString('base64url');}
function cursorDecode(value:unknown):Cursor|null{
  if(value===undefined)return null;
  try{
    if(typeof value!=='string'||value.length>160||! /^[A-Za-z0-9_-]+$/.test(value))throw Error();
    const decoded=JSON.parse(Buffer.from(value,'base64url').toString('utf8')) as Cursor;
    if(!decoded||Object.keys(decoded).length!==3||![0,1].includes(decoded.featuredRank)
      ||!Number.isInteger(decoded.sortOrder)||decoded.sortOrder<0||decoded.sortOrder>2147483647
      ||!Number.isInteger(decoded.id)||decoded.id<1||decoded.id>2147483647)throw Error();
    return decoded;
  }catch{throw new BadRequestException('Invalid catalog cursor');}
}
// The only packaging field intentionally disclosed is the assigned retail GTIN.
export function publicGtin(value: unknown): string | null {
  if(typeof value !== 'string') return null;
  const code=value.trim();
  if(!/^(?:\d{8}|\d{12}|\d{13}|\d{14})$/.test(code)||/^0+$/.test(code))return null;
  const digits=Array.from(code,Number),check=digits.pop();
  return (10-digits.reverse().reduce((s,d,i)=>s+d*(i%2===0?3:1),0)%10)%10===check?code:null;
}
export function parseCatalogQuery(raw:Record<string,unknown>){
  if(Object.keys(raw).some(k=>!['locale','category','featured','limit','cursor'].includes(k)))throw new BadRequestException('Unsupported catalog filter');
  const locale=localeCheck(raw.locale);
  if(raw.category!==undefined&&(typeof raw.category!=='string'||!categories.includes(raw.category)))throw new BadRequestException('Invalid product category');
  if(raw.featured!==undefined&&raw.featured!=='true'&&raw.featured!=='false')throw new BadRequestException('Invalid featured filter');
  if(raw.limit!==undefined&&(typeof raw.limit!=='string'||! /^(?:[1-9]|1[0-9]|2[0-4])$/.test(raw.limit)))throw new BadRequestException('Limit must be between 1 and 24');
  return {locale,category:raw.category??null,featured:raw.featured===undefined?null:raw.featured==='true',limit:raw.limit===undefined?12:Number(raw.limit),cursor:cursorDecode(raw.cursor)};
}

@Injectable()
export class StorefrontService {
  private readonly imageVariants = new PublicImageVariants();
  constructor(private readonly db:DataSource,private readonly listings:CommerceListingsService,private readonly warehouse:WarehouseService){}
  private enabled(){if(process.env.COMMERCE_STOREFRONT_ENABLED!=='true')throw new NotFoundException('Storefront not available');}
  private async getProjection(m:EntityManager,slug:string,locale:Locale){
    const p=await this.listings.publishedProjectionInTransaction(m,slug,locale);
    if(!p)throw new NotFoundException('Product not found');
    return p;
  }
  private imagePath(slug:string,id:string){return '/storefront/v1/products/'+slug+'/media/'+id;}
  private rotationPath(slug:string,r:RotationFrames){return {id:r.id,width:r.width,height:r.height,columns:r.columns,delays:r.delays,path:'/storefront/v1/products/'+slug+'/rotation/'+r.id};}
  private detailProjection(p:CatalogProjection,quantities:Map<number,number>,gtins:Map<number,string|null>){
    // p is already the explicit public projection; construct response fields again for the v1 contract.
    const media=p.media.map(i=>({id:i.id,primary:i.primary,alt:i.alt,path:this.imagePath(p.slug!,i.id),...(i.width&&i.height?{width:i.width,height:i.height}:{})}));
    return {...(p.rotation?{rotation:this.rotationPath(p.slug!,p.rotation)}:{}),slug:p.slug,market:p.market,category:p.category,featured:p.featured,name:p.name,description:p.description,
      shortDescription:p.shortDescription,seoTitle:p.seoTitle,seoDescription:p.seoDescription,
      ...(p.specifications?.length ? {specifications:p.specifications} : {}),
      ...(p.faqs?.length ? {faqs:p.faqs} : {}),
      variants:p.variants.map(v=>{
        const maxOrderQuantity=Math.min(MAX_GUEST_ORDER_ITEMS,Math.max(0,quantities.get(v.productId)??0));
        const variantMedia=(v.mediaIds??[]).flatMap(id=>{const image=media.find(i=>i.id===id);return image?[image]:[];})
          .map((image,index)=>({...image,primary:index===0}));
        return {...(v.rotation?{rotation:this.rotationPath(p.slug!,v.rotation)}:{}),productId:v.productId,size:v.size,color:v.color,gtin:gtins.get(v.productId)??null,price:v.price,
          ...(variantMedia.length?{media:variantMedia}:{}),
          availability:maxOrderQuantity>0?'in_stock':'out_of_stock',maxOrderQuantity};
      }),
      media};
  }
  private summary(p:CatalogProjection,flags:Map<number,boolean>){
    const image=p.media.find(i=>i.id===p.variants[0]?.mediaIds?.[0])??p.media.find(i=>i.primary)!;
    const amounts=p.variants.map(v=>v.price.amountMinor);
    return {...(p.rotation?{rotation:this.rotationPath(p.slug!,p.rotation)}:{}),slug:p.slug,market:p.market,category:p.category,featured:p.featured,name:p.name,shortDescription:p.shortDescription,
      price:{minAmountMinor:Math.min(...amounts),maxAmountMinor:Math.max(...amounts),currency:'EGP',minorUnitExponent:2,taxInclusive:true},
      availability:p.variants.some(v=>flags.get(v.productId))?'in_stock':'out_of_stock',
      image:{id:image.id,alt:image.alt,path:this.imagePath(p.slug!,image.id),...(image.width&&image.height?{width:image.width,height:image.height}:{})}};
  }
  async catalog(raw:Record<string,unknown>){
    this.enabled();
    const q=parseCatalogQuery(raw);
    return this.db.transaction('REPEATABLE READ',async m=>{
      // Bounded scan of published candidates. Readiness is evaluated by the same service as detail and media.
      // An invalidated listing is omitted even if its database state remains published.
      const rows:PageRow[]=await m.query(`
        SELECT id,slug,CASE WHEN featured THEN 0 ELSE 1 END AS featured_rank,sort_order
        FROM store_listings
        WHERE state='published' AND market_code='EG' AND slug IS NOT NULL
          AND ($1::text IS NULL OR category=$1) AND ($2::boolean IS NULL OR featured=$2)
          AND ($3::int IS NULL OR (CASE WHEN featured THEN 0 ELSE 1 END,sort_order,id)>($3::int,$4::int,$5::int))
        ORDER BY featured_rank,sort_order,id LIMIT $6
      `,[q.category,q.featured,q.cursor?.featuredRank??null,q.cursor?.sortOrder??null,q.cursor?.id??null,q.limit+1]);
      const candidates=rows.slice(0,q.limit);
      const bySlug=await this.listings.publishedProjectionsInTransaction(m,candidates.map(row=>row.slug),q.locale);
      const projections=candidates.flatMap(row=>{const p=bySlug.get(row.slug);return p?[p]:[];});
      const flags=await this.warehouse.onlineStockFlags(m,projections.flatMap(p=>p.variants.map(v=>v.productId)));
      return {market:'EG',locale:q.locale,items:projections.map(p=>this.summary(p,flags)),
        nextCursor:rows.length>q.limit?cursorEncode(candidates[candidates.length-1]):null};
    });
  }
  async product(slug:string,locale:unknown){
    this.enabled();slugCheck(slug);const lang=localeCheck(locale);
    return this.db.transaction('REPEATABLE READ',async m=>{
      const p=await this.getProjection(m,slug,lang);
      const quantities=await this.warehouse.onlineStockQuantities(m,p.variants.map(v=>v.productId));
      // Only selected published SKU IDs are queried; never return construction JSON,
      // packaging files, staff-only identifiers or unselected SKU barcodes.
      const rows: {id:number;barcode:string|null}[]=await m.query(
        "SELECT id, CASE WHEN jsonb_typeof(construction #> '{PackagingSpecs,barcodeEan}')='string' THEN construction #>> '{PackagingSpecs,barcodeEan}' END AS barcode FROM products WHERE id=ANY($1::int[])",
        [p.variants.map(v=>v.productId)]);
      const gtins=new Map(rows.map(row=>[row.id,publicGtin(row.barcode)]));
      return {...this.detailProjection(p,quantities,gtins),locale:lang};
    });
  }
  async rotation(slug:string,id:string,poster=false):Promise<Buffer>{
    this.enabled();slugCheck(slug);
    if(!uuidPattern.test(id))throw new NotFoundException('Rotation not found');
    return this.db.transaction('REPEATABLE READ',async m=>{
      const p=await this.getProjection(m,slug,'en');
      if(!p.variants.some(v=>v.rotation?.id===id))throw new NotFoundException('Rotation not found');
      const [row]=await m.query(`SELECT r.${poster?'poster':'data'} AS data FROM catalog_ball_rotations r JOIN store_listings s ON s.id=r.listing_id
        WHERE s.slug=$1 AND s.market_code='EG' AND s.state='published' AND r.id=$2 AND r.approved_at IS NOT NULL`,[slug,id]);
      if(!row)throw new NotFoundException('Rotation not found');return row.data;
    });
  }
  async media(slug:string,id:string,width?:number):Promise<Buffer>{
    this.enabled();slugCheck(slug);
    if(typeof id!=='string'||!uuidPattern.test(id))throw new NotFoundException('Image not found');
    const image: {data:Buffer;width:number} = await this.db.transaction('REPEATABLE READ',async m=>{
      const p=await this.getProjection(m,slug,'en');
      if(!p.media.some(i=>i.id===id))throw new NotFoundException('Image not found');
      const [row]=await m.query(`SELECT f.width FROM catalog_media_files f JOIN catalog_media cm ON cm.id=f.media_id
        JOIN store_listings sl ON sl.id=cm.listing_id WHERE sl.slug=$1 AND sl.market_code='EG' AND sl.state='published'
          AND f.media_id=$2 AND cm.approved AND f.approved_at IS NOT NULL AND f.content_type='image/webp'`,[slug,id]);
      if(!row)throw new NotFoundException('Image not found');
      const cached=width&&width<row.width?this.imageVariants.cached(id,width):undefined;
      if(cached)return {data:cached,width:0}; // already resized; do not load the original bytes
      const [original]=await m.query('SELECT data FROM catalog_media_files WHERE media_id=$1',[id]);
      if(!original)throw new NotFoundException('Image not found');
      return {data:original.data,width:row.width};
    });
    // Always check publication/approval before reading a cached derivative.
    return width && width < image.width ? this.imageVariants.get(id,width,image.data) : image.data;
  }
}
