import {
  Injectable,
  BadRequestException,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { permissionDefinitions, restrictedPermissions, Permission } from '../auth/permissions';
import { User } from './entities/user.entity';
import { hashPassword, verifyPassword } from '../auth/crypto-auth.helper';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User)
    private usersRepository: Repository<User>,
  ) {}

  private validatePermissions(value: Record<string, boolean> | undefined): Record<string, boolean> {
    if (value === undefined) return {};
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new BadRequestException('Invalid permissions');
    for (const [key, enabled] of Object.entries(value)) {
      if (!permissionDefinitions.some(p => p.key === key) || typeof enabled !== 'boolean' ||
          (enabled && restrictedPermissions.includes(key as Permission))) throw new BadRequestException('Invalid or administrator-only permission: ' + key);
    }
    return { ...value };
  }

  async findByEmail(email: string, includePassword = false): Promise<User | null> {
    const where = { email: email.toLowerCase().trim() };
    if (!includePassword) return this.usersRepository.findOneBy(where);
    return this.usersRepository.findOne({
      where,
      select: { id: true, email: true, name: true, role: true, permissions: true, supplierId: true, password: true },
    });
  }

  async findAll(): Promise<User[]> {
    // Select specific columns to securely exclude password hashes
    return this.usersRepository.find({
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        permissions: true,
        supplierId: true,
        createdAt: true,
        updatedAt: true,
      },
      order: { id: 'ASC' },
    });
  }

  async findOne(id: number): Promise<User> {
    const user = await this.usersRepository.findOne({
      where: { id },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        permissions: true,
        supplierId: true,
        createdAt: true,
        updatedAt: true,
      },
    });
    if (!user) {
      throw new NotFoundException(`User with ID ${id} not found`);
    }
    return user;
  }

  async create(dto: CreateUserDto): Promise<User> {
    const email = dto.email.toLowerCase().trim();
    const existing = await this.findByEmail(email);
    if (existing) {
      throw new BadRequestException(
        'A user with this email address already exists',
      );
    }

    if (!dto.password) {
      throw new BadRequestException('Password is required');
    }

    if (dto.role === 'supplier' && (!Number.isSafeInteger(dto.supplierId) || dto.supplierId! <= 0)) {
      throw new BadRequestException('Supplier account must have a valid supplier assignment');
    }
    const hashedPassword = hashPassword(dto.password);
    const user = this.usersRepository.create({
      email,
      name: dto.name,
      role: dto.role || 'employee',
      permissions: dto.role === 'accountant' ? this.validatePermissions(dto.permissions) : {},
      supplierId: dto.supplierId || null,
      password: hashedPassword,
    });

    const saved = await this.usersRepository.save(user);
    delete saved.password;
    return saved;
  }

  async update(id: number, dto: UpdateUserDto): Promise<User> {
    const user = await this.usersRepository.findOneBy({ id });
    if (!user) {
      throw new NotFoundException(`User with ID ${id} not found`);
    }

    if (dto.email) {
      const email = dto.email.toLowerCase().trim();
      if (email !== user.email) {
        const existing = await this.findByEmail(email);
        if (existing) {
          throw new BadRequestException(
            'A user with this email address already exists',
          );
        }
        user.email = email;
      }
    }

    if (dto.name) {
      user.name = dto.name;
    }

    if (dto.role) {
      user.role = dto.role;
      if (dto.role === 'supplier') {
        if (dto.supplierId !== undefined) user.supplierId = dto.supplierId;
      } else {
        user.supplierId = null;
      }
    } else if (dto.supplierId !== undefined) {
      user.supplierId = dto.supplierId;
    }

    if (user.role === 'supplier' && (!Number.isSafeInteger(user.supplierId) || user.supplierId! <= 0)) {
      throw new BadRequestException('Supplier account must have a valid supplier assignment');
    }
    if (user.role !== 'accountant') user.permissions = {};
    else if (dto.permissions !== undefined) user.permissions = this.validatePermissions(dto.permissions);

    if (dto.password && dto.password.trim() !== '') {
      user.password = hashPassword(dto.password);
    }

    const saved = await this.usersRepository.save(user);
    delete saved.password;
    return saved;
  }

  async remove(id: number, currentUserId: number): Promise<void> {
    if (id === currentUserId) {
      throw new BadRequestException('You cannot delete your own account');
    }
    const user = await this.usersRepository.findOneBy({ id });
    if (!user) {
      throw new NotFoundException(`User with ID ${id} not found`);
    }
    await this.usersRepository.remove(user);
  }

  async updatePassword(
    id: number,
    currentPass: string,
    newPass: string,
  ): Promise<void> {
    const user = await this.usersRepository.findOne({
      where: { id },
      select: {
        id: true,
        password: true,
      },
    });
    if (!user) {
      throw new NotFoundException(`User with ID ${id} not found`);
    }

    if (!user.password) {
      throw new BadRequestException('Current password is not set');
    }

    const isValid = verifyPassword(currentPass, user.password);
    if (!isValid) {
      throw new BadRequestException('Incorrect current password');
    }

    user.password = hashPassword(newPass);
    await this.usersRepository.save(user);
  }
}
