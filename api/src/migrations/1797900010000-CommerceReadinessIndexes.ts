import {MigrationInterface,QueryRunner} from 'typeorm';
export class CommerceReadinessIndexes1797900010000 implements MigrationInterface{
 async up(q:QueryRunner){
  await q.query(`
   CREATE INDEX commerce_public_catalog_order_idx ON store_listings ((CASE WHEN featured THEN 0 ELSE 1 END),sort_order,id)
    WHERE market_code='EG' AND state='published' AND slug IS NOT NULL;
   CREATE INDEX commerce_public_catalog_category_idx ON store_listings (category,(CASE WHEN featured THEN 0 ELSE 1 END),sort_order,id)
    WHERE market_code='EG' AND state='published' AND slug IS NOT NULL;
   CREATE INDEX commerce_active_phone_order_idx ON commerce_orders(customer_phone,id)
    WHERE state IN ('awaiting_payment','confirmed');
  `);
 }
 async down(q:QueryRunner){await q.query('DROP INDEX commerce_active_phone_order_idx,commerce_public_catalog_category_idx,commerce_public_catalog_order_idx');}
}
