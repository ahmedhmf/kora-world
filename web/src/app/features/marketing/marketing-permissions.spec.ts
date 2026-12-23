import { describe, expect, it } from 'vitest';
import { hasPermission, accountantDefaults } from '../../core/models/permissions';

describe('marketing permission', () => {
  it('does not silently grant marketing access to existing accountants', () => {
    expect(accountantDefaults.marketing).toBe(false);
    expect(hasPermission({ role: 'accountant' }, 'marketing')).toBe(false);
    expect(hasPermission({ role: 'accountant', permissions: { marketing: true } }, 'marketing')).toBe(true);
    expect(hasPermission({ role: 'supplier', permissions: { marketing: true } }, 'marketing')).toBe(false);
    expect(hasPermission({ role: 'admin' }, 'marketing')).toBe(true);
  });
});
