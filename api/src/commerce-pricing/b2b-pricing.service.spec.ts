import { BadRequestException, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { B2bPricingService } from './b2b-pricing.service';
import { CommercePricingService } from './commerce-pricing.service';

describe('B2B pricing service', () => {
  const query = jest.fn();
  const transaction = jest.fn(async work => work({ query }));
  const db = { query, transaction } as unknown as DataSource;
  const service = new B2bPricingService(db);
  const retail = new CommercePricingService(db);
  const base = { priceListId: 2, currency: 'EGP', taxTreatment: 'inclusive', amountMinor: null };
  const views = [
    { ...base, tier: '50_plus', minimumQuantity: 50, manualOnly: false },
    { ...base, tier: '100_plus', minimumQuantity: 100, manualOnly: false },
    { ...base, tier: 'bulk', minimumQuantity: null, manualOnly: true },
  ];

  beforeEach(() => {
    query.mockReset();
    transaction.mockClear();
  });

  it('lists all three internal per-product tiers even without prices; bulk has no threshold', async () => {
    query.mockResolvedValueOnce([{ id: 1 }]).mockResolvedValueOnce(views);
    expect(await service.list(1)).toEqual(views);
    expect(query.mock.calls[1][0]).toContain("('bulk', NULL::INTEGER, TRUE, 3)");
    expect(query.mock.calls[1][0]).toContain("l.channel = 'wholesale'");
    expect(query.mock.calls[1][0]).toContain('p.product_id = s.id');
    expect(query.mock.calls[1][1]).toEqual([1]);
  });

  it.each(['50_plus', '100_plus', 'bulk'])('upserts only the selected %s B2B tier', async tier => {
    const result = { ...views.find(v => v.tier === tier), amountMinor: 240000 };
    query.mockResolvedValueOnce([{ id: 1, is_active: true }])
      .mockResolvedValueOnce([{ id: 2 }]).mockResolvedValueOnce([])
      .mockResolvedValueOnce([result]);
    expect(await service.set(1, 2, tier, { amountMinor: 240000 }, 7)).toEqual(result);
    expect(query.mock.calls[2][0]).toContain('INSERT INTO product_b2b_prices');
    expect(query.mock.calls[2][0]).toContain('ON CONFLICT (product_id, price_list_id, tier)');
    expect(query.mock.calls[2][1]).toEqual([1, 2, tier, 240000, 7]);
    expect(query.mock.calls[3][1]).toEqual([1, 2, tier]);
  });

  it('keeps retail queries isolated from B2B records', async () => {
    query.mockResolvedValueOnce([{ id: 1 }]).mockResolvedValueOnce([]);
    await retail.list(1);
    expect(query.mock.calls[1][0]).toContain("l.channel = 'retail'");
    expect(query.mock.calls[1][0]).not.toContain('product_b2b_prices');
  });

  it('rejects invalid tiers or client-defined thresholds without writes', async () => {
    for (const tier of ['retail', '500_plus', 'unknown', null]) {
      await expect(service.set(1, 2, tier, { amountMinor: 100 }, 7)).rejects.toThrow(BadRequestException);
    }
    await expect(service.set(1, 2, 'bulk', { amountMinor: 100, minimumQuantity: 500 }, 7)).rejects.toThrow(BadRequestException);
    await expect(service.set(1, 2, 'bulk', { amountMinor: 0 }, 7)).rejects.toThrow(BadRequestException);
    expect(transaction).not.toHaveBeenCalled();
  });

  it('rejects an inactive product or a missing, retail, or inactive list', async () => {
    query.mockResolvedValueOnce([{ id: 1, is_active: false }]);
    await expect(service.set(1, 2, '50_plus', { amountMinor: 100 }, 7)).rejects.toThrow(BadRequestException);
    query.mockClear();
    query.mockResolvedValueOnce([{ id: 1, is_active: true }]).mockResolvedValueOnce([]);
    await expect(service.set(1, 2, 'bulk', { amountMinor: 100 }, 7)).rejects.toThrow(NotFoundException);
    expect(query).toHaveBeenCalledTimes(2);
    expect(query.mock.calls[1][0]).toContain("channel = 'wholesale'");
  });
});
