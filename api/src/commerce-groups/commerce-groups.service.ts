import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';

export interface ProductGroupSummary {
  id: number;
  name: string;
  variantCount: number;
  createdAt: Date;
  updatedAt: Date;
}
export interface ProductGroupVariant {
  productId: number;
  groupId: number;
  articleNumber: string;
  name: string;
  category: string | null;
  productSize: string | null;
  sizeLabel: string | null;
  colorLabel: string | null;
  isActive: boolean;
}
export interface ProductGroupDetail extends ProductGroupSummary {
  variants: ProductGroupVariant[];
}

function positiveId(value: unknown, field: string): asserts value is number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0 || value > 2147483647)
    throw new BadRequestException(field + ' must be a positive 32-bit integer');
}

function objectInput(body: unknown, allowed: string[]): Record<string, unknown> {
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      Object.keys(body).some(key => !allowed.includes(key))) {
    throw new BadRequestException('Invalid request fields');
  }
  return body as Record<string, unknown>;
}

function label(value: unknown, max: number, field: string): string | null {
  if (value === null) return null;
  if (typeof value !== 'string') throw new BadRequestException(field + ' must be text or null');
  const normalized = value.replace(/\s+/gu, ' ').trim();
  if (normalized.length > max) throw new BadRequestException(field + ' is too long');
  if (/[\u0000-\u001f\u007f]/u.test(normalized)) throw new BadRequestException(field + ' contains invalid characters');
  return normalized || null;
}

function uniqueViolation(error: unknown): boolean {
  const err = error as { code?: string; driverError?: { code?: string } } | null;
  return err?.code === '23505' || err?.driverError?.code === '23505';
}

const GROUP_SQL = `
  SELECT g.id, g.name, g.created_at AS "createdAt", g.updated_at AS "updatedAt",
         (SELECT count(*)::int FROM product_group_variants v WHERE v.group_id = g.id) AS "variantCount"
  FROM product_groups g
`;
const VARIANT_SQL = `
  SELECT p.id AS "productId", v.group_id AS "groupId", p.article_number AS "articleNumber",
    p.name, p.category, p.size AS "productSize", v.size_label AS "sizeLabel",
    v.color_label AS "colorLabel", p.is_active AS "isActive"
  FROM product_group_variants v JOIN products p ON p.id = v.product_id
`;

@Injectable()
export class CommerceGroupsService {
  constructor(private readonly db: DataSource) {}

  async list(): Promise<ProductGroupSummary[]> {
    return this.db.query(GROUP_SQL + ' ORDER BY lower(g.name), g.id');
  }

  // An allowlisted SKU picker. No supplier, cost, pricing or inventory columns.
  async candidates() {
    return this.db.query(`
      SELECT p.id AS "productId", p.article_number AS "articleNumber", p.name, p.category,
         p.size AS "productSize", v.group_id AS "groupId", g.name AS "groupName",
         v.size_label AS "sizeLabel", v.color_label AS "colorLabel"
      FROM products p LEFT JOIN product_group_variants v ON v.product_id = p.id
      LEFT JOIN product_groups g ON g.id = v.group_id
      WHERE p.is_active ORDER BY lower(p.name), p.article_number, p.id
    `);
  }

  async detail(groupId: number): Promise<ProductGroupDetail> {
    positiveId(groupId, 'groupId');
    const [group] = await this.db.query(GROUP_SQL + ' WHERE g.id = $1', [groupId]);
    if (!group) throw new NotFoundException('Product group not found');
    const variants: ProductGroupVariant[] = await this.db.query(
      VARIANT_SQL + ' WHERE v.group_id = $1 ORDER BY v.size_label NULLS FIRST, v.color_label NULLS FIRST, p.id', [groupId],
    );
    return { ...group, variantCount: variants.length, variants };
  }

  async forProduct(productId: number) {
    positiveId(productId, 'productId');
    const [item] = await this.db.query(`
      SELECT p.id AS "productId", v.group_id AS "groupId", g.name AS "groupName",
         v.size_label AS "sizeLabel", v.color_label AS "colorLabel"
      FROM products p LEFT JOIN product_group_variants v ON v.product_id = p.id
      LEFT JOIN product_groups g ON g.id = v.group_id WHERE p.id = $1
    `, [productId]);
    if (!item) throw new NotFoundException('Product not found');
    return item.groupId === null ? null : item;
  }

