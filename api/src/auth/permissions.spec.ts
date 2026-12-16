import { accountantDefaults, hasPermission, permissionDefinitions } from './permissions';
import { permissionForRequest } from './permission-routes';

describe('accountant permissions', () => {
  it('grants the requested 23 defaults but reserves administration', () => {
    expect(permissionDefinitions).toHaveLength(26);
    expect(Object.values(accountantDefaults).filter(Boolean)).toHaveLength(23);
    expect(hasPermission({ role: 'accountant', permissions: { users: true } }, 'users')).toBe(false);
  });
  it('enforces explicit denial without changing other defaults', () => {
    const user = { role: 'accountant', permissions: { pricingAgreements: false } };
    expect(hasPermission(user, 'pricingAgreements')).toBe(false);
    expect(hasPermission(user, 'customerPayments')).toBe(true);
    expect(hasPermission({ role: 'admin' }, 'users')).toBe(true);
  });
  it('separates warehouse reads, modifications and customer payments', () => {
    expect(permissionForRequest('WarehouseController', 'list', 'GET')).toBe('warehouseView');
    expect(permissionForRequest('WarehouseController', 'create', 'POST')).toBe('warehouseModify');
    expect(permissionForRequest('CustomerFinancialsController', 'recordPayment', 'POST')).toBe('customerPayments');
    expect(permissionForRequest('DeliveryNotesController', 'approveSales', 'POST')).toBe('weeklySales');
  });
});
