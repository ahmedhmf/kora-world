import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
  ForbiddenException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { User } from '../users/entities/user.entity';
import { permissionForRequest } from './permission-routes';
import { hasPermission } from './permissions';
import { ConfigService } from '@nestjs/config';
import { verifyJwt } from './crypto-auth.helper';
import { AuthenticatedRequest } from './interfaces/authenticated-request.interface';

@Injectable()
export class AuthGuard implements CanActivate {
  private jwtSecret: string;

  constructor(private configService: ConfigService, private readonly db: DataSource) {
    const secret = this.configService.get<string>('JWT_SECRET');
    const isProd = this.configService.get<string>('NODE_ENV') === 'production';
    if (!secret?.trim() || (isProd && secret.trim().length < 32)) {
      throw new Error(
        isProd
          ? 'PRODUCTION SECURITY VIOLATION: JWT_SECRET must be a custom value of at least 32 characters.'
          : 'JWT_SECRET must be explicitly configured.',
      );
    }

    this.jwtSecret = secret;
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = this.extractToken(request);
    if (!token) {
      throw new UnauthorizedException('Missing authentication token');
    }

    const payload = verifyJwt(token, this.jwtSecret);
    if (!payload) {
      throw new UnauthorizedException(
        'Invalid or expired authentication token',
      );
    }

    // Attach user payload to request
    const actor = await this.db.getRepository(User).findOne({ where: { id: payload.sub }, select: { id: true, role: true, name: true, email: true, supplierId: true, permissions: true } });
    if (!actor) throw new UnauthorizedException('User no longer exists');
    if (actor.role === 'supplier' && (!Number.isSafeInteger(actor.supplierId) || actor.supplierId! <= 0)) {
      throw new ForbiddenException('Supplier account must have a valid supplier assignment');
    }
    request.user = { ...payload, role: actor.role, name: actor.name, email: actor.email, supplierId: actor.supplierId, permissions: actor.permissions ?? {} };
    if (actor.role === 'accountant') {
      const required = permissionForRequest(context.getClass().name, context.getHandler().name, request.method);
      if (required && !hasPermission(actor, required)) throw new ForbiddenException('Permission required: ' + required);
    }
    return true;
  }

  private extractToken(request: AuthenticatedRequest): string | undefined {
    // 1. Try to read from cookies first (HttpOnly cookies)
    if (request.cookies && request.cookies['kora_token']) {
      return request.cookies['kora_token'] as string;
    }

    // 2. Fall back to Authorization Bearer header
    const [type, token] = request.headers.authorization?.split(' ') ?? [];
    return type === 'Bearer' ? token : undefined;
  }
}
