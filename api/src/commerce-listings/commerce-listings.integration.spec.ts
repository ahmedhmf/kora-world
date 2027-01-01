import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { DataSource, QueryRunner } from 'typeorm';
import { CreateCommerceProductGroups1797552000005 } from '../migrations/1797552000005-CreateCommerceProductGroups';
import { CreateCommerceRetailPricing1797552000003 } from '../migrations/1797552000003-CreateCommerceRetailPricing';
import { CreateCommerceStoreListings1797552000006 } from '../migrations/1797552000006-CreateCommerceStoreListings';
import { CommerceListingsService } from './commerce-listings.service';
import sharp from 'sharp';
import { CreateCatalogMediaFiles1797552000007 } from '../migrations/1797552000007-CreateCatalogMediaFiles';
import { CatalogVariantMedia1797900011000 } from '../migrations/1797900011000-CatalogVariantMedia';
import { CatalogBallRotations1797900012000 } from '../migrations/1797900012000-CatalogBallRotations';
import { CommerceMediaService } from '../commerce-media/commerce-media.service';
import { emptyContent } from './listing-policy';

const enabled = process.env.COMMERCE_PRICING_INTEGRATION_TEST === '1';
(enabled ? describe : describe.skip)('Store listings PostgreSQL rehearsal', () => {
  let db: DataSource;
  let runner: QueryRunner;
  let service: CommerceListingsService;
  let media: CommerceMediaService;
  let groupId: number;
  beforeAll(async () => {
    const host = process.env.DATABASE_HOST;
    if (process.env.DATABASE_NAME !== 'kora_test' || !host || !['localhost','127.0.0.1','::1'].includes(host) ||
        !process.env.DATABASE_USER || !process.env.DATABASE_PASSWORD) throw new Error('Explicit local kora_test connection required');
    db = new DataSource({ type: 'postgres', host, port: Number(process.env.DATABASE_PORT ?? 5432), database: 'kora_test',
      username: process.env.DATABASE_USER, password: process.env.DATABASE_PASSWORD, entities: [], synchronize: false, migrationsRun: false });
    await db.initialize();
    runner = db.createQueryRunner();
    await runner.connect();
    const [target] = await runner.query('SELECT current_database() AS db');
    if (target.db !== 'kora_test') throw new Error('Unsafe database target');
    await runner.startTransaction();
    const schema = 'commerce_listing_test_' + randomUUID().replace(/-/g,'');
    await runner.query('CREATE SCHEMA ' + schema);
    await runner.query('SET LOCAL search_path TO ' + schema);
    await runner.query('CREATE TABLE products (id INTEGER PRIMARY KEY, name TEXT, article_number TEXT, size TEXT, is_active BOOLEAN, unit_price NUMERIC, supplier_id INTEGER)');
    await runner.query('CREATE TABLE users (id INTEGER PRIMARY KEY)');
    await runner.query("INSERT INTO users VALUES (1)");
    await runner.query("INSERT INTO products VALUES (1,'Sample 5','SAMPLE-5','5',TRUE,12,1),(2,'Sample 4','SAMPLE-4','4',TRUE,10,1),(3,'Sample standalone','SAMPLE-3','3',TRUE,8,2)");
    await new CreateCommerceRetailPricing1797552000003().up(runner);
    await new CreateCommerceProductGroups1797552000005().up(runner);
    await new CreateCommerceStoreListings1797552000006().up(runner);
    await new CreateCatalogMediaFiles1797552000007().up(runner);
    await new CatalogVariantMedia1797900011000().up(runner);
    await new CatalogBallRotations1797900012000().up(runner);
    const [g] = await runner.query("INSERT INTO product_groups(name) VALUES ('Sample group') RETURNING id");
    groupId = g.id;
    await runner.query("INSERT INTO product_group_variants(product_id,group_id,size_label,color_label) VALUES (1,$1,'5','White'),(2,$1,'4','Red')",[groupId]);
    await runner.query("INSERT INTO product_prices(product_id,price_list_id,amount_minor) SELECT sku.product_id,pl.id,sku.amount_minor FROM price_lists pl CROSS JOIN (VALUES (1,319900),(2,279900)) AS sku(product_id,amount_minor) WHERE pl.code='EG-RETAIL-EGP'");
    const fixtureDb = {
      query: (sql:string,params?:unknown[])=>runner.query(sql,params),
      transaction: async (...args: unknown[]) => {
        const work = args[args.length-1] as (m: QueryRunner['manager']) => Promise<unknown>;
        await runner.query('SAVEPOINT listing_operation');
        try { const result = await work(runner.manager); await runner.query('RELEASE SAVEPOINT listing_operation'); return result; }
        catch (error) { await runner.query('ROLLBACK TO SAVEPOINT listing_operation'); await runner.query('RELEASE SAVEPOINT listing_operation'); throw error; }
      },
    } as unknown as DataSource;
    service = new CommerceListingsService(fixtureDb);
    media = new CommerceMediaService(fixtureDb);
  },30000);
  afterAll(async () => {
    try { if (runner?.isTransactionActive) await runner.rollbackTransaction(); if (runner && !runner.isReleased) await runner.release(); }
    finally { if (db?.isInitialized) await db.destroy(); }
  },30000);
  it('persists isolated draft, enforces readiness, slug uniqueness, safe projection and live eligibility', async () => {
    const original = await runner.query('SELECT * FROM products ORDER BY id');
    const base = { revision:0, slug:'Sample Derby', category:'football', featured:false, sortOrder:0,
      content:{ en:{ ...emptyContent(),name:'Sample Derby',description:'Sample' }, ar:{ ...emptyContent(),name:'كرة',description:'وصف' },publicSpecifications:{construction:{en:'Thermally bonded',ar:'ملحومة حرارياً'},foam:{en:'EVA',ar:''}},publicFaqs:{cleaning:{en:'Fixture answer',ar:'إجابة تجريبية'},storage:{en:'Draft only',ar:''}} },
      packedWeightG:null,packedLengthMm:null,packedWidthMm:null,packedHeightMm:null,variantIds:[1,2] };
    expect((await service.get('product',1)).target).toMatchObject({kind:'group',id:groupId});
    await expect(service.save('group',groupId,{...base,variantIds:[3]},1)).rejects.toThrow('does not belong');
    const saved = await service.save('group',groupId,base,1);
    expect(saved.listing?.state).toBe('draft');
    expect(saved.listing?.content.publicSpecifications).toEqual(base.content.publicSpecifications);
    expect(saved.listing?.content.publicFaqs).toEqual(base.content.publicFaqs);
    expect(saved.preview?.en.faqs).toEqual([{key:'cleaning',question:'How should I clean this ball?',answer:'Fixture answer'}]);
    expect(saved.preview?.en.specifications).toEqual([{key:'construction',label:'Construction',value:'Thermally bonded'}]);
    expect(await service.publishedProjection('sample-derby','en')).toBeNull();
    await expect(service.transition('group',groupId,{revision:1,state:'published'},1)).rejects.toThrow();
    await expect(service.save('sku',3,{...base,variantIds:[3]},1)).rejects.toThrow('slug');
    await expect(service.save('group',groupId,base,1)).rejects.toThrow('changed');
    const png=await sharp({create:{width:100,height:100,channels:3,background:'red'}}).png().toBuffer();
    const file={originalname:'sample.png',mimetype:'image/png',size:png.length,buffer:png};
    const listingId=saved.listing!.id;
    const first=await media.upload(listingId,1,1,file,1);
    expect((await service.get('group',groupId)).media[0]).toMatchObject({id:first.id,approved:false,isPrimary:true,variantIds:[1]});
    await expect(service.transition('group',groupId,{revision:2,state:'published'},1)).rejects.toThrow();
    await expect(media.image(listingId+999,first.id)).rejects.toThrow('not found');
    expect((await sharp(await media.image(listingId,first.id)).metadata()).format).toBe('webp');
    expect((await service.get('group',groupId)).preview?.en.variants[0].mediaIds).toBeUndefined();
    await expect(media.upload(listingId,2,1,file,3)).rejects.toThrow('selected variants');
    const second=await media.upload(listingId,2,1,file,2);
    await expect(media.gallery(listingId,{revision:2,items:[]},1)).rejects.toThrow('changed');
    await expect(media.gallery(listingId,{revision:3,items:[
      {id:second.id,isPrimary:true,altEn:'Second',altAr:'صورة',variantIds:[3]},
      {id:first.id,isPrimary:false,altEn:'First',altAr:''}
    ]},1)).rejects.toThrow('selected variants');
    const gallery=await media.gallery(listingId,{revision:3,items:[
      {id:second.id,isPrimary:true,altEn:'Second',altAr:'صورة',variantIds:[1,2]},
      {id:first.id,isPrimary:false,altEn:'First',altAr:''}
    ]},1);
    expect((await service.get('group',groupId)).media.map(m=>m.id)).toEqual([second.id,first.id]);
    const resaved=await service.save('group',groupId,{...base,revision:gallery.revision},1);
    expect(resaved.media.find(m=>m.id===second.id)?.variantIds).toEqual([1,2]);
    const approved=await media.approve(listingId,second.id,{revision:resaved.listing!.revision,approved:true},1);
    const removed=await media.remove(listingId,first.id,approved.revision,1);
    await expect(media.image(listingId,first.id)).rejects.toThrow('not found');
    expect(await runner.query('SELECT media_id FROM catalog_variant_media WHERE media_id=$1',[first.id])).toEqual([]);
    const pixels=Buffer.alloc(64*64*2*4);
    for(let i=0;i<64*64;i++){pixels[i*4]=255;pixels[i*4+3]=255;pixels[(64*64+i)*4+1]=255;pixels[(64*64+i)*4+3]=255;}
    const gif=await sharp(pixels,{raw:{width:64,height:128,channels:4,pageHeight:64}}).gif({delay:[100,200]}).toBuffer();
    const rotationFile={originalname:'ball.gif',mimetype:'image/gif',size:gif.length,buffer:gif};
    await expect(media.uploadRotation(listingId,removed.revision,1,rotationFile,3)).rejects.toThrow('selected variants');
    await expect(media.uploadRotation(listingId,removed.revision,1,rotationFile)).rejects.toThrow('Select a product variant');
    // Simulate an existing approved model-level GIF saved by the old software.
    const legacy=await media.uploadRotation(listingId,removed.revision,1,rotationFile,2);
    const oldApproved=await media.approveRotation(listingId,legacy.id,{revision:legacy.revision,approved:true},1);
    await runner.query('UPDATE catalog_ball_rotations SET product_id=NULL WHERE id=$1',[legacy.id]);
    expect((await service.get('group',groupId)).preview?.en.rotation).toBeUndefined();
    await expect(media.rotation(listingId+999,legacy.id)).rejects.toThrow('not found');
    const sku=await media.uploadRotation(listingId,oldApproved.revision,1,rotationFile,1);
    await expect(media.assignLegacyRotation(listingId,legacy.id,{revision:sku.revision,productId:1},1)).rejects.toThrow('already has a GIF');
    await expect(media.assignLegacyRotation(listingId,legacy.id,{revision:sku.revision,productId:3},1)).rejects.toThrow('selected variants');
    const cleared=await media.removeRotation(listingId,sku.id,sku.revision,1);
    const assigned=await media.assignLegacyRotation(listingId,legacy.id,{revision:cleared.revision,productId:1},1);
    expect((await service.get('group',groupId)).rotations).toMatchObject([{id:legacy.id,productId:1,approved:false}]);
    expect((await service.get('group',groupId)).preview?.en.rotation).toBeUndefined();
    const approvedSku=await media.approveRotation(listingId,legacy.id,{revision:assigned.revision,approved:true},1);
    const published = await service.transition('group',groupId,{revision:approvedSku.revision,state:'published'},1);
    const projection=await service.publishedProjection('sample-derby','en');
    expect(projection?.rotation).toMatchObject({id:legacy.id,width:64,height:64,columns:2,delays:[100,200]});
    expect(projection?.variants[0].rotation?.id).toBe(legacy.id);
    expect(projection?.variants[1].rotation).toBeUndefined();
    await expect(media.removeRotation(listingId,legacy.id,published.listing!.revision,1)).rejects.toThrow('draft');
    await expect(media.remove(listingId,second.id,published.listing!.revision,1)).rejects.toThrow('draft');
    await expect(new CreateCatalogMediaFiles1797552000007().down(runner)).rejects.toThrow('Catalog images exist');
    expect(published.listing?.state).toBe('published');
    expect((await service.publishedProjection('sample-derby','ar'))?.variants.map(v=>v.mediaIds)).toEqual([[second.id],[second.id]]);
    expect((await service.get('group',groupId)).media.map(m=>m.id)).toEqual([second.id]);
    await expect(new CatalogVariantMedia1797900011000().down(runner)).rejects.toThrow('Variant image assignments exist');
    expect((await service.publishedProjection('sample-derby','ar'))?.faqs).toEqual([{key:'cleaning',question:'كيف أنظف هذه الكرة؟',answer:'إجابة تجريبية'}]);
    expect((await service.publishedProjection('sample-derby','ar'))?.specifications).toEqual([{key:'construction',label:'طريقة التصنيع',value:'ملحومة حرارياً'}]);
    expect(await service.publishedProjection('sample-derby','ar')).toMatchObject({name:'كرة',variants:[{productId:1,size:'5',color:'White',price:{amountMinor:319900,currency:'EGP'}},{productId:2,size:'4',color:'Red',price:{amountMinor:279900,currency:'EGP'}}]});
    await runner.query('UPDATE products SET is_active=FALSE WHERE id=1');
    expect(await service.publishedProjection('sample-derby','en')).toBeNull();
    await runner.query('UPDATE products SET is_active=TRUE WHERE id=1');
    const draftAgain=await service.transition('group',groupId,{revision:published.listing!.revision,state:'draft'},1);
    const oneVariant=await service.save('group',groupId,{...base,revision:draftAgain.listing!.revision,variantIds:[2]},1);
    expect(oneVariant.media[0].variantIds).toEqual([2]);
    expect(oneVariant.rotations).toEqual([]);
    await service.transition('group',groupId,{revision:oneVariant.listing!.revision,state:'archived'},1);
    expect(await service.publishedProjection('sample-derby','en')).toBeNull();
    expect(await runner.query('SELECT * FROM products ORDER BY id')).toEqual(original);
    await expect(new CreateCommerceStoreListings1797552000006().down(runner)).rejects.toThrow('Store listings exist');
  });
});
