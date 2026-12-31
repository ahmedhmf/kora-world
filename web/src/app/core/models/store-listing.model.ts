export type ListingLocale = 'en' | 'ar';
export type ListingState = 'draft' | 'published' | 'archived';
export type ListingTarget = 'group' | 'sku' | 'product';
export interface ListingText { name: string; description: string; shortDescription: string; seoTitle: string; seoDescription: string; }
export const PUBLIC_SPEC_FIELDS = [
  {key:'construction',label:'Construction',arabicLabel:'طريقة التصنيع'},
  {key:'outerMaterial',label:'Outer material',arabicLabel:'الخامة الخارجية'},
  {key:'foam',label:'Foam / cushioning',arabicLabel:'طبقة التوسيد'},
  {key:'bladder',label:'Bladder',arabicLabel:'المثانة الداخلية'},
  {key:'panelCount',label:'Panel count',arabicLabel:'عدد الألواح'},
  {key:'ballWeight',label:'Ball weight (not packed weight)',arabicLabel:'وزن الكرة'},
  {key:'circumference',label:'Circumference',arabicLabel:'محيط الكرة'},
  {key:'recommendedPressure',label:'Recommended inflation pressure',arabicLabel:'ضغط النفخ الموصى به'},
  {key:'playingSurface',label:'Suitable playing surfaces',arabicLabel:'أسطح اللعب المناسبة'},
  {key:'intendedUse',label:'Recommended use',arabicLabel:'الاستخدام الموصى به'},
  {key:'resinCompatibility',label:'Resin compatibility',arabicLabel:'التوافق مع الراتنج / الشمع'},
  {key:'careInstructions',label:'Care instructions',arabicLabel:'تعليمات العناية'},
] as const;
export type PublicSpecKey = typeof PUBLIC_SPEC_FIELDS[number]['key'];
export type PublicSpecifications = Partial<Record<PublicSpecKey,Record<ListingLocale,string>>>;
export const PUBLIC_FAQ_FIELDS = [
  {
    "key": "inflation",
    "label": "How should I inflate this ball?",
    "arabicLabel": "كيف أنفخ هذه الكرة؟"
  },
  {
    "key": "playingSurface",
    "label": "Which playing surfaces is this ball suitable for?",
    "arabicLabel": "ما أسطح اللعب المناسبة لهذه الكرة؟"
  },
  {
    "key": "cleaning",
    "label": "How should I clean this ball?",
    "arabicLabel": "كيف أنظف هذه الكرة؟"
  },
  {
    "key": "storage",
    "label": "How should I store this ball?",
    "arabicLabel": "كيف أحفظ هذه الكرة؟"
  },
  {
    "key": "resin",
    "label": "Can I use resin with this ball?",
    "arabicLabel": "هل يمكن استخدام الراتنج مع هذه الكرة؟"
  },
  {
    "key": "intendedUse",
    "label": "Who is this ball designed for?",
    "arabicLabel": "لمن صُممت هذه الكرة؟"
  },
  {
    "key": "durability",
    "label": "How can I maintain the ball's performance and durability?",
    "arabicLabel": "كيف أحافظ على أداء الكرة ومتانتها؟"
  }
] as const;
export type PublicFaqKey = typeof PUBLIC_FAQ_FIELDS[number]['key'];
export type PublicFaqs = Partial<Record<PublicFaqKey,Record<ListingLocale,string>>>;
export type ListingContent = Record<ListingLocale,ListingText> & {publicSpecifications?:PublicSpecifications;publicFaqs?:PublicFaqs};
export interface ListingDraft {
  revision: number; slug: string | null; content: ListingContent; category: string | null;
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
  specifications?: {key:PublicSpecKey;label:string;value:string}[];
  faqs?: {key:PublicFaqKey;question:string;answer:string}[];
  variants: { productId: number; size: string | null; color: string | null; mediaIds?: string[]; price: { amountMinor: number; currency: 'EGP'; minorUnitExponent: 2; taxInclusive: true } }[];
  media: { id: string; primary: boolean; alt: string }[];
}
export interface ListingMedia {
  id:string; approved:boolean; isPrimary:boolean; position:number; altEn:string; altAr:string;
  hasFile:boolean; variantIds?:number[]; width:number|null; height:number|null;
}
export interface ListingRotation {id:string;productId:number|null;approved:boolean;width:number;height:number;columns:number;delays:number[]}
export interface ListingView {
  target: { kind: 'sku' | 'group'; id: number; label: string };
  listing: ListingRecord | null; variants: ListingVariant[];
  media: ListingMedia[]; rotations?:ListingRotation[];
  staleVariantIds: number[]; issues: string[]; preview: Record<ListingLocale, ListingPreview> | null;
}
