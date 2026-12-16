export type ListingLocale = 'en' | 'ar';
export type ListingState = 'draft' | 'published' | 'archived';
export type ListingTarget = 'group' | 'sku' | 'product';
export interface ListingText { name: string; description: string; shortDescription: string; seoTitle: string; seoDescription: string; }
export interface ListingDraft {
  revision: number; slug: string | null; content: Record<ListingLocale, ListingText>; category: string | null;
  featured: boolean; sortOrder: number; packedWeightG: number | null; packedLengthMm: number | null;
  packedWidthMm: number | null; packedHeightMm: number | null; variantIds: number[];
}
export interface ListingRecord extends Omit<ListingDraft,'variantIds'> {
  id: number; state: ListingState; updatedAt: string; publishedAt: string | null;
}
export interface ListingVariant {
  productId: number; articleNumber: string; sizeLabel: string | null; colorLabel: string | null;
  isActive: boolean; amountMinor: number | null; selected: boolean;
}
export interface ListingPreview extends ListingText {
  slug: string | null; market: 'EG'; category: string | null; featured: boolean; sortOrder: number;
  variants: { productId: number; size: string | null; color: string | null; price: { amountMinor: number; currency: 'EGP'; minorUnitExponent: 2; taxInclusive: true } }[];
  media: { id: string; primary: boolean; alt: string }[];
}
export interface ListingMedia {
  id:string; approved:boolean; isPrimary:boolean; position:number; altEn:string; altAr:string;
  hasFile:boolean; width:number|null; height:number|null;
}
export interface ListingView {
  target: { kind: 'sku' | 'group'; id: number; label: string };
  listing: ListingRecord | null; variants: ListingVariant[];
  media: ListingMedia[];
  staleVariantIds: number[]; issues: string[]; preview: Record<ListingLocale, ListingPreview> | null;
}
