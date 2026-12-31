import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { CatalogMedia, ListingRecord, ListingVariant, Locale, emptyContent, parseListing, parseTransition, project, readiness } from './listing-policy';

import type { CatalogRotation } from '../commerce-media/catalog-rotation';

type Target = { kind: 'group' | 'sku'; id: number; label: string };
const LISTING_SQL = `SELECT id, slug, content, category, featured, sort_order AS "sortOrder",
  packed_weight_g AS "packedWeightG", packed_length_mm AS "packedLengthMm",
  packed_width_mm AS "packedWidthMm", packed_height_mm AS "packedHeightMm", state, revision,
  updated_at AS "updatedAt", published_at AS "publishedAt" FROM store_listings`;
const column = (t: Target) => t.kind === 'group' ? 'group_id' : 'product_id';
function idCheck(id: number) {
  if (!Number.isInteger(id) || id < 1 || id > 2147483647) throw new BadRequestException('Invalid target ID');
}
function unique(error: unknown) {
  const x = error as { code?: string; driverError?: { code?: string } };
  return x?.code === '23505' || x?.driverError?.code === '23505';
}

@Injectable()
export class CommerceListingsService {
  constructor(private readonly db: DataSource) {}

  private async target(m: EntityManager, kind: string, id: number, lock = false): Promise<Target> {
    idCheck(id);
    if (kind === 'product') {
      const [row] = await m.query('SELECT group_id FROM product_group_variants WHERE product_id = $1', [id]);
      if (row) return this.target(m, 'group', row.group_id, lock);
      kind = 'sku';
    }
    if (kind !== 'group' && kind !== 'sku') throw new BadRequestException('Invalid listing target');
    const [row] = await m.query('SELECT id, name FROM ' + (kind === 'group' ? 'product_groups' : 'products') +
      ' WHERE id = $1' + (lock ? ' FOR UPDATE' : ''), [id]);
    if (!row) throw new NotFoundException('Listing target not found');
    return { kind, id, label: row.name };
  }

  private async read(m: EntityManager, target: Target, lock = false) {
    const [listing]: ListingRecord[] = await m.query(LISTING_SQL + ' WHERE ' + column(target) + ' = $1' + (lock ? ' FOR UPDATE' : ''), [target.id]);
    const listingId = listing?.id ?? null;
    const variants: ListingVariant[] = await m.query(`
      SELECT p.id AS "productId", p.article_number AS "articleNumber",
        CASE WHEN v.group_id IS NULL THEN p.size ELSE v.size_label END AS "sizeLabel",
        v.color_label AS "colorLabel", p.is_active AS "isActive", pp.amount_minor AS "amountMinor",
        (s.product_id IS NOT NULL) AS selected
      FROM products p
      LEFT JOIN product_group_variants v ON v.product_id = p.id
      LEFT JOIN price_lists l ON l.code = 'EG-RETAIL-EGP' AND l.is_active AND l.channel = 'retail'
        AND l.market_code = 'EG' AND l.currency = 'EGP' AND l.tax_treatment = 'inclusive' AND l.minor_unit_exponent = 2
      LEFT JOIN product_prices pp ON pp.product_id = p.id AND pp.price_list_id = l.id
      LEFT JOIN store_listing_variants s ON s.product_id = p.id AND s.listing_id = $2
      WHERE ${target.kind === 'group' ? 'v.group_id = $1' : 'p.id = $1 AND v.group_id IS NULL'}
      ORDER BY p.id
    `, [target.id, listingId]);
    const media: CatalogMedia[] = listing ? await m.query(`
      SELECT m.id, (m.approved AND f.approved_at IS NOT NULL AND f.media_id IS NOT NULL) AS approved,
        m.is_primary AS "isPrimary", m.position, m.alt_en AS "altEn", m.alt_ar AS "altAr",
        (f.media_id IS NOT NULL) AS "hasFile", f.width, f.height,
        ARRAY(SELECT a.product_id FROM catalog_variant_media a WHERE a.listing_id=m.listing_id AND a.media_id=m.id ORDER BY a.product_id) AS "variantIds"
      FROM catalog_media m LEFT JOIN catalog_media_files f ON f.media_id=m.id
      WHERE m.listing_id = $1 ORDER BY m.position
    `, [listing.id]) : [];
    const rotations:CatalogRotation[]=listing?await m.query('SELECT id,product_id AS "productId",width,height,columns,delays,(approved_at IS NOT NULL) AS approved FROM catalog_ball_rotations WHERE listing_id=$1',[listing.id]):[];
    const selectedRows: { product_id: number }[] = listing ? await m.query('SELECT product_id FROM store_listing_variants WHERE listing_id = $1', [listing.id]) : [];
    const staleVariantIds = selectedRows.map(r => r.product_id).filter(id => !variants.some(v => v.productId === id));
    const issues = listing ? readiness(listing, variants, media, staleVariantIds.length) : ['Save a draft to check publication readiness.'];
    return { target, listing: listing ?? null, variants, media, rotations, staleVariantIds, issues,
      preview: listing ? { en: project(listing, variants, media, 'en',rotations), ar: project(listing, variants, media, 'ar',rotations) } : null };
  }

