import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RolesGuard } from '../auth/roles.guard';
import { CommercePricingController } from './commerce-pricing.controller';
import { B2bPricingController } from './b2b-pricing.controller';

describe('Commerce pricing access policy', () => {
  const guard = new RolesGuard(new Reflector());

  it.each([
    ['admin', true], ['employee', true], ['supplier', false],
    ['accountant', false], ['unknown', false], [undefined, false],
  ])('allows role %s only when explicitly authorized', (role, allowed) => {
    for (const controller of [CommercePricingController, B2bPricingController]) {
      for (const [handler, method] of [
        [controller.prototype.list, 'GET'],
        [controller.prototype.set, 'PUT'],
      ] as const) {
        const context = {
          getClass: () => controller,
          getHandler: () => handler,
          switchToHttp: () => ({ getRequest: () => ({
            method, user: role ? { role, permissions: { products: true } } : undefined,
          }) }),
        } as unknown as ExecutionContext;
        expect(guard.canActivate(context)).toBe(allowed);
      }
    }
  });
});