  async create(body: unknown): Promise<ProductGroupSummary> {
    const input = objectInput(body, ['name']);
    const name = label(input.name, 150, 'Group name');
    if (!name) throw new BadRequestException('Group name is required');
    try {
      const [group] = await this.db.query(`
        INSERT INTO product_groups (name) VALUES ($1)
        RETURNING id, name, created_at AS "createdAt", updated_at AS "updatedAt", 0 AS "variantCount"
      `, [name]);
      return group;
    } catch (error) {
      if (uniqueViolation(error)) throw new ConflictException('A group with this name already exists');
      throw error;
    }
  }

  async rename(groupId: number, body: unknown): Promise<ProductGroupDetail> {
    positiveId(groupId, 'groupId');
    const input = objectInput(body, ['name']);
    const name = label(input.name, 150, 'Group name');
    if (!name) throw new BadRequestException('Group name is required');
    try {
      await this.db.transaction(async m => {
        const [group] = await m.query('SELECT id FROM product_groups WHERE id = $1 FOR UPDATE', [groupId]);
        if (!group) throw new NotFoundException('Product group not found');
        await m.query('UPDATE product_groups SET name = $2, updated_at = NOW() WHERE id = $1', [groupId, name]);
      });
    } catch (error) {
      if (uniqueViolation(error)) throw new ConflictException('A group with this name already exists');
      throw error;
    }
    return this.detail(groupId);
  }

  // expectedGroupId is required: null = attach an ungrouped SKU; ID = edit or explicitly move.
  async setVariant(groupId: number, productId: number, body: unknown): Promise<ProductGroupVariant> {
    positiveId(groupId, 'groupId');
    positiveId(productId, 'productId');
    const input = objectInput(body, ['expectedGroupId', 'sizeLabel', 'colorLabel']);
    const expected = input.expectedGroupId;
    if (expected !== null) positiveId(expected, 'expectedGroupId');
    const size = Object.hasOwn(input, 'sizeLabel') ? label(input.sizeLabel, 40, 'Size') : undefined;
    const color = Object.hasOwn(input, 'colorLabel') ? label(input.colorLabel, 80, 'Color') : undefined;
    try {
      return await this.db.transaction(async m => {
        // Serialize association writes for this SKU; no Product values are modified.
        const [product] = await m.query('SELECT id, size, is_active FROM products WHERE id = $1 FOR UPDATE', [productId]);
        if (!product) throw new NotFoundException('Product not found');
        if (!product.is_active) throw new BadRequestException('Product is inactive');
        const [group] = await m.query('SELECT id FROM product_groups WHERE id = $1 FOR SHARE', [groupId]);
        if (!group) throw new NotFoundException('Product group not found');
        const [current] = await m.query(
          'SELECT group_id, size_label, color_label FROM product_group_variants WHERE product_id = $1', [productId],
        );
        if ((current?.group_id ?? null) !== expected)
          throw new ConflictException('Product group changed; reload before attaching or moving');
        const nextSize = size === undefined ? (current ? current.size_label : label(product.size ?? null, 40, 'Size')) : size;
        const nextColor = color === undefined ? (current?.color_label ?? null) : color;
        await m.query(`
          INSERT INTO product_group_variants (product_id, group_id, size_label, color_label)
          VALUES ($1, $2, $3, $4)
          ON CONFLICT (product_id) DO UPDATE SET group_id = EXCLUDED.group_id,
            size_label = EXCLUDED.size_label, color_label = EXCLUDED.color_label, updated_at = NOW()
        `, [productId, groupId, nextSize, nextColor]);
        const [variant] = await m.query(VARIANT_SQL + ' WHERE p.id = $1', [productId]);
        return variant;
      });
    } catch (error) {
      if (uniqueViolation(error)) throw new ConflictException('This size and color combination already exists in the group');
      throw error;
    }
  }

  async detach(groupId: number, productId: number): Promise<void> {
    positiveId(groupId, 'groupId');
    positiveId(productId, 'productId');
    await this.db.transaction(async m => {
      const [product] = await m.query('SELECT id FROM products WHERE id = $1 FOR UPDATE', [productId]);
      if (!product) throw new NotFoundException('Product not found');
      const [current] = await m.query('SELECT group_id FROM product_group_variants WHERE product_id = $1', [productId]);
      if (!current || current.group_id !== groupId)
        throw new ConflictException('Product is no longer in this group; reload');
      await m.query('DELETE FROM product_group_variants WHERE product_id = $1 AND group_id = $2', [productId, groupId]);
    });
  }
}
