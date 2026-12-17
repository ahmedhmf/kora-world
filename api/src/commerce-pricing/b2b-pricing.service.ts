import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { parseRetailPriceInput, positiveInteger } from './commerce-pricing.service';

export type B2bPriceTier = '50_plus' | '100_plus' | 'bulk';

export interface B2bPriceView {
  priceListId: number;
  code: string;
  name: string;
  marketCode: string;
  currency: string;
  minorUnitExponent: number;
  taxTreatment: 'inclusive' | 'exclusive' | 'unconfirmed';
  tier: B2bPriceTier;
  minimumQuantity: number | null;
  manualOnly: boolean;
  amountMinor: number | null;
  updatedAt: Date | null;
}

function parseTier(value: unknown): B2bPriceTier {
  if (value !== '50_plus' && value !== '100_plus' && value !== 'bulk') {
    throw new BadRequestException('Unknown B2B price tier');
  }
  return value;
}

// Separate table, wholesale lists only. Bulk is manual-only with no threshold.
// No order aggregation or automatic tier selection is implemented in Phase 1.
const VIEW_SQL = `
  SELECT l.id AS "priceListId", l.code, l.name, l.market_code AS "marketCode",
         l.currency, l.minor_unit_exponent AS "minorUnitExponent",
         l.tax_treatment AS "taxTreatment", t.tier,
         t.minimum_quantity AS "minimumQuantity", t.manual_only AS "manualOnly",
         p.amount_minor AS "amountMinor", p.updated_at AS "updatedAt"
  FROM products s CROSS JOIN price_lists l
  CROSS JOIN (VALUES ('50_plus', 50, FALSE, 1),
                     ('100_plus', 100, FALSE, 2),
                     ('bulk', NULL::INTEGER, TRUE, 3))
    AS t(tier, minimum_quantity, manual_only, sort_order)
  LEFT JOIN product_b2b_prices p
    ON p.product_id = s.id AND p.price_list_id = l.id AND p.tier = t.tier
  WHERE s.id = $1 AND l.is_active AND l.channel = 'wholesale'
`;

@Injectable()
export class B2bPricingService {
  constructor(private readonly db: DataSource) {}

  async list(productId: number): Promise<B2bPriceView[]> {
    positiveInteger(productId, 'productId');
    const [product] = await this.db.query('SELECT id FROM products WHERE id = $1', [productId]);
    if (!product) throw new NotFoundException('Product not found');
    return this.db.query(VIEW_SQL + ' ORDER BY l.market_code, l.currency, l.id, t.sort_order', [productId]);
  }

  async set(productId: number, priceListId: number, tierInput: unknown, body: unknown, userId: number): Promise<B2bPriceView> {
    positiveInteger(productId, 'productId');
    positiveInteger(priceListId, 'priceListId');
    positiveInteger(userId, 'userId');
    const tier = parseTier(tierInput);
    const amountMinor = parseRetailPriceInput(body);
    return this.db.transaction(async manager => {
      const [product] = await manager.query(
        'SELECT id, is_active FROM products WHERE id = $1 FOR SHARE', [productId],
      );
      if (!product) throw new NotFoundException('Product not found');
      if (!product.is_active) throw new BadRequestException('Product is inactive');
      const [list] = await manager.query(
        "SELECT id FROM price_lists WHERE id = $1 AND is_active AND channel = 'wholesale' FOR SHARE",
        [priceListId],
      );
      if (!list) throw new NotFoundException('Active B2B price list not found');
      await manager.query(`
        INSERT INTO product_b2b_prices (product_id, price_list_id, tier, amount_minor, created_by_id, updated_by_id)
        VALUES ($1, $2, $3, $4, $5, $5)
        ON CONFLICT (product_id, price_list_id, tier) DO UPDATE
        SET amount_minor = EXCLUDED.amount_minor, updated_by_id = EXCLUDED.updated_by_id, updated_at = NOW()
      `, [productId, priceListId, tier, amountMinor, userId]);
      const [price] = await manager.query(VIEW_SQL + ' AND l.id = $2 AND t.tier = $3', [productId, priceListId, tier]);
      return price;
    });
  }
}
