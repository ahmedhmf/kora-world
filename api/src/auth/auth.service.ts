import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { UsersService } from '../users/users.service';
import { verifyPassword, signJwt } from './crypto-auth.helper';

@Injectable()
export class AuthService {
  private jwtSecret: string;

  constructor(
    private usersService: UsersService,
    private configService: ConfigService,
  ) {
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

  async login(email: string, pass: string) {
    const user = await this.usersService.findByEmail(email, true);
    if (!user || !user.password) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const isValid = verifyPassword(pass, user.password);
    if (!isValid) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const payload = {
      sub: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      supplierId: user.supplierId,
    };
    // Token valid for 24 hours (86400 seconds)
    const token = signJwt(payload, this.jwtSecret, 86400);

    return {
      token,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        permissions: user.permissions ?? {},
        supplierId: user.supplierId,
      },
    };
  }

  async changePassword(
    userId: number,
    currentPass: string,
    newPass: string,
  ): Promise<void> {
    await this.usersService.updatePassword(userId, currentPass, newPass);
  }
}