  // Staff directory: use exactly the same publication-readiness policy as the editor.
  async workspacePage(search:string, filter:string, offset:number, limit:number) {
    return this.db.transaction('REPEATABLE READ', async m => {
      const targets: (Target & {state:string|null})[] = await m.query(`
        WITH targets AS (
          SELECT 'group' AS kind,g.id,g.name AS label,l.state FROM product_groups g
            LEFT JOIN store_listings l ON l.group_id=g.id AND l.market_code='EG'
          UNION ALL
          SELECT 'sku',p.id,p.name,l.state FROM products p
            LEFT JOIN product_group_variants v ON v.product_id=p.id
            LEFT JOIN store_listings l ON l.product_id=p.id AND l.market_code='EG'
            WHERE (p.is_active AND v.product_id IS NULL) OR l.id IS NOT NULL
        )
        SELECT * FROM targets WHERE ($1='' OR strpos(lower(label),lower($1))>0)
          AND ($2='' OR ($2='missing' AND state IS NULL) OR state=$2)
        ORDER BY kind,id LIMIT $3 OFFSET $4
      `,[search,filter,limit+1,offset]);
      const items: {kind:Target['kind'];id:number;label:string;state:string;slug:string|null;category:string|null;selected:number;variants:number;issues:string[];ready:boolean}[] = [];
      for(const target of targets.slice(0,limit)) {
        const view = await this.read(m,target);
        items.push({kind:target.kind,id:target.id,label:target.label,state:view.listing?.state??'missing',
          slug:view.listing?.slug??null,category:view.listing?.category??null,
          selected:view.variants.filter(v=>v.selected).length,variants:view.variants.length,
          issues:view.issues,ready:!!view.listing&&!view.issues.length});
      }
      return {items,nextOffset:targets.length>limit?offset+limit:null};
    });
  }

  async get(kind: string, id: number) {
    return this.db.transaction('REPEATABLE READ', async m => this.read(m, await this.target(m, kind, id)));
  }

