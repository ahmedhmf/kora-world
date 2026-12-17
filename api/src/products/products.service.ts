import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, FindOptionsWhere } from 'typeorm';
import { Product, ProductCategory } from './entities/product.entity';
import { CreateProductDto } from './dto/create-product.dto';
import { CreateProductVariantDto } from './dto/create-product-variant.dto';
import { UpdateProductDto } from './dto/update-product.dto';
import { SuppliersService } from '../suppliers/suppliers.service';

@Injectable()
export class ProductsService {
  constructor(
    @InjectRepository(Product)
    private readonly productRepo: Repository<Product>,
    private readonly suppliersService: SuppliersService,
  ) {}

  async findAll(supplierId?: number, category?: string): Promise<Product[]> {
    const where: FindOptionsWhere<Product> = { isActive: true };
    if (supplierId) where.supplierId = supplierId;
    if (category) where.category = category as ProductCategory;

    return this.productRepo.find({
      where,
      relations: { supplier: true },
      order: { name: 'ASC' },
    });
  }

  async findOne(id: number): Promise<Product> {
    const product = await this.productRepo.findOne({
      where: { id },
      relations: { supplier: true },
    });
    if (!product) throw new NotFoundException(`Product #${id} not found`);
    return product;
  }

  async findBySupplier(supplierId: number): Promise<Product[]> {
    return this.productRepo.find({
      where: { supplierId, isActive: true },
      order: { articleNumber: 'ASC' },
    });
  }

  async getNextCounter(
    collection: string,
    year: number,
    category: string,
    repo: Repository<Product> = this.productRepo,
  ): Promise<number> {
    const maxProduct = await repo
      .createQueryBuilder('product')
      .where('product.collection = :collection', { collection })
      .andWhere('product.year = :year', { year })
      .andWhere('product.category = :category', { category })
      .andWhere('product.articleCounter IS NOT NULL')
      .orderBy('product.articleCounter', 'DESC')
      .getOne();

    return maxProduct ? (maxProduct.articleCounter || 0) + 1 : 1;
  }

  async create(dto: CreateProductDto): Promise<Product> {
    // Validate supplier exists
    await this.suppliersService.findOne(dto.supplierId);
    return this.productRepo.manager.transaction(m => this.createInRepository(dto, m.getRepository(Product)));
  }

  private async createInRepository(dto: CreateProductDto, repo: Repository<Product>): Promise<Product> {
    const product = repo.create(dto);

    // Auto-generate article number if collection, year, and category are specified
    if (dto.collection && dto.year && dto.category) {
      // Serialize all article-number allocations for this naming series in PostgreSQL.
      await repo.manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`product:${dto.collection}:${dto.year}:${dto.category}`]);
      const counter = await this.getNextCounter(
        dto.collection,
        dto.year,
        dto.category,
        repo,
      );
      product.articleCounter = counter;

      const yearStr = String(dto.year).slice(-2);
      let catCode = 'OTH';
      if (dto.category === ProductCategory.FOOTBALL) catCode = 'FB';
      else if (dto.category === ProductCategory.HANDBALL) catCode = 'HB';
      else if (dto.category === ProductCategory.LIFESTYLE) catCode = 'APP';

      const counterStr = String(counter).padStart(4, '0');
      product.articleNumber = `${dto.collection}${yearStr}${counterStr}${catCode}`;
    }

    return repo.save(product);
  }

  async createVariant(sourceId: number, dto: CreateProductVariantDto): Promise<Product> {
    const normalize = (value: string | undefined, max: number, field: string): string | null => {
      if (value == null) return null;
      if (typeof value !== 'string' || /[\u0000-\u001f\u007f]/u.test(value))
        throw new BadRequestException(field + ' must be valid text');
      const result = value.replace(/\s+/gu, ' ').trim();
      if (result.length > max) throw new BadRequestException(field + ' is too long');
      return result || null;
    };
    if (!dto.product.collection || !dto.product.year || !dto.product.category)
      throw new BadRequestException('Collection, year and category are required for a new SKU');
    const size = normalize(dto.sizeLabel ?? dto.product.size ?? undefined, 40, 'Size');
    const color = normalize(dto.colorLabel, 80, 'Color');
    if (!size && !color) throw new BadRequestException('Enter at least a size or color for the new variant');
    if (dto.product.category !== ProductCategory.LIFESTYLE && size !== (dto.product.size || null))
      throw new BadRequestException('Variant size must match the product size');
    await this.suppliersService.findOne(dto.product.supplierId);
    try {
      return await this.productRepo.manager.transaction(async m => {
        // Same SKU row lock as Product Groups; prevents concurrent moves or duplicate family creation.
        const [source] = await m.query('SELECT id, name, category, size, is_active FROM products WHERE id=$1 FOR UPDATE', [sourceId]);
        if (!source) throw new NotFoundException('Source product not found');
        if (!source.is_active) throw new BadRequestException('Source product is inactive');
        if (source.category !== dto.product.category) throw new BadRequestException('Variants must have the same product category');
        const [membership] = await m.query('SELECT group_id FROM product_group_variants WHERE product_id=$1', [sourceId]);
        let groupId: number | null = membership?.group_id ?? null;
        if (groupId !== dto.expectedGroupId) throw new ConflictException('Product family changed; reload Product Details and try again');
        if (groupId === null) {
          const [listing] = await m.query("SELECT id FROM store_listings WHERE product_id=$1 AND state='published'", [sourceId]);
          if (listing) throw new ConflictException('Return the standalone store listing to draft before creating a product family');
          const name = normalize(dto.groupName, 150, 'Family name');
          if (!name) throw new BadRequestException('Family name is required');
          const [group] = await m.query('INSERT INTO product_groups(name) VALUES ($1) RETURNING id', [name]);
          groupId = group.id;
          await m.query('INSERT INTO product_group_variants(product_id,group_id,size_label,color_label) VALUES ($1,$2,$3,$4)',
            [sourceId, groupId, normalize(source.size ?? undefined, 40, 'Source size'), normalize(dto.sourceColorLabel, 80, 'Source color')]);
        } else {
          await m.query('SELECT id FROM product_groups WHERE id=$1 FOR SHARE', [groupId]);
        }
        // Never inherit legacy selling prices or a source SKU's identity.
        const { onePcPrice, bulkPrice, articleNumber, articleCounter, ...productDto } = dto.product;
        const product = await this.createInRepository(productDto, m.getRepository(Product));
        await m.query('INSERT INTO product_group_variants(product_id,group_id,size_label,color_label) VALUES ($1,$2,$3,$4)',
          [product.id, groupId, size, color]);
        return product;
      });
    } catch (error) {
      const e = error as { code?: string; constraint?: string; driverError?: {code?: string; constraint?: string} };
      if ((e.code ?? e.driverError?.code) === '23505') {
        const constraint = e.constraint ?? e.driverError?.constraint;
        if (constraint === 'uq_product_groups_name') throw new ConflictException('A product family with this name already exists');
        if (constraint === 'uq_product_group_variant_options') throw new ConflictException('This size and color combination already exists in the family');
        throw new ConflictException('SKU creation conflicted with an existing product. Please review and retry');
      }
      throw error;
    }
  }

  async update(id: number, dto: UpdateProductDto): Promise<Product> {
    const product = await this.findOne(id);
    if (dto.supplierId) await this.suppliersService.findOne(dto.supplierId);
    Object.assign(product, dto);
    return this.productRepo.save(product);
  }

  async remove(id: number): Promise<void> {
    const product = await this.findOne(id);
    // Soft delete — just mark inactive
    product.isActive = false;
    await this.productRepo.save(product);
  }
}
