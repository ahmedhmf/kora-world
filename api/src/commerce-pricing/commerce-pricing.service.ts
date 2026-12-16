import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';

const MAX_INT = 2147483647;

export interface RetailPriceView {
  priceListId: number;
  code: string;
  name: string;
  marketCode: string;
  currency: string;
  minorUnitExponent: number;
  taxTreatment: 'inclusive' | 'exclusive' | 'unconfirmed';
  amountMinor: number | null;
  priceReady: boolean;
  updatedAt: Date | null;
}

export function positiveInteger(value: unknown, field: string): asserts value is number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0 || value > MAX_INT) {
    throw new BadRequestException(field + ' must be a positive 32-bit integer');
  }
}

export function parseRetailPriceInput(body: unknown): number {
  if (typeof body !== 'object' || body === null || Array.isArray(body) ||
      Object.keys(body).length !== 1 || !Object.hasOwn(body, 'amountMinor')) {
    throw new BadRequestException('Provide only amountMinor; currency is determined by the price list');
  }
  const amount = (body as { amountMinor: unknown }).amountMinor;
  positiveInteger(amount, 'amountMinor');
  return amount;
}

const VIEW_SQL = `
  SELECT l.id AS "priceListId", l.code, l.name, l.market_code AS "marketCode",
         l.currency, l.minor_unit_exponent AS "minorUnitExponent",
         l.tax_treatment AS "taxTreatment", p.amount_minor AS "amountMinor",
         (s.is_active AND p.amount_minor IS NOT NULL AND l.tax_treatment <> 'unconfirmed') AS "priceReady",
         p.updated_at AS "updatedAt"
  FROM products s CROSS JOIN price_lists l
  LEFT JOIN product_prices p ON p.product_id = s.id AND p.price_list_id = l.id
  WHERE s.id = $1 AND l.is_active AND l.channel = 'retail'
`;

@Injectable()
export class CommercePricingService {
  constructor(private readonly db: DataSource) {}

  async list(productId: number): Promise<RetailPriceView[]> {
    positiveInteger(productId, 'productId');
    const [product] = await this.db.query('SELECT id FROM products WHERE id = $1', [productId]);
    if (!product) throw new NotFoundException('Product not found');
    return this.db.query(VIEW_SQL + ' ORDER BY l.market_code, l.currency, l.id', [productId]);
  }

  async set(productId: number, priceListId: number, body: unknown, userId: number): Promise<RetailPriceView> {
    positiveInteger(productId, 'productId');
    positiveInteger(priceListId, 'priceListId');
    positiveInteger(userId, 'userId');
    const amountMinor = parseRetailPriceInput(body);
    return this.db.transaction(async manager => {
      // Serialize against product deactivation and protect the selected list during the write.
      const [product] = await manager.query(
        'SELECT id, is_active FROM products WHERE id = $1 FOR SHARE', [productId],
      );
      if (!product) throw new NotFoundException('Product not found');
      if (!product.is_active) throw new BadRequestException('Product is inactive');
      const [list] = await manager.query(
        "SELECT id FROM price_lists WHERE id = $1 AND is_active AND channel = 'retail' FOR SHARE",
        [priceListId],
      );
      if (!list) throw new NotFoundException('Active retail price list not found');
      // One current price per SKU/list; PUT is an atomic upsert, not an additional price.
      await manager.query(`
        INSERT INTO product_prices (product_id, price_list_id, amount_minor, created_by_id, updated_by_id)
        VALUES ($1, $2, $3, $4, $4)
        ON CONFLICT (product_id, price_list_id) DO UPDATE
        SET amount_minor = EXCLUDED.amount_minor, updated_by_id = EXCLUDED.updated_by_id, updated_at = NOW()
      `, [productId, priceListId, amountMinor, userId]);
      const [price] = await manager.query(VIEW_SQL + ' AND l.id = $2', [productId, priceListId]);
      return price;
    });
  }
}
