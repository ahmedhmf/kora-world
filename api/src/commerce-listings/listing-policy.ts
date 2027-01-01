import { BadRequestException } from '@nestjs/common';

export type ListingState = 'draft' | 'published' | 'archived';
export type Locale = 'en' | 'ar';
export interface LocalizedContent {
  name: string; description: string; shortDescription: string; seoTitle: string; seoDescription: string;
}
// Separate curated customer-facing fields; never copied from internal construction or supplier data.
export const PUBLIC_SPEC_LABELS = {
  construction: { en: 'Construction', ar: 'طريقة التصنيع' },
  outerMaterial: { en: 'Outer material', ar: 'الخامة الخارجية' },
  foam: { en: 'Foam / cushioning', ar: 'طبقة التوسيد' },
  bladder: { en: 'Bladder', ar: 'المثانة الداخلية' },
  panelCount: { en: 'Panel count', ar: 'عدد الألواح' },
  ballWeight: { en: 'Ball weight (not packed weight)', ar: 'وزن الكرة' },
  circumference: { en: 'Circumference', ar: 'محيط الكرة' },
  recommendedPressure: { en: 'Recommended inflation pressure', ar: 'ضغط النفخ الموصى به' },
  playingSurface: { en: 'Suitable playing surfaces', ar: 'أسطح اللعب المناسبة' },
  intendedUse: { en: 'Recommended use', ar: 'الاستخدام الموصى به' },
  resinCompatibility: { en: 'Resin compatibility', ar: 'التوافق مع الراتنج / الشمع' },
  careInstructions: { en: 'Care instructions', ar: 'تعليمات العناية' },
} as const;
export type PublicSpecKey = keyof typeof PUBLIC_SPEC_LABELS;
export type PublicSpecifications = Partial<Record<PublicSpecKey, Record<Locale, string>>>;
export interface PublicSpecification { key: PublicSpecKey; label: string; value: string; }
export const PUBLIC_FAQ_QUESTIONS = {
  "inflation": {
    "en": "How should I inflate this ball?",
    "ar": "كيف أنفخ هذه الكرة؟"
  },
  "playingSurface": {
    "en": "Which playing surfaces is this ball suitable for?",
    "ar": "ما أسطح اللعب المناسبة لهذه الكرة؟"
  },
  "cleaning": {
    "en": "How should I clean this ball?",
    "ar": "كيف أنظف هذه الكرة؟"
  },
  "storage": {
    "en": "How should I store this ball?",
    "ar": "كيف أحفظ هذه الكرة؟"
  },
  "resin": {
    "en": "Can I use resin with this ball?",
    "ar": "هل يمكن استخدام الراتنج مع هذه الكرة؟"
  },
  "intendedUse": {
    "en": "Who is this ball designed for?",
    "ar": "لمن صُممت هذه الكرة؟"
  },
  "durability": {
    "en": "How can I maintain the ball's performance and durability?",
    "ar": "كيف أحافظ على أداء الكرة ومتانتها؟"
  }
} as const;
export type PublicFaqKey = keyof typeof PUBLIC_FAQ_QUESTIONS;
export type PublicFaqs = Partial<Record<PublicFaqKey, Record<Locale, string>>>;
export interface PublicFaq { key: PublicFaqKey; question: string; answer: string; }
export type ListingContent = Record<Locale, LocalizedContent> & { publicSpecifications?: PublicSpecifications; publicFaqs?: PublicFaqs };
export interface ListingInput {
  revision: number; slug: string | null; content: ListingContent;
  category: string | null; featured: boolean; sortOrder: number;
  packedWeightG: number | null; packedLengthMm: number | null; packedWidthMm: number | null; packedHeightMm: number | null;
  variantIds: number[];
}
export interface ListingVariant {
  productId: number; articleNumber: string; sizeLabel: string | null; colorLabel: string | null;
  isActive: boolean; amountMinor: number | null; selected: boolean;
}
export interface CatalogMedia {
  id: string; approved: boolean; isPrimary: boolean; position: number; altEn: string; altAr: string; width?: number; height?: number; variantIds?: number[];
}
export interface ListingRecord extends Omit<ListingInput, 'variantIds'> {
  id: number; state: ListingState; updatedAt: Date; publishedAt: Date | null;
}
import type { CatalogRotation, RotationFrames } from '../commerce-media/catalog-rotation';
export interface CatalogProjection {
  slug: string | null; market: 'EG'; category: string | null; featured: boolean; sortOrder: number;
  name: string; description: string; shortDescription: string; seoTitle: string; seoDescription: string;
  specifications?: PublicSpecification[];
  faqs?: PublicFaq[];
  rotation?: RotationFrames;
  variants: { productId: number; size: string | null; color: string | null; mediaIds?: string[]; rotation?: RotationFrames; price: { amountMinor: number; currency: 'EGP'; minorUnitExponent: 2; taxInclusive: true } }[];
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
export function parsePublicSpecifications(value: unknown): PublicSpecifications {
  const values = object(value, Object.keys(PUBLIC_SPEC_LABELS));
  const result: PublicSpecifications = {};
  for (const key of Object.keys(PUBLIC_SPEC_LABELS) as PublicSpecKey[]) {
    if (!Object.hasOwn(values, key)) continue;
    const pair = object(values[key], ['en','ar']);
    const en = str(pair.en, 300, PUBLIC_SPEC_LABELS[key].en + ' (English)');
    const ar = str(pair.ar, 300, PUBLIC_SPEC_LABELS[key].en + ' (Arabic)');
    if (en || ar) result[key] = { en, ar };
  }
  return result;
}
// Old listings have no specification field; incomplete or malformed rows are
// omitted on both locales, never made into new publication blockers.
export function projectPublicSpecifications(value: unknown, locale: Locale): PublicSpecification[] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return [];
  const input = value as Record<string, unknown>;
  return (Object.keys(PUBLIC_SPEC_LABELS) as PublicSpecKey[]).flatMap(key => {
    if (!Object.hasOwn(input,key)) return [];
    const pair = input[key];
    try {
      const row = object(pair, ['en','ar']);
      const en = str(row.en,300,'English specification'), ar = str(row.ar,300,'Arabic specification');
      return en && ar ? [{key,label:PUBLIC_SPEC_LABELS[key][locale],value:locale==='en'?en:ar}] : [];
    } catch { return []; }
  });
}
export function parsePublicFaqs(value: unknown): PublicFaqs {
  const values = object(value, Object.keys(PUBLIC_FAQ_QUESTIONS));
  const result: PublicFaqs = {};
  for (const key of Object.keys(PUBLIC_FAQ_QUESTIONS) as PublicFaqKey[]) {
    if (!Object.hasOwn(values, key)) continue;
    const pair = object(values[key], ['en','ar']);
    const en = str(pair.en,1000,'English FAQ answer'), ar = str(pair.ar,1000,'Arabic FAQ answer');
    if (en || ar) result[key] = {en,ar};
  }
  return result;
}
export function projectPublicFaqs(value: unknown, locale: Locale): PublicFaq[] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return [];
  const input = value as Record<string, unknown>;
  return (Object.keys(PUBLIC_FAQ_QUESTIONS) as PublicFaqKey[]).flatMap(key => {
    if (!Object.hasOwn(input,key)) return [];
    try {
      const row = object(input[key], ['en','ar']);
      const en = str(row.en,1000,'English FAQ answer'), ar = str(row.ar,1000,'Arabic FAQ answer');
      return en && ar ? [{key,question:PUBLIC_FAQ_QUESTIONS[key][locale],answer:locale==='en'?en:ar}] : [];
    } catch { return []; }
  });
}
export function normalizeSlug(value: unknown): string | null {
  if (value === null) return null;
  const slug = str(value, 120, 'Slug').toLowerCase().replace(/\s+/gu, '-');
  if (slug && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) throw new BadRequestException('Slug must contain only Latin letters, digits and single hyphens');
  return slug || null;
}
export function parseListing(body: unknown): ListingInput {
  const x = object(body, ['revision','slug','content','category','featured','sortOrder','packedWeightG','packedLengthMm','packedWidthMm','packedHeightMm','variantIds']);
  const content = object(x.content, ['en','ar','publicSpecifications','publicFaqs']);
  if (x.category !== null && !['football','handball','lifestyle'].includes(x.category as string)) throw new BadRequestException('Invalid public category');
  if (typeof x.featured !== 'boolean') throw new BadRequestException('Featured must be boolean');
  if (!Array.isArray(x.variantIds) || x.variantIds.length > 1000) throw new BadRequestException('Invalid selected variants');
  const variantIds = x.variantIds.map(v => integer(v, 1, 'Variant ID'));
  if (new Set(variantIds).size !== variantIds.length) throw new BadRequestException('Duplicate selected variant');
  return {
    revision: integer(x.revision, 0, 'Revision'), slug: normalizeSlug(x.slug), content: { en: lang(content.en), ar: lang(content.ar), ...(Object.hasOwn(content,'publicSpecifications') ? {publicSpecifications:parsePublicSpecifications(content.publicSpecifications)} : {}), ...(Object.hasOwn(content,'publicFaqs') ? {publicFaqs:parsePublicFaqs(content.publicFaqs)} : {}) },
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
export function project(listing: ListingRecord, variants: ListingVariant[], media: CatalogMedia[], locale: Locale, rotations: CatalogRotation[] = []): CatalogProjection {
  const c = listing.content[locale] ?? emptyContent();
  const specifications = projectPublicSpecifications(listing.content.publicSpecifications,locale);
  const faqs = projectPublicFaqs(listing.content.publicFaqs,locale);
  const approvedMedia = media.filter(m => m.approved).sort((a,b) => a.position - b.position);
  const rotationFor=(productId:number)=>{
    const row=rotations.find(r=>r.approved&&r.productId===productId);
    return row?{id:row.id,width:row.width,height:row.height,columns:row.columns,delays:row.delays}:undefined;
  };
  const eligibleVariants=variants.filter(eligible);
  // The representative ball is the first eligible SKU (stable product ID order).
  // Legacy model-level uploads remain private until explicitly assigned to a SKU.
  const rotation=eligibleVariants.length?rotationFor(eligibleVariants[0].productId):undefined;
  return {
    ...(rotation?{rotation}:{}),
    slug: listing.slug, market: 'EG', category: listing.category, featured: listing.featured, sortOrder: listing.sortOrder,
    name: c.name, description: c.description, shortDescription: c.shortDescription, seoTitle: c.seoTitle, seoDescription: c.seoDescription,
    ...(specifications.length ? {specifications} : {}),
    ...(faqs.length ? {faqs} : {}),
    variants: eligibleVariants.map(v => {
      const mediaIds=approvedMedia.filter(m=>m.variantIds?.includes(v.productId)).map(m=>m.id);
      const rotation=rotationFor(v.productId);
      return { ...(rotation?{rotation}:{}), productId:v.productId,size:v.sizeLabel,color:v.colorLabel,
        price:{amountMinor:v.amountMinor!,currency:'EGP',minorUnitExponent:2,taxInclusive:true},
        ...(mediaIds.length?{mediaIds}:{}) };
    }),
    media: approvedMedia.map(m => ({ id: m.id, primary: m.isPrimary, alt: locale === 'ar' ? m.altAr : m.altEn, ...(m.width && m.height ? {width:m.width,height:m.height} : {}) })),
  };
}
