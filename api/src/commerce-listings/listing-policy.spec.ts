import { emptyContent, ListingRecord, ListingVariant, CatalogMedia, normalizeSlug, parseListing, project, readiness, parsePublicSpecifications, projectPublicSpecifications, parsePublicFaqs, projectPublicFaqs } from './listing-policy';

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
  it('projects only fully translated curated FAQs, and rejects private fields or oversized answers', () => {
    const faqs = parsePublicFaqs({cleaning:{en:' Verified care answer ',ar:'إجابة العناية'},storage:{en:'Draft only',ar:''}});
    expect(parseListing({...input,content:{...content,publicFaqs:faqs}}).content.publicFaqs).toEqual(faqs);
    expect(projectPublicFaqs(faqs,'en')).toEqual([{key:'cleaning',question:'How should I clean this ball?',answer:'Verified care answer'}]);
    expect(projectPublicFaqs(faqs,'ar')).toEqual([{key:'cleaning',question:'كيف أنظف هذه الكرة؟',answer:'إجابة العناية'}]);
    expect(projectPublicFaqs({cleaning:{en:'X',ar:'Y',cost:5},supplier:{en:'private',ar:'خاص'}},'en')).toEqual([]);
    expect(() => parsePublicFaqs({supplier:{en:'private',ar:'خاص'}})).toThrow();
    expect(() => parsePublicFaqs({cleaning:{en:'X'.repeat(1001),ar:'Y'}})).toThrow();
    expect(() => parsePublicFaqs({cleaning:{en:'X',ar:'Y',cost:5}})).toThrow();
    expect(project({...listing,content:{...content,publicFaqs:faqs}},[variant],[media],'en').faqs).toEqual(projectPublicFaqs(faqs,'en'));
    expect(project(listing,[variant],[media],'en').faqs).toBeUndefined();
    expect(readiness({...listing,content:{...content,publicFaqs:faqs}},[variant],[media])).toEqual([]);
  });
  it('requires both languages, price, category, slug and approved primary image', () => {
    expect(readiness(listing,[variant],[media])).toEqual([]);
    expect(readiness({ ...listing, slug: null, category: null, content: { en: emptyContent(), ar: emptyContent() } },
      [{ ...variant, amountMinor: null }],[{ ...media, approved: false }])).toHaveLength(9);
    expect(readiness(listing,[variant],[media],1)).toContain('Remove or correct selected SKUs that are inactive, moved or missing a retail price.');
  });
  it('never borrows a model or another variant rotation for the representative SKU',()=>{
    const second={...variant,productId:2,colorLabel:'Gold'};
    const frames={width:64,height:64,columns:2,delays:[100,200],approved:true};
    const legacy={...frames,id:'legacy',productId:null};
    const gold={...frames,id:'gold',productId:2};
    const white={...frames,id:'white',productId:1};
    const p=project(listing,[variant,second],[media],'en',[legacy,gold]);
    expect(p.rotation).toBeUndefined();
    expect(p.variants[0].rotation).toBeUndefined();
    expect(p.variants[1].rotation?.id).toBe('gold');
    expect(project(listing,[variant,second],[media],'en',[legacy,gold,white]).rotation?.id).toBe('white');
    expect(project(listing,[variant],[media],'en',[legacy]).rotation).toBeUndefined();
    expect(project(listing,[variant],[media],'en',[{...white,approved:false}]).rotation).toBeUndefined();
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
