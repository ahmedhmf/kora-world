import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Supplier } from './entities/supplier.entity';
import { CreateSupplierDto } from './dto/create-supplier.dto';
import { UpdateSupplierDto } from './dto/update-supplier.dto';

import { SupplierContact } from './entities/supplier-contact.entity';

interface ContactUpdate {
  id?: number;
  name?: string;
  email?: string;
  phone?: string;
  role?: string;
  sendInfo?: boolean;
  sendPo?: boolean;
}

@Injectable()
export class SuppliersService {
  constructor(
    @InjectRepository(Supplier)
    private readonly supplierRepo: Repository<Supplier>,
  ) {}

  async findAll(): Promise<Supplier[]> {
    return this.supplierRepo.find({
      relations: { contacts: true },
      order: { name: 'ASC' },
    });
  }

  async findOne(id: number): Promise<Supplier> {
    const supplier = await this.supplierRepo.findOne({
      where: { id },
      relations: { products: true, contacts: true },
    });
    if (!supplier) throw new NotFoundException(`Supplier #${id} not found`);
    return supplier;
  }

  private validateTiers(tiers?: { minQuantity: number; maxQuantity?: number | null; leadTimeDays: number }[]): void {
    if (!tiers?.length) return;
    const sorted = [...tiers].sort((a, b) => a.minQuantity - b.minQuantity);
    if (sorted[0].minQuantity !== 1) throw new BadRequestException('Lead time tiers must start at quantity 1');
    for (let i = 0; i < sorted.length; i++) {
      const tier = sorted[i];
      if (tier.maxQuantity != null && tier.maxQuantity < tier.minQuantity) throw new BadRequestException('Invalid lead time quantity range');
      if (i > 0 && (sorted[i - 1].maxQuantity == null || sorted[i - 1].maxQuantity! + 1 !== tier.minQuantity)) throw new BadRequestException('Lead time ranges must be contiguous and non-overlapping');
      if (i < sorted.length - 1 && tier.maxQuantity == null) throw new BadRequestException('Only the last lead time tier may be unlimited');
    }
    if (sorted[sorted.length - 1].maxQuantity != null) throw new BadRequestException('Last lead time tier must have no maximum');
  }

  async create(dto: CreateSupplierDto): Promise<Supplier> {
    this.validateTiers(dto.leadTimeTiers);
    const supplier = this.supplierRepo.create(dto);
    return this.supplierRepo.save(supplier);
  }

  async update(id: number, dto: UpdateSupplierDto): Promise<Supplier> {
    const supplier = await this.findOne(id);
    this.validateTiers(dto.leadTimeTiers);
    const { contacts, ...rest } = dto;
    Object.assign(supplier, rest);

    if (contacts) {
      // Map contacts array for update/insert/delete cascading
      supplier.contacts = contacts.map((c) => {
        const contactUpdate = c as ContactUpdate;
        const existing = supplier.contacts?.find(
          (ec) => ec.id === contactUpdate.id,
        );
        if (existing) {
          Object.assign(existing, contactUpdate);
          return existing;
        } else {
          const newContact = new SupplierContact();
          Object.assign(newContact, contactUpdate);
          return newContact;
        }
      });
    }

    return this.supplierRepo.save(supplier);
  }

  async remove(id: number): Promise<void> {
    const supplier = await this.findOne(id);
    await this.supplierRepo.remove(supplier);
  }
}
