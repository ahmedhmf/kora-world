import { Injectable, CanActivate, ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { permissionForRequest } from './permission-routes';
import { hasPermission } from './permissions';
import { ROLES_KEY } from './roles.decorator';
import { AuthenticatedRequest } from './interfaces/authenticated-request.interface';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<string[]>(
      ROLES_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (!requiredRoles || requiredRoles.length === 0) {
      return true;
    }

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const user = request.user; // Added by AuthGuard

    if (!user || !user.role) {
      return false;
    }

    if (user.role === 'accountant' && request.method) {
      const permission = permissionForRequest(context.getClass().name, context.getHandler().name, request.method);
      // Do not open experimental/admin-only endpoints unless explicitly mapped.
      if (permission && (requiredRoles.includes('employee') || context.getClass().name === 'Phase2LBankController')) return hasPermission(user, permission);
    }
    return requiredRoles.includes(user.role);
  }
}
