import { DataSource } from 'typeorm';
import { DashboardService, dashboardAccess } from './dashboard.service';
import type { ActiveUser } from '../auth/interfaces/authenticated-request.interface';

const user = (role: string, extra: Partial<ActiveUser> = {}): ActiveUser =>
  ({ role, sub: 1, name: 'Test', email: 'test@example.com', ...extra });

describe('DashboardService', () => {
  it('does not expose internal data or global production to an unassigned supplier', async () => {
    const query = jest.fn().mockResolvedValue([{ active: 0, overdue: 0, review: 0 }]);
    const service = new DashboardService({ query } as unknown as DataSource);
    const result = await service.overview(user('supplier'), '2026-12');
    expect(result.finance).toBeNull();
    expect(result.sales).toBeNull();
    expect(result.inventory).toBeNull();
    expect(result.customers).toBeNull();
    expect(result.deliveries).toBeNull();
    expect(result.approvals).toBeNull();
    expect(query).toHaveBeenCalledTimes(4);
    expect(query.mock.calls.every((args: unknown[]) => (args[1] as number[])[0] === 0)).toBe(true);
  });

  it('scopes supplier production to the authenticated supplier id', async () => {
    const query = jest.fn().mockResolvedValue([{ active: 0, overdue: 0, review: 0 }]);
    await new DashboardService({query} as unknown as DataSource).overview(user('supplier', { supplierId: 7 }), '2026-12');
    expect(query.mock.calls.every((args: unknown[]) => (args[1] as number[])[0] === 7)).toBe(true);
  });

  it('respects accountant overrides for financial reports, warehouse, and customer operations', () => {
    const access = dashboardAccess(user('accountant', { permissions: { financialReports: false, warehouseView: false, deliveryNotes: false, weeklySales: false } }));
    expect(access.finance).toBe(false);
    expect(access.warehouse).toBe(false);
    expect(access.delivery).toBe(false);
    expect(access.salesApproval).toBe(false);
    expect(access.payment).toBe(false);
  });

  it('reports individual failed sections instead of returning invented zero totals', async () => {
    const query = jest.fn().mockRejectedValue(new Error('database unavailable'));
    const service = new DashboardService({query} as unknown as DataSource);
    const result = await service.overview(user('supplier', {supplierId: 7}), '2026-12');
    expect(result.production).toBeNull();
    expect(result.unavailable).toEqual(['production']);
  });
});
