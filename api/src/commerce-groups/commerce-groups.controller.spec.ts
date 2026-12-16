import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RolesGuard } from '../auth/roles.guard';
import { CommerceGroupsController } from './commerce-groups.controller';

describe('Commerce product group authorization', () => {
  const guard = new RolesGuard(new Reflector());
  it.each([
    ['admin', true], ['employee', true], ['supplier', false], ['accountant', false], ['unknown', false], [undefined, false],
  ])('allows %s only when authorized', (role, allowed) => {
    for (const [handler, method] of [
      ['list', 'GET'], ['candidates', 'GET'], ['forProduct', 'GET'], ['detail', 'GET'],
      ['create', 'POST'], ['rename', 'PUT'], ['setVariant', 'PUT'], ['detach', 'DELETE'],
    ] as const) {
      const context = {
        getClass: () => CommerceGroupsController,
        getHandler: () => CommerceGroupsController.prototype[handler],
        switchToHttp: () => ({ getRequest: () => ({ method, user: role ? { role, permissions: { products: true } } : undefined }) }),
      } as unknown as ExecutionContext;
      expect(guard.canActivate(context)).toBe(allowed);
    }
  });
});
