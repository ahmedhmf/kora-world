import { emptyContent, ListingRecord, ListingVariant, CatalogMedia, normalizeSlug, parseListing, project, readiness, parsePublicSpecifications, projectPublicSpecifications } from './listing-policy';

const content = { en: { ...emptyContent(), name: 'Sample Derby', description: 'Sample English description' },
  ar: { ...emptyContent(), name: 'كرة تجريبية', description: 'وصف تجريبي' } };
const input = { revision: 0, slug: 'Sample Derby', category: 'football', content, featured: false, sortOrder: 0,
  packedWeightG: null, packedLengthMm: null, packedWidthMm: null, packedHeightMm: null, variantIds: [1] };
const listing: ListingRecord = { ...parseListing(input), id: 1, state: 'draft', updatedAt: new Date(), publishedAt: null };
const variant: ListingVariant = { productId: 1, articleNumber: 'INTERNAL-SAMPLE', sizeLabel: '5', colorLabel: 'Red',
  isActive: true, amountMinor: 319900, selected: true };
const media: CatalogMedia = { id: 'fixture-media', approved: true, isPrimary: true, position: 0, altEn: 'Ball', altAr: 'كرة' };

describe('Store listing policy', () => {
  it('normalizes slug and accepts incomplete draft content', () => {
    expect(normalizeSlug(' Sample Derby ')).toBe('sample-derby');
    expect(parseListing({ ...input, slug: '', content: { en: emptyContent(), ar: emptyContent() }, variantIds: [] }).slug).toBeNull();
  });
  it.each(['../ball','a--b','ball?x','كرة'])('rejects invalid slug %s', slug => expect(() => normalizeSlug(slug)).toThrow());
  it('rejects unrecognized fields, duplicate variants and invalid weights', () => {
    expect(() => parseListing({ ...input, supplierId: 2 })).toThrow();
    expect(() => parseListing({ ...input, variantIds: [1,1] })).toThrow();
    expect(() => parseListing({ ...input, packedWeightG: 0 })).toThrow();
  });
  it('accepts curated bilingual specifications, omits incomplete fields and refuses private keys', () => {
    const specs = parsePublicSpecifications({construction:{en:' Thermal bonding ',ar:'لحام حراري'},foam:{en:'EVA',ar:''},bladder:{en:'',ar:''}});
    expect(specs).toEqual({construction:{en:'Thermal bonding',ar:'لحام حراري'},foam:{en:'EVA',ar:''}});
    expect(projectPublicSpecifications(specs,'ar')).toEqual([{key:'construction',label:'طريقة التصنيع',value:'لحام حراري'}]);
    expect(projectPublicSpecifications(specs,'en')).toEqual([{key:'construction',label:'Construction',value:'Thermal bonding'}]);
    expect(projectPublicSpecifications({...specs,supplier:{en:'Private',ar:'خاص'},construction:{...specs.construction,secret:'private'}},'en')).toEqual([]);
    expect(() => parsePublicSpecifications({supplier:{en:'Private',ar:'خاص'}})).toThrow();
    expect(() => parsePublicSpecifications({construction:{en:'X',ar:'Y',cost:5}})).toThrow();
    expect(() => parsePublicSpecifications({construction:{en:'X'.repeat(301),ar:'Y'}})).toThrow();
    expect(parseListing({...input,content:{...content,publicSpecifications:specs}}).content.publicSpecifications).toEqual(specs);
    const withSpecs = {...listing,content:{...content,publicSpecifications:specs}};
    expect(project(withSpecs,[variant],[media],'en').specifications).toEqual([{key:'construction',label:'Construction',value:'Thermal bonding'}]);
    expect(readiness(withSpecs,[variant],[media])).toEqual([]);
  });
  it('requires both languages, price, category, slug and approved primary image', () => {
    expect(readiness(listing,[variant],[media])).toEqual([]);
    expect(readiness({ ...listing, slug: null, category: null, content: { en: emptyContent(), ar: emptyContent() } },
      [{ ...variant, amountMinor: null }],[{ ...media, approved: false }])).toHaveLength(9);
    expect(readiness(listing,[variant],[media],1)).toContain('Remove or correct selected SKUs that are inactive, moved or missing a retail price.');
  });
  it('projects only eligible variants and approved media with an explicit allowlist', () => {
    const privateListing = { ...listing, supplier: { name: 'Secret' }, cost: 12, content: { ...content, ar: { ...content.ar, hidden: 'secret' } } };
    const view = project(privateListing,[{ ...variant, unitCost: 12 } as ListingVariant, { ...variant, productId: 2, isActive: false },
      { ...variant, productId: 3, selected: false }, { ...variant, productId: 4, amountMinor: null }],
      [{ ...media, privatePath: 'secret.pdf' } as CatalogMedia,{ ...media, id: 'unapproved', approved: false }], 'ar');
    expect(view).toEqual({ slug: 'sample-derby', market: 'EG', category: 'football', featured: false, sortOrder: 0,
      name: content.ar.name, description: content.ar.description, shortDescription: '', seoTitle: '', seoDescription: '',
      variants: [{ productId: 1, size: '5', color: 'Red', price: { amountMinor: 319900, currency: 'EGP', minorUnitExponent: 2, taxInclusive: true } }],
      media: [{ id: 'fixture-media', primary: true, alt: 'كرة' }] });
  });
});