  async save(kind: string, id: number, body: unknown, userId: number) {
    idCheck(userId);
    if (kind !== 'sku' && kind !== 'group') throw new BadRequestException('Use the resolved listing target');
    const input = parseListing(body);
    try {
      return await this.db.transaction(async m => {
        const target = await this.target(m, kind, id, true);
        const current = await this.read(m, target, true);
        if ((current.listing?.revision ?? 0) !== input.revision) throw new ConflictException('Listing changed; reload before saving');
        if (current.listing && current.listing.state !== 'draft') throw new ConflictException('Return the listing to draft before editing');
        if (!current.variants.length && kind === 'sku') throw new ConflictException('This SKU now belongs to a product group. Edit the group listing instead.');
        if (input.variantIds.some(v => !current.variants.some(c => c.productId === v)))
          throw new BadRequestException('Selected SKU does not belong to this listing');
        // Legacy editors may omit optional public content; preserve it unless explicitly replaced.
        const content = {
          ...input.content,
          ...(input.content.publicSpecifications === undefined && current.listing?.content.publicSpecifications !== undefined
            ? {publicSpecifications:current.listing.content.publicSpecifications} : {}),
          ...(input.content.publicFaqs === undefined && current.listing?.content.publicFaqs !== undefined
            ? {publicFaqs:current.listing.content.publicFaqs} : {}),
        };
        const values = [input.slug, JSON.stringify(content), input.category, input.featured, input.sortOrder,
          input.packedWeightG, input.packedLengthMm, input.packedWidthMm, input.packedHeightMm, userId];
        let listingId: number;
        if (current.listing) {
          listingId = current.listing.id;
          await m.query(`UPDATE store_listings SET slug=$1, content=$2, category=$3, featured=$4, sort_order=$5,
            packed_weight_g=$6, packed_length_mm=$7, packed_width_mm=$8, packed_height_mm=$9, updated_by_id=$10,
            updated_at=NOW(), revision=revision+1 WHERE id=$11`, [...values, listingId]);
        } else {
          const [row] = await m.query(`INSERT INTO store_listings
            (slug,content,category,featured,sort_order,packed_weight_g,packed_length_mm,packed_width_mm,packed_height_mm,updated_by_id,${column(target)})
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`, [...values, id]);
          listingId = row.id;
        }
        await m.query('DELETE FROM store_listing_variants WHERE listing_id=$1 AND NOT(product_id=ANY($2::int[]))', [listingId,input.variantIds]);
        if (input.variantIds.length) await m.query('INSERT INTO store_listing_variants (listing_id,product_id) SELECT $1, unnest($2::int[]) ON CONFLICT DO NOTHING', [listingId, input.variantIds]);
        return this.read(m, target);
      });
    } catch (error) {
      if (unique(error)) throw new ConflictException('This slug or listing target is already in use');
      throw error;
    }
  }

  async transition(kind: string, id: number, body: unknown, userId: number) {
    idCheck(userId);
    if (kind !== 'group' && kind !== 'sku') throw new BadRequestException('Use the resolved listing target');
    const input = parseTransition(body);
    return this.db.transaction(async m => {
      const target = await this.target(m, kind, id, true);
      const current = await this.read(m, target, true);
      const listing = current.listing;
      if (!listing) throw new NotFoundException('Save a draft first');
      if (listing.revision !== input.revision) throw new ConflictException('Listing changed; reload before updating its status');
      if (input.state === listing.state) return current;
      if (input.state === 'published') {
        if (listing.state !== 'draft') throw new BadRequestException('Restore the listing to draft before publishing');
        if (current.issues.length) throw new BadRequestException(current.issues);
      }
      await m.query(`UPDATE store_listings SET state=$1::varchar, revision=revision+1, updated_at=NOW(), updated_by_id=$2::integer,
        published_at=CASE WHEN $1::varchar='published' THEN NOW() ELSE NULL END,
        published_by_id=CASE WHEN $1::varchar='published' THEN $2::integer ELSE NULL END WHERE id=$3`, [input.state,userId,listing.id]);
      return this.read(m, target);
    });
  }

