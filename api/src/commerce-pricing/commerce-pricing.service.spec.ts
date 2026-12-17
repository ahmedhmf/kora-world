import { BadRequestException, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { CommercePricingService, parseRetailPriceInput } from './commerce-pricing.service';

describe('Retail price validation', () => {
  it.each([1, 319900, 2147483647])('accepts exact minor units: %s', amountMinor => {
    expect(parseRetailPriceInput({ amountMinor })).toBe(amountMinor);
  });

  it.each([0, -1, 1.2, 2147483648, NaN, Infinity, '319900', null, undefined])(
    'rejects invalid minor units: %s', amountMinor => {
      expect(() => parseRetailPriceInput({ amountMinor })).toThrow(BadRequestException);
    },
  );

  it('rejects invented or mismatched currencies and extra fields', () => {
    expect(() => parseRetailPriceInput({ amountMinor: 319900, currency: 'USD' })).toThrow(BadRequestException);
    expect(() => parseRetailPriceInput({ amountMinor: 319900, currency: 'BAD' })).toThrow(BadRequestException);
    expect(() => parseRetailPriceInput({ amountMinor: 319900, userId: 5 })).toThrow(BadRequestException);
    expect(() => parseRetailPriceInput(null)).toThrow(BadRequestException);
  });
});

describe('CommercePricingService', () => {
  const view = {
    priceListId: 2, code: 'EG-RETAIL-EGP', name: 'Egypt retail',
    marketCode: 'EG', currency: 'EGP', minorUnitExponent: 2,
    taxTreatment: 'inclusive', amountMinor: 319900, priceReady: true,
  };
  const query = jest.fn();
  const transaction = jest.fn(async work => work({ query }));
  const db = { query, transaction } as unknown as DataSource;
  const service = new CommercePricingService(db);

  beforeEach(() => {
    query.mockReset();
    transaction.mockClear();
  });

  it('returns an unconfigured list with null amount, not zero', async () => {
    const unconfigured = { ...view, amountMinor: null, priceReady: false };
    query.mockResolvedValueOnce([{ id: 1 }]).mockResolvedValueOnce([unconfigured]);
    expect(await service.list(1)).toEqual([unconfigured]);
    expect(query.mock.calls[1][0]).toContain('LEFT JOIN product_prices');
  });

  it('upserts only the retail price, with the authenticated actor', async () => {
    query.mockResolvedValueOnce([{ id: 1, is_active: true, currency: 'USD' }])
      .mockResolvedValueOnce([{ id: 2 }]).mockResolvedValueOnce([])
      .mockResolvedValueOnce([view]);
    expect(await service.set(1, 2, { amountMinor: 319900 }, 7)).toEqual(view);
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(query.mock.calls[2][0]).toContain('INSERT INTO product_prices');
    expect(query.mock.calls[2][0]).toContain('ON CONFLICT (product_id, price_list_id)');
    expect(query.mock.calls[2][1]).toEqual([1, 2, 319900, 7]);
    expect(query.mock.calls.every(([sql]) => !/UPDATE products\b/i.test(sql))).toBe(true);
  });

  it('rejects missing products', async () => {
    query.mockResolvedValueOnce([]);
    await expect(service.list(99)).rejects.toThrow(NotFoundException);
    query.mockResolvedValueOnce([]);
    await expect(service.set(99, 2, { amountMinor: 100 }, 7)).rejects.toThrow(NotFoundException);
  });

  it('rejects inactive products and missing or inactive retail lists before writing', async () => {
    query.mockResolvedValueOnce([{ id: 1, is_active: false }]);
    await expect(service.set(1, 2, { amountMinor: 100 }, 7)).rejects.toThrow(BadRequestException);
    expect(query).toHaveBeenCalledTimes(1);
    query.mockClear();
    query.mockResolvedValueOnce([{ id: 1, is_active: true }]).mockResolvedValueOnce([]);
    await expect(service.set(1, 2, { amountMinor: 100 }, 7)).rejects.toThrow(NotFoundException);
    expect(query).toHaveBeenCalledTimes(2);
  });

  it('rejects invalid input and IDs before using the database', async () => {
    await expect(service.set(1, 2, { amountMinor: 0 }, 7)).rejects.toThrow(BadRequestException);
    await expect(service.list(2147483648)).rejects.toThrow(BadRequestException);
    expect(query).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });
});
