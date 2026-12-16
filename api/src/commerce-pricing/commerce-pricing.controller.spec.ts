import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RolesGuard } from '../auth/roles.guard';
import { CommercePricingController } from './commerce-pricing.controller';

describe('Commerce pricing access policy', () => {
  const guard = new RolesGuard(new Reflector());

  it.each([
    ['admin', true], ['employee', true], ['supplier', false],
    ['accountant', false], ['unknown', false], [undefined, false],
  ])('allows role %s only when explicitly authorized', (role, allowed) => {
    for (const [handler, method] of [
      [CommercePricingController.prototype.list, 'GET'],
      [CommercePricingController.prototype.set, 'PUT'],
    ] as const) {
      const context = {
        getClass: () => CommercePricingController,
        getHandler: () => handler,
        switchToHttp: () => ({ getRequest: () => ({
          method, user: role ? { role, permissions: { products: true } } : undefined,
        }) }),
      } as unknown as ExecutionContext;
      expect(guard.canActivate(context)).toBe(allowed);
    }
  });
});
