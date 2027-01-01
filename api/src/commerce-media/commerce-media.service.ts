import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DataSource, EntityManager } from 'typeorm';
import { sanitizeRotation } from './catalog-rotation';
import { CatalogUpload, MAX_IMAGES, sanitizeImage } from './catalog-image';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function positive(value: unknown): asserts value is number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 2147483647) throw new BadRequestException('Invalid ID or revision');
}
function uuid(value: unknown): asserts value is string {
  if (typeof value !== 'string' || !UUID.test(value)) throw new BadRequestException('Invalid catalog image ID');
}
function object(value: unknown, fields: string[]) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(k=>!fields.includes(k)))
    throw new BadRequestException('Invalid catalog media fields');
  return value as Record<string,unknown>;
}
function alt(value: unknown) {
  if (typeof value !== 'string' || value.length > 200 || /[\u0000-\u001f\u007f]/u.test(value))
    throw new BadRequestException('Alt text must be at most 200 characters');
  return value.trim();
}
export function parseGallery(body: unknown) {
  const x = object(body,['revision','items']); positive(x.revision);
  if (!Array.isArray(x.items) || x.items.length > MAX_IMAGES) throw new BadRequestException('Invalid image gallery');
  const items = x.items.map(value=>{
    const v=object(value,['id','isPrimary','altEn','altAr','variantIds']); uuid(v.id);
    if (typeof v.isPrimary !== 'boolean') throw new BadRequestException('Invalid primary image flag');
    let variantIds:number[] | undefined;
    if (Object.hasOwn(v,'variantIds')) {
      if (!Array.isArray(v.variantIds) || v.variantIds.length>1000) throw new BadRequestException('Invalid image variant IDs');
      variantIds=v.variantIds.map(id=>{positive(id);return id;});
      if (new Set(variantIds).size!==variantIds.length) throw new BadRequestException('Duplicate image variant ID');
    }
    return {id:v.id,isPrimary:v.isPrimary,altEn:alt(v.altEn),altAr:alt(v.altAr),...(variantIds!==undefined?{variantIds}:{})};
  });
  if (new Set(items.map(i=>i.id)).size !== items.length || items.filter(i=>i.isPrimary).length > 1)
    throw new BadRequestException('Duplicate image or multiple primary images');
  return { revision:x.revision,items };
}
@Injectable()
export class CommerceMediaService {
  constructor(private readonly db: DataSource) {}
  private async lock(m:EntityManager,listingId:number,revision:number,userId:number) {
    positive(listingId);positive(revision);positive(userId);
    const [listing] = await m.query('SELECT id,state,revision FROM store_listings WHERE id=$1 FOR UPDATE',[listingId]);
    if (!listing) throw new NotFoundException('Store listing not found');
    if (listing.revision !== revision) throw new ConflictException('Listing changed; reload before editing media');
    if (listing.state !== 'draft') throw new ConflictException('Return the listing to draft before editing images');
  }
  private async bump(m:EntityManager,listingId:number,userId:number) {
    await m.query('UPDATE store_listings SET revision=revision+1,updated_at=NOW(),updated_by_id=$2 WHERE id=$1',[listingId,userId]);
    const [row] = await m.query('SELECT revision FROM store_listings WHERE id=$1',[listingId]);
    return {revision:row.revision as number};
  }
  private async owned(m:EntityManager,listingId:number,mediaId:string) {
    uuid(mediaId);
    const [row] = await m.query('SELECT id FROM catalog_media WHERE listing_id=$1 AND id=$2',[listingId,mediaId]);
    if (!row) throw new NotFoundException('Catalog image not found');
  }
  private async validateVariants(m:EntityManager,listingId:number,ids:number[]) {
    if (!ids.length) return;
    const rows:{product_id:number}[]=await m.query('SELECT product_id FROM store_listing_variants WHERE listing_id=$1 AND product_id=ANY($2::int[])',[listingId,ids]);
    if (rows.length!==ids.length) throw new BadRequestException('Assign images only to selected variants of this listing');
  }
  private async assign(m:EntityManager,listingId:number,mediaId:string,ids:number[]) {
    await m.query('DELETE FROM catalog_variant_media WHERE listing_id=$1 AND media_id=$2',[listingId,mediaId]);
    if (ids.length) await m.query('INSERT INTO catalog_variant_media(listing_id,media_id,product_id) SELECT $1,$2,unnest($3::int[])',[listingId,mediaId,ids]);
  }
  async upload(listingId:number,revision:number,userId:number,file:CatalogUpload|undefined,productId?:number) {
    // Decode outside the transaction; validate listing/revision again under lock before writing.
    positive(listingId);positive(revision);positive(userId);
    if (productId!==undefined) positive(productId);
    const image=await sanitizeImage(file);
    return this.db.transaction(async m=>{
      await this.lock(m,listingId,revision,userId);
      if (productId!==undefined) await this.validateVariants(m,listingId,[productId]);
      const [row] = await m.query('SELECT count(*)::int AS count,COALESCE(max(position),-1)::int AS last FROM catalog_media WHERE listing_id=$1',[listingId]);
      if (row.count >= MAX_IMAGES) throw new BadRequestException('A listing can have at most 12 images');
      const id=randomUUID();
      await m.query('INSERT INTO catalog_media(id,listing_id,position,is_primary) VALUES($1,$2,$3,$4)',[id,listingId,row.last+1,row.count===0]);
      await m.query('INSERT INTO catalog_media_files(media_id,content_type,width,height,data,uploaded_by_id) VALUES($1,$2,$3,$4,$5,$6)',
        [id,image.contentType,image.width,image.height,image.data,userId]);
      if (productId!==undefined) await this.assign(m,listingId,id,[productId]);
      return {...await this.bump(m,listingId,userId),id};
    });
  }
  async gallery(listingId:number,body:unknown,userId:number) {
    const input=parseGallery(body);
    return this.db.transaction(async m=>{
      await this.lock(m,listingId,input.revision,userId);
      const rows:{id:string}[]=await m.query('SELECT id FROM catalog_media WHERE listing_id=$1',[listingId]);
      if (rows.length!==input.items.length || input.items.some(i=>!rows.some(r=>r.id===i.id)))
        throw new ConflictException('Gallery changed or contains an image from another listing; reload');
      await this.validateVariants(m,listingId,[...new Set(input.items.flatMap(i=>i.variantIds??[]))]);
      // Temporary positions avoid unique-index collisions when swapping two rows.
      await m.query('UPDATE catalog_media SET position=position+100000, is_primary=FALSE WHERE listing_id=$1',[listingId]);
      for (const [position,item] of input.items.entries()) {
        await m.query('UPDATE catalog_media SET position=$3,is_primary=$4,alt_en=$5,alt_ar=$6 WHERE listing_id=$1 AND id=$2',
          [listingId,item.id,position,item.isPrimary,item.altEn,item.altAr]);
        // Omitted by legacy editors: preserve the existing assignments.
        if (item.variantIds!==undefined) await this.assign(m,listingId,item.id,item.variantIds);
      }
      return this.bump(m,listingId,userId);
    });
  }
  async approve(listingId:number,mediaId:string,body:unknown,userId:number) {
    const x=object(body,['revision','approved']);positive(x.revision);
    if (typeof x.approved!=='boolean') throw new BadRequestException('Approved must be boolean');
    return this.db.transaction(async m=>{
      await this.lock(m,listingId,x.revision as number,userId);
      await this.owned(m,listingId,mediaId);
      const rows=await m.query('SELECT media_id FROM catalog_media_files WHERE media_id=$1',[mediaId]);
      if (!rows.length) throw new BadRequestException('This metadata-only image must be removed and uploaded again');
      await m.query('UPDATE catalog_media SET approved=$2 WHERE id=$1',[mediaId,x.approved]);
      await m.query('UPDATE catalog_media_files SET approved_by_id=CASE WHEN $2::boolean THEN $3::integer ELSE NULL END,approved_at=CASE WHEN $2 THEN NOW() ELSE NULL END WHERE media_id=$1',
        [mediaId,x.approved,userId]);
      return this.bump(m,listingId,userId);
    });
  }
  async remove(listingId:number,mediaId:string,revision:number,userId:number) {
    return this.db.transaction(async m=>{
      await this.lock(m,listingId,revision,userId);
      await this.owned(m,listingId,mediaId);
      await m.query('DELETE FROM catalog_media WHERE id=$1 AND listing_id=$2',[mediaId,listingId]);
      // No automatic promotion/approval: staff select the replacement primary image explicitly.
      return this.bump(m,listingId,userId);
    });
  }
  async uploadRotation(listingId:number,revision:number,userId:number,file:CatalogUpload|undefined,productId?:number) {
    positive(listingId);positive(revision);positive(userId);
    if(productId===undefined)throw new BadRequestException('Select a product variant for this GIF');
    positive(productId);
    const asset=await sanitizeRotation(file);
    return this.db.transaction(async m=>{
      await this.lock(m,listingId,revision,userId);
      await this.validateVariants(m,listingId,[productId]);
      // Replacing an upload creates a new ID and requires fresh approval.
      await m.query('DELETE FROM catalog_ball_rotations WHERE listing_id=$1 AND product_id IS NOT DISTINCT FROM $2::integer',[listingId,productId??null]);
      const id=randomUUID();
      await m.query('INSERT INTO catalog_ball_rotations(id,listing_id,product_id,width,height,columns,delays,data,poster,uploaded_by_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
        [id,listingId,productId??null,asset.width,asset.height,asset.columns,asset.delays,asset.data,asset.poster,userId]);
      return {...await this.bump(m,listingId,userId),id};
    });
  }
  async assignLegacyRotation(listingId:number,id:string,body:unknown,userId:number){
    const x=object(body,['revision','productId']);positive(x.revision);positive(x.productId);uuid(id);
    const revision=x.revision,productId=x.productId;
    return this.db.transaction(async m=>{
      await this.lock(m,listingId,revision,userId);
      await this.validateVariants(m,listingId,[productId]);
      const [legacy]=await m.query('SELECT id FROM catalog_ball_rotations WHERE listing_id=$1 AND id=$2 AND product_id IS NULL',[listingId,id]);
      if(!legacy)throw new NotFoundException('Unassigned rotation not found');
      const [occupied]=await m.query('SELECT id FROM catalog_ball_rotations WHERE listing_id=$1 AND product_id=$2',[listingId,productId]);
      if(occupied)throw new ConflictException('This variant already has a GIF. Remove it before assigning the saved GIF.');
      // Do not guess its colour or inherit the approval of an unassigned asset.
      await m.query('UPDATE catalog_ball_rotations SET product_id=$3,approved_at=NULL,approved_by_id=NULL WHERE listing_id=$1 AND id=$2',[listingId,id,productId]);
      return this.bump(m,listingId,userId);
    });
  }
  async approveRotation(listingId:number,id:string,body:unknown,userId:number){
    const x=object(body,['revision','approved']);positive(x.revision);uuid(id);
    if(typeof x.approved!=='boolean')throw new BadRequestException('Approved must be boolean');
    return this.db.transaction(async m=>{
      await this.lock(m,listingId,x.revision as number,userId);
      const [row]=await m.query('SELECT id FROM catalog_ball_rotations WHERE listing_id=$1 AND id=$2 AND product_id IS NOT NULL',[listingId,id]);
      if(!row)throw new NotFoundException('Assigned rotation not found');
      await m.query('UPDATE catalog_ball_rotations SET approved_at=CASE WHEN $3::boolean THEN NOW() ELSE NULL END,approved_by_id=CASE WHEN $3::boolean THEN $4::integer ELSE NULL END WHERE listing_id=$1 AND id=$2',[listingId,id,x.approved,userId]);
      return this.bump(m,listingId,userId);
    });
  }
  async removeRotation(listingId:number,id:string,revision:number,userId:number){
    uuid(id);
    return this.db.transaction(async m=>{
      await this.lock(m,listingId,revision,userId);
      const [row]=await m.query('SELECT id FROM catalog_ball_rotations WHERE listing_id=$1 AND id=$2',[listingId,id]);
      if(!row)throw new NotFoundException('Rotation not found');
      await m.query('DELETE FROM catalog_ball_rotations WHERE listing_id=$1 AND id=$2',[listingId,id]);
      return this.bump(m,listingId,userId);
    });
  }
  async rotation(listingId:number,id:string,poster=false):Promise<Buffer>{
    positive(listingId);uuid(id);
    const [row]=await this.db.query('SELECT '+(poster?'poster':'data')+' AS data FROM catalog_ball_rotations WHERE listing_id=$1 AND id=$2',[listingId,id]);
    if(!row)throw new NotFoundException('Rotation not found');return row.data;
  }
  async image(listingId:number,mediaId:string):Promise<Buffer> {
    positive(listingId);uuid(mediaId);
    const [row]=await this.db.query('SELECT f.data FROM catalog_media_files f JOIN catalog_media m ON m.id=f.media_id WHERE m.listing_id=$1 AND m.id=$2 AND f.content_type=\'image/webp\'',[listingId,mediaId]);
    if (!row) throw new NotFoundException('Catalog image not found');
    return row.data;
  }
}