  // Public storefront shares the same readiness policy as the staff publication workflow.
  // Caller owns the repeatable-read snapshot, including availability and media.
  // Bounded bulk reader: the public policy needs only selected variants, including
  // stale selections for the exact same readiness checks as the staff editor.
  async publishedProjectionsInTransaction(m:EntityManager,slugs:string[],locale:Locale) {
    if(locale!=='en'&&locale!=='ar')throw new BadRequestException('Invalid locale');
    const unique=[...new Set(slugs)];
    if(unique.length>400)throw new BadRequestException('Too many listings');
    const result=new Map<string,ReturnType<typeof project>>();
    if(!unique.length)return result;
    const listings:ListingRecord[]=await m.query(LISTING_SQL+" WHERE market_code='EG' AND state='published' AND slug=ANY($1::text[])",[unique]);
    if(!listings.length)return result;
    const ids=listings.map(l=>l.id);
    const variants:(ListingVariant&{listingId:number;validTarget:boolean})[]=await m.query(`
      SELECT s.listing_id AS "listingId",p.id AS "productId",p.article_number AS "articleNumber",
        CASE WHEN v.group_id IS NULL THEN p.size ELSE v.size_label END AS "sizeLabel",
        v.color_label AS "colorLabel",p.is_active AS "isActive",pp.amount_minor AS "amountMinor",true AS selected,
        COALESCE((sl.group_id IS NOT NULL AND v.group_id=sl.group_id) OR
          (sl.product_id=p.id AND v.group_id IS NULL),false) AS "validTarget"
      FROM store_listing_variants s JOIN store_listings sl ON sl.id=s.listing_id JOIN products p ON p.id=s.product_id
      LEFT JOIN product_group_variants v ON v.product_id=p.id
      LEFT JOIN price_lists l ON l.code='EG-RETAIL-EGP' AND l.is_active AND l.channel='retail'
        AND l.market_code='EG' AND l.currency='EGP' AND l.tax_treatment='inclusive' AND l.minor_unit_exponent=2
      LEFT JOIN product_prices pp ON pp.product_id=p.id AND pp.price_list_id=l.id
      WHERE s.listing_id=ANY($1::int[]) ORDER BY s.listing_id,p.id`,[ids]);
    const media:(CatalogMedia&{listingId:number})[]=await m.query(`
      SELECT m.listing_id AS "listingId",m.id,(m.approved AND f.approved_at IS NOT NULL AND f.media_id IS NOT NULL) AS approved,
        m.is_primary AS "isPrimary",m.position,m.alt_en AS "altEn",m.alt_ar AS "altAr",
        (f.media_id IS NOT NULL) AS "hasFile",f.width,f.height,
        ARRAY(SELECT a.product_id FROM catalog_variant_media a WHERE a.listing_id=m.listing_id AND a.media_id=m.id ORDER BY a.product_id) AS "variantIds"
      FROM catalog_media m LEFT JOIN catalog_media_files f ON f.media_id=m.id
      WHERE m.listing_id=ANY($1::int[]) ORDER BY m.listing_id,m.position`,[ids]);
    const rotations:(CatalogRotation&{listingId:number})[]=await m.query('SELECT listing_id AS "listingId",id,product_id AS "productId",width,height,columns,delays,true AS approved FROM catalog_ball_rotations WHERE listing_id=ANY($1::int[]) AND approved_at IS NOT NULL',[ids]);
    const byListing=<T extends {listingId:number}>(rows:T[])=>{
      const grouped=new Map<number,T[]>();
      for(const row of rows){const list=grouped.get(row.listingId);if(list)list.push(row);else grouped.set(row.listingId,[row]);}
      return grouped;
    };
    const byVariant=byListing(variants),byMedia=byListing(media),byRotation=byListing(rotations);
    for(const listing of listings){
      const selected=byVariant.get(listing.id)??[],valid=selected.filter(v=>v.validTarget),images=byMedia.get(listing.id)??[];
      if(listing.slug&&!readiness(listing,valid,images,selected.length-valid.length).length)
        result.set(listing.slug,project(listing,valid,images,locale,byRotation.get(listing.id)??[]));
    }
    return result;
  }
  async publishedProjectionInTransaction(m:EntityManager,slug:string,locale:Locale) {
    return (await this.publishedProjectionsInTransaction(m,[slug],locale)).get(slug)??null;
  }
  async publishedProjection(slug:string,locale:Locale) {
    return this.db.transaction('REPEATABLE READ',m=>this.publishedProjectionInTransaction(m,slug,locale));
  }
}

