import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { CommerceGroupsService } from './commerce-groups.service';

describe('CommerceGroupsService', () => {
  const query = jest.fn();
  const transaction = jest.fn(async work => work({ query }));
  const db = { query, transaction } as unknown as DataSource;
  const service = new CommerceGroupsService(db);
  const variant = { productId: 7, groupId: 2, sizeLabel: '5', colorLabel: 'White Red' };

  beforeEach(() => {
    query.mockReset();
    transaction.mockClear();
  });

  it('creates a normalized internal group name', async () => {
    query.mockResolvedValueOnce([{ id: 2, name: 'Derby Match' }]);
    expect(await service.create({ name: '  Derby  Match  ' })).toMatchObject({ name: 'Derby Match' });
    expect(query.mock.calls[0][1]).toEqual(['Derby Match']);
  });

  it.each([{}, { name: ' ' }, { name: 'x'.repeat(151) }, { name: 'Derby', extra: true }])('rejects invalid group inputs', async body => {
    await expect(service.create(body)).rejects.toThrow(BadRequestException);
    expect(query).not.toHaveBeenCalled();
  });

  it('maps duplicate group names to a conflict', async () => {
    query.mockRejectedValueOnce({ driverError: { code: '23505' } });
    await expect(service.create({ name: 'Derby' })).rejects.toThrow(ConflictException);
  });

  it('attaches the existing SKU using its existing size by default', async () => {
    query.mockResolvedValueOnce([{ id: 7, size: '5', is_active: true }])
      .mockResolvedValueOnce([{ id: 2 }]).mockResolvedValueOnce([])
      .mockResolvedValueOnce([]).mockResolvedValueOnce([variant]);
    expect(await service.setVariant(2, 7, { expectedGroupId: null, colorLabel: ' White  Red  ' })).toEqual(variant);
    expect(query.mock.calls[3][1]).toEqual([7, 2, '5', 'White Red']);
    expect(query.mock.calls[3][0]).toContain('INSERT INTO product_group_variants');
    expect(query.mock.calls.every(([sql]) => !/UPDATE products\b/i.test(sql))).toBe(true);
  });

  it('moves an existing association only if the expected group matches', async () => {
    query.mockResolvedValueOnce([{ id: 7, size: '5', is_active: true }])
      .mockResolvedValueOnce([{ id: 2 }]).mockResolvedValueOnce([{ group_id: 1, size_label: '5', color_label: 'White' }])
      .mockResolvedValueOnce([]).mockResolvedValueOnce([variant]);
    await service.setVariant(2, 7, { expectedGroupId: 1 });
    expect(query.mock.calls[3][1]).toEqual([7, 2, '5', 'White']);
    query.mockClear();
    query.mockResolvedValueOnce([{ id: 7, size: '5', is_active: true }])
      .mockResolvedValueOnce([{ id: 2 }]).mockResolvedValueOnce([{ group_id: 1 }]);
    await expect(service.setVariant(2, 7, { expectedGroupId: null })).rejects.toThrow(ConflictException);
    expect(query).toHaveBeenCalledTimes(3);
  });

  it('rejects missing group, inactive product, invalid fields or missing expected group', async () => {
    await expect(service.setVariant(2, 7, { colorLabel: 'Red' })).rejects.toThrow(BadRequestException);
    await expect(service.setVariant(2, 7, { expectedGroupId: null, sizeLabel: 5 })).rejects.toThrow(BadRequestException);
    query.mockResolvedValueOnce([{ id: 7, is_active: false }]);
    await expect(service.setVariant(2, 7, { expectedGroupId: null })).rejects.toThrow(BadRequestException);
    query.mockResolvedValueOnce([{ id: 7, is_active: true }]).mockResolvedValueOnce([]);
    await expect(service.setVariant(2, 7, { expectedGroupId: null })).rejects.toThrow(NotFoundException);
  });

  it('returns a conflict when normalized options duplicate another SKU', async () => {
    query.mockResolvedValueOnce([{ id: 7, is_active: true }])
      .mockResolvedValueOnce([{ id: 2 }]).mockResolvedValueOnce([])
      .mockRejectedValueOnce({ code: '23505' });
    await expect(service.setVariant(2, 7, { expectedGroupId: null })).rejects.toThrow('size and color');
  });

  it('detaches only the existing association without deleting the product', async () => {
    query.mockResolvedValueOnce([{ id: 7 }]).mockResolvedValueOnce([{ group_id: 2 }]).mockResolvedValueOnce([]);
    await service.detach(2, 7);
    expect(query.mock.calls[2][0]).toContain('DELETE FROM product_group_variants');
    expect(query.mock.calls[2][1]).toEqual([7, 2]);
  });

  it('returns null for a standalone SKU and rejects a missing product', async () => {
    query.mockResolvedValueOnce([{ productId: 7, groupId: null }]);
    expect(await service.forProduct(7)).toBeNull();
    query.mockResolvedValueOnce([]);
    await expect(service.forProduct(99)).rejects.toThrow(NotFoundException);
  });
});
