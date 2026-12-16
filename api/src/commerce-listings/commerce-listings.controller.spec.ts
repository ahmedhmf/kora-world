import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RolesGuard } from '../auth/roles.guard';
import { CommerceListingsController } from './commerce-listings.controller';

describe('Store listing authorization', () => {
  const guard = new RolesGuard(new Reflector());
  it.each([['admin',true,true],['employee',true,false],['supplier',false,false],['accountant',false,false],[undefined,false,false]])(
    'role %s', (role, edit, publish) => {
      for (const [handler, method, allowed] of [['get','GET',edit],['save','PUT',edit],['transition','PUT',publish]] as const) {
        const ctx = { getClass: () => CommerceListingsController, getHandler: () => CommerceListingsController.prototype[handler],
          switchToHttp: () => ({ getRequest: () => ({ method, user: role ? { role, permissions: { products: true } } : undefined }) }) } as unknown as ExecutionContext;
        expect(guard.canActivate(ctx)).toBe(allowed);
      }
    });
});
