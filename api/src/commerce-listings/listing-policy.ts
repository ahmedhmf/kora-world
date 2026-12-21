import { BadRequestException } from '@nestjs/common';

export type ListingState = 'draft' | 'published' | 'archived';
export type Locale = 'en' | 'ar';
export interface LocalizedContent {
  name: string; description: string; shortDescription: string; seoTitle: string; seoDescription: string;
}
export interface ListingInput {
  revision: number; slug: string | null; content: Record<Locale, LocalizedContent>;
  category: string | null; featured: boolean; sortOrder: number;
  packedWeightG: number | null; packedLengthMm: number | null; packedWidthMm: number | null; packedHeightMm: number | null;
  variantIds: number[];
}
export interface ListingVariant {
  productId: number; articleNumber: string; sizeLabel: string | null; colorLabel: string | null;
  isActive: boolean; amountMinor: number | null; selected: boolean;
}
export interface CatalogMedia {
  id: string; approved: boolean; isPrimary: boolean; position: number; altEn: string; altAr: string; width?: number; height?: number;
}
export interface ListingRecord extends Omit<ListingInput, 'variantIds'> {
  id: number; state: ListingState; updatedAt: Date; publishedAt: Date | null;
}
export interface CatalogProjection {
  slug: string | null; market: 'EG'; category: string | null; featured: boolean; sortOrder: number;
  name: string; description: string; shortDescription: string; seoTitle: string; seoDescription: string;
  variants: { productId: number; size: string | null; color: string | null; price: { amountMinor: number; currency: 'EGP'; minorUnitExponent: 2; taxInclusive: true } }[];
  media: { id: string; primary: boolean; alt: string; width?: number; height?: number }[];
}
export const emptyContent = (): LocalizedContent => ({ name: '', description: '', shortDescription: '', seoTitle: '', seoDescription: '' });
function object(value: unknown, fields: string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(k => !fields.includes(k)))
    throw new BadRequestException('Invalid listing fields');
  return value as Record<string, unknown>;
}
function str(value: unknown, max: number, label: string): string {
  if (typeof value !== 'string' || value.length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value))
    throw new BadRequestException(label + ' must be valid text, up to ' + max + ' characters');
  return value.trim();
}
function integer(value: unknown, min: number, label: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > 2147483647)
    throw new BadRequestException(label + ' must be an integer >= ' + min);
  return value;
}
function optionalPositive(value: unknown, label: string): number | null {
  return value === null ? null : integer(value, 1, label);
}
function lang(value: unknown): LocalizedContent {
  const x = object(value, Object.keys(emptyContent()));
  return {
    name: str(x.name, 150, 'Name'), description: str(x.description, 10000, 'Description'),
    shortDescription: str(x.shortDescription, 500, 'Short description'),
    seoTitle: str(x.seoTitle, 150, 'SEO title'), seoDescription: str(x.seoDescription, 500, 'SEO description'),
  };
}
export function normalizeSlug(value: unknown): string | null {
  if (value === null) return null;
  const slug = str(value, 120, 'Slug').toLowerCase().replace(/\s+/gu, '-');
  if (slug && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) throw new BadRequestException('Slug must contain only Latin letters, digits and single hyphens');
  return slug || null;
}
export function parseListing(body: unknown): ListingInput {
  const x = object(body, ['revision','slug','content','category','featured','sortOrder','packedWeightG','packedLengthMm','packedWidthMm','packedHeightMm','variantIds']);
  const content = object(x.content, ['en','ar']);
  if (x.category !== null && !['football','handball','lifestyle'].includes(x.category as string)) throw new BadRequestException('Invalid public category');
  if (typeof x.featured !== 'boolean') throw new BadRequestException('Featured must be boolean');
  if (!Array.isArray(x.variantIds) || x.variantIds.length > 1000) throw new BadRequestException('Invalid selected variants');
  const variantIds = x.variantIds.map(v => integer(v, 1, 'Variant ID'));
  if (new Set(variantIds).size !== variantIds.length) throw new BadRequestException('Duplicate selected variant');
  return {
    revision: integer(x.revision, 0, 'Revision'), slug: normalizeSlug(x.slug), content: { en: lang(content.en), ar: lang(content.ar) },
    category: x.category as string | null, featured: x.featured, sortOrder: integer(x.sortOrder, 0, 'Sort order'),
    packedWeightG: optionalPositive(x.packedWeightG, 'Packed weight (g)'), packedLengthMm: optionalPositive(x.packedLengthMm, 'Packed length (mm)'),
    packedWidthMm: optionalPositive(x.packedWidthMm, 'Packed width (mm)'), packedHeightMm: optionalPositive(x.packedHeightMm, 'Packed height (mm)'),
    variantIds,
  };
}
export function parseTransition(body: unknown): { revision: number; state: ListingState } {
  const x = object(body, ['revision','state']);
  if (!['draft','published','archived'].includes(x.state as string)) throw new BadRequestException('Invalid listing state');
  return { revision: integer(x.revision, 1, 'Revision'), state: x.state as ListingState };
}
export function eligible(v: ListingVariant): boolean {
  return v.selected && v.isActive && v.amountMinor !== null && v.amountMinor > 0;
}
export function readiness(listing: ListingRecord, variants: ListingVariant[], media: CatalogMedia[], staleCount = 0): string[] {
  const issues: string[] = [];
  if (!listing.slug) issues.push('Set a URL slug.');
  if (!listing.category) issues.push('Choose a public category.');
  for (const [locale, label] of [['en','English'],['ar','Arabic']] as const) {
    if (!listing.content[locale]?.name) issues.push('Add the ' + label + ' name.');
    if (!listing.content[locale]?.description) issues.push('Add the ' + label + ' description.');
  }
  if (!variants.some(eligible)) issues.push('Select at least one active SKU with a configured Egypt retail price.');
  if (variants.some(v => v.selected && !eligible(v)) || staleCount) issues.push('Remove or correct selected SKUs that are inactive, moved or missing a retail price.');
  if (!media.some(m => m.approved && m.isPrimary)) issues.push('Add an approved primary catalog image.');
  return issues;
}
// Explicit construction: never spread an ORM entity, content JSON or input row.
export function project(listing: ListingRecord, variants: ListingVariant[], media: CatalogMedia[], locale: Locale): CatalogProjection {
  const c = listing.content[locale] ?? emptyContent();
  return {
    slug: listing.slug, market: 'EG', category: listing.category, featured: listing.featured, sortOrder: listing.sortOrder,
    name: c.name, description: c.description, shortDescription: c.shortDescription, seoTitle: c.seoTitle, seoDescription: c.seoDescription,
    variants: variants.filter(eligible).map(v => ({ productId: v.productId, size: v.sizeLabel, color: v.colorLabel,
      price: { amountMinor: v.amountMinor!, currency: 'EGP', minorUnitExponent: 2, taxInclusive: true } })),
    media: media.filter(m => m.approved).sort((a,b) => a.position - b.position).map(m => ({ id: m.id, primary: m.isPrimary, alt: locale === 'ar' ? m.altAr : m.altEn, ...(m.width && m.height ? {width:m.width,height:m.height} : {}) })),
  };
}
