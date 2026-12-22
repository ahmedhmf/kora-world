import { accountantDefaults, hasPermission, permissionDefinitions } from './permissions';
import { permissionForRequest } from './permission-routes';

describe('accountant permissions', () => {
  it('grants the requested 23 defaults but reserves administration', () => {
    expect(permissionDefinitions).toHaveLength(27);
    expect(Object.values(accountantDefaults).filter(Boolean)).toHaveLength(23);
    expect(hasPermission({ role: 'accountant', permissions: { users: true } }, 'users')).toBe(false);
  });
  it('requires explicit accountant opt-in for marketing', () => {
    expect(hasPermission({ role: 'accountant' }, 'marketing')).toBe(false);
    expect(hasPermission({ role: 'accountant', permissions: { marketing: true } }, 'marketing')).toBe(true);
    expect(hasPermission({ role: 'supplier', permissions: { marketing: true } }, 'marketing')).toBe(false);
    expect(permissionForRequest('InfluencersController', 'findAll', 'GET')).toBe('marketing');
    expect(permissionForRequest('InfluencersController', 'remove', 'DELETE')).toBe('marketing');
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
