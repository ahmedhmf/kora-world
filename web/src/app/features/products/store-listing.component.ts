import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { Subscription, Observable, switchMap } from 'rxjs';
import { ApiService } from '../../core/services/api.service';
import { AuthService } from '../../core/services/auth.service';
import { DialogService } from '../../core/services/dialog.service';
import { formatPriceMinor } from '../../core/models/commerce-pricing.model';
import { ListingMedia, ListingRotation, ListingDraft, ListingLocale, ListingState, ListingTarget, ListingText, ListingView, PUBLIC_SPEC_FIELDS, PublicSpecKey, PUBLIC_FAQ_FIELDS, PublicFaqKey } from '../../core/models/store-listing.model';

const emptyText = (): ListingText => ({name:'',description:'',shortDescription:'',seoTitle:'',seoDescription:''});
const emptyDraft = (): ListingDraft => ({revision:0,slug:null,content:{en:emptyText(),ar:emptyText(),publicSpecifications:{},publicFaqs:{}},category:null,featured:false,sortOrder:0,
  packedWeightG:null,packedLengthMm:null,packedWidthMm:null,packedHeightMm:null,variantIds:[]});

@Component({
  selector:'app-store-listing', standalone:true, imports:[RouterLink,FormsModule],
  templateUrl:'./store-listing.component.html',
})
export class StoreListingComponent implements OnInit, OnDestroy {
  private readonly route = inject(ActivatedRoute);
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly dialog = inject(DialogService);
  private readonly sub = new Subscription();
  readonly admin = computed(() => this.auth.currentUser()?.role === 'admin');
  readonly view = signal<ListingView|null>(null);
  readonly draft = signal<ListingDraft>(emptyDraft());
  readonly loading = signal(false);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly message = signal('');
  readonly dirty = signal(false);
  readonly gallery = signal<ListingMedia[]>([]);
  readonly galleryDirty = signal(false);
  readonly selectedVariants = computed(() => this.view()?.variants.filter(v=>v.selected)??[]);
  readonly rotationTargets=computed(()=>this.selectedVariants().map(v=>({productId:v.productId,label:[v.sizeLabel||'Standard',v.colorLabel].filter(Boolean).join(' · '),article:v.articleNumber})));
  readonly mediaEditable = computed(() => this.view()?.listing?.state === 'draft' && !this.busy() && !this.dirty());
  readonly locale = signal<ListingLocale>('en');
  readonly previewLocale = signal<ListingLocale>('en');
  readonly preview = computed(() => this.view()?.preview?.[this.previewLocale()] ?? null);
  readonly editable = computed(() => !!this.view() && !this.galleryDirty() && !this.busy() && (!this.view()?.listing || this.view()?.listing?.state === 'draft'));
  readonly state = computed(() => this.view()?.listing?.state ?? 'draft');
  readonly formatPrice = (minor: number | null) => minor === null ? 'Not configured' : formatPriceMinor(minor,2) + ' EGP';
  readonly textFields: { key: keyof ListingText; label: string; max: number; multiline: boolean }[] = [
    {key:'name',label:'Product name',max:150,multiline:false}, {key:'shortDescription',label:'Short description (optional)',max:500,multiline:true},
    {key:'description',label:'Full description',max:10000,multiline:true}, {key:'seoTitle',label:'SEO title (optional)',max:150,multiline:false},
    {key:'seoDescription',label:'SEO description (optional)',max:500,multiline:true},
  ];
  readonly specificationFields = PUBLIC_SPEC_FIELDS;
  readonly specificationCount = computed(() => this.specificationFields.filter(f=>{ const pair=this.draft().content.publicSpecifications?.[f.key]; return !!pair?.en.trim() && !!pair?.ar.trim(); }).length);
  readonly faqFields = PUBLIC_FAQ_FIELDS;
  readonly faqCount = computed(() => this.faqFields.filter(f => {
    const row = this.draft().content.publicFaqs?.[f.key];
    return !!row?.en.trim() && !!row?.ar.trim();
  }).length);
  readonly dimensions: {key:'packedWeightG'|'packedLengthMm'|'packedWidthMm'|'packedHeightMm'; label:string}[] = [
    {key:'packedWeightG',label:'Packed weight (g)'},{key:'packedLengthMm',label:'Length (mm)'},{key:'packedWidthMm',label:'Width (mm)'},{key:'packedHeightMm',label:'Height (mm)'},
  ];
  kind: ListingTarget = 'product';
  targetId = 0;
  ngOnInit() {
    this.sub.add(this.route.paramMap.subscribe(params => {
      const kind = params.get('kind'); const id = Number(params.get('id'));
      if ((kind !== 'product' && kind !== 'group' && kind !== 'sku') || !Number.isInteger(id) || id < 1) { this.error.set('Invalid listing target.'); return; }
      this.kind = kind; this.targetId = id; this.load();
    }));
  }
  ngOnDestroy() { this.sub.unsubscribe(); }
  private receive(view: ListingView) {
    this.view.set(view);
    const l = view.listing;
    this.draft.set(l ? { revision:l.revision,slug:l.slug,category:l.category,content:{en:{...emptyText(),...l.content.en},ar:{...emptyText(),...l.content.ar},publicSpecifications:{...l.content.publicSpecifications},publicFaqs:{...l.content.publicFaqs}},
      featured:l.featured,sortOrder:l.sortOrder,packedWeightG:l.packedWeightG,packedLengthMm:l.packedLengthMm,packedWidthMm:l.packedWidthMm,
      packedHeightMm:l.packedHeightMm,variantIds:view.variants.filter(v=>v.selected).map(v=>v.productId) } : emptyDraft());
    this.dirty.set(false);
    this.gallery.set(view.media.map(m=>({...m}))); this.galleryDirty.set(false);
  }
  private fail(err: unknown) {
    const msg = (err as {error?:{message?:unknown}})?.error?.message;
    this.error.set(Array.isArray(msg) ? msg.join(' ') : typeof msg === 'string' ? msg : 'Request failed. Please reload and try again.');
    this.loading.set(false); this.busy.set(false);
  }
  load() {
    this.loading.set(true); this.error.set(''); this.view.set(null);
    this.sub.add(this.api.getStoreListing(this.kind,this.targetId).subscribe({next:v=>{this.receive(v);this.loading.set(false);},error:e=>this.fail(e)}));
  }
  async refresh() {
    if ((this.dirty() || this.galleryDirty()) && !await this.dialog.confirm('Discard unsaved changes?', 'Reloading will discard the current edits.')) return;
    this.load();
  }
  update<K extends keyof ListingDraft>(key: K, value: ListingDraft[K]) {
    this.draft.update(d=>({...d,[key]:value})); this.dirty.set(true); this.message.set('');
  }
  updateText(key: keyof ListingText, value: string) {
    const locale = this.locale();
    this.update('content',{...this.draft().content,[locale]:{...this.draft().content[locale],[key]:value}});
  }
  updateSpecification(key: PublicSpecKey, locale: ListingLocale, value: string) {
    const content=this.draft().content;
    const current=content.publicSpecifications?.[key] ?? {en:'',ar:''};
    this.update('content',{...content,publicSpecifications:{...content.publicSpecifications,[key]:{...current,[locale]:value}}});
  }
  incompleteSpecification(key: PublicSpecKey): boolean {
    const row=this.draft().content.publicSpecifications?.[key];
    return !!row && !!row.en.trim() !== !!row.ar.trim();
  }
  updateFaq(key: PublicFaqKey, locale: ListingLocale, value: string) {
    const content = this.draft().content;
    const current = content.publicFaqs?.[key] ?? {en:'',ar:''};
    this.update('content',{...content,publicFaqs:{...content.publicFaqs,[key]:{...current,[locale]:value}}});
  }
  incompleteFaq(key: PublicFaqKey): boolean {
    const row = this.draft().content.publicFaqs?.[key];
    return !!row && !!row.en.trim() !== !!row.ar.trim();
  }
  select(productId: number, checked: boolean) {
    this.update('variantIds',checked ? [...new Set([...this.draft().variantIds,productId])] : this.draft().variantIds.filter(id=>id!==productId));
  }
  numeric(key:'sortOrder'|'packedWeightG'|'packedLengthMm'|'packedWidthMm'|'packedHeightMm', value:string) {
    if (key === 'sortOrder') this.update(key,value === '' ? 0 : Number(value));
    else this.update(key,value === '' ? null : Number(value));
  }
  private mutate(request: Observable<ListingView>, message: string) {
    this.busy.set(true); this.error.set(''); this.message.set('');
    this.sub.add(request.subscribe({next:v=>{this.receive(v);this.busy.set(false);this.message.set(message);},error:e=>this.fail(e)}));
  }
  save() {
    const target = this.view()?.target;
    if (!target || !this.editable()) return;
    this.mutate(this.api.saveStoreListing(target.kind,target.id,this.draft()),'Draft saved. Readiness and preview refreshed.');
  }
  imageUrl(mediaId:string):string {
    const id=this.view()?.listing?.id;
    return id ? this.api.catalogImageUrl(id,mediaId) : '';
  }
  private mutateMedia(request:Observable<{revision:number}>,message:string) {
    const target=this.view()?.target;
    if (!target) return;
    this.mutate(request.pipe(switchMap(()=>this.api.getStoreListing(target.kind,target.id))),message);
  }
  uploadImage(event:Event,productId?:number) {
    const input=event.target as HTMLInputElement;
    const file=input.files?.[0]; input.value='';
    const listing=this.view()?.listing;
    if (!file || !listing || !this.mediaEditable() || this.galleryDirty() || this.gallery().length>=12 || (productId!==undefined&&!this.selectedVariants().some(v=>v.productId===productId))) return;
    if (file.size>8*1024*1024 || !['image/png','image/jpeg','image/webp'].includes(file.type)) {
      this.error.set('Select a JPEG, PNG or WebP image up to 8 MB.'); return;
    }
    this.mutateMedia(this.api.uploadCatalogImage(listing.id,listing.revision,file,productId),'Image uploaded; administrator approval is required.');
  }
  rotationFor(productId:number|null):ListingRotation|undefined{
    return this.view()?.rotations?.find(r=>r.productId===productId);
  }
  rotationUrl(id:string):string{
    const listing=this.view()?.listing;return listing?this.api.catalogRotationUrl(listing.id,id):'';
  }
  async uploadRotation(event:Event,productId:number){
    const input=event.target as HTMLInputElement,file=input.files?.[0];input.value='';
    const listing=this.view()?.listing;
    if(!file||!listing||!this.mediaEditable()||this.galleryDirty()||!this.selectedVariants().some(v=>v.productId===productId))return;
    if(file.size>8*1024*1024||file.type!=='image/gif'||!file.name.toLowerCase().endsWith('.gif')){
      this.error.set('Select an animated GIF up to 8 MB.');return;
    }
    if(this.rotationFor(productId)&&!await this.dialog.confirm('Replace rotation GIF','The current rotation will be replaced and the new one will need approval.'))return;
    if(!this.mediaEditable()||this.galleryDirty()||this.view()?.listing?.revision!==listing.revision)return;
    this.mutateMedia(this.api.uploadCatalogRotation(listing.id,listing.revision,file,productId),'Rotation uploaded; administrator approval is required.');
  }
  async assignLegacyRotation(productId:number){
    const listing=this.view()?.listing,asset=this.rotationFor(null);
    if(!listing||!asset||!this.mediaEditable()||this.galleryDirty()||this.rotationFor(productId)||!this.selectedVariants().some(v=>v.productId===productId))return;
    if(!await this.dialog.confirm('Assign saved GIF','Move the previously uploaded GIF to this variant? It will require approval again.'))return;
    if(!this.mediaEditable()||this.galleryDirty()||this.view()?.listing?.revision!==listing.revision)return;
    this.mutateMedia(this.api.assignCatalogRotation(listing.id,asset.id,{revision:listing.revision,productId}),'GIF assigned; administrator approval is required.');
  }
  async approveRotation(asset:ListingRotation,approved:boolean){
    const listing=this.view()?.listing;
    if(!listing||!this.admin()||!this.mediaEditable()||this.galleryDirty())return;
    if(!await this.dialog.confirm(approved?'Approve rotation':'Revoke rotation approval',approved?'Make this rotation eligible for the public store when the listing is published?':'Remove this rotation from the approved storefront?'))return;
    if(!this.mediaEditable()||this.galleryDirty()||this.view()?.listing?.revision!==listing.revision)return;
    this.mutateMedia(this.api.approveCatalogRotation(listing.id,asset.id,{revision:listing.revision,approved}),approved?'Rotation approved.':'Rotation approval revoked.');
  }
  async removeRotation(asset:ListingRotation){
    const listing=this.view()?.listing;
    if(!listing||!this.mediaEditable()||this.galleryDirty())return;
    if(!await this.dialog.confirm('Remove rotation','Remove this rotation GIF? The static product photos will remain.'))return;
    if(!this.mediaEditable()||this.galleryDirty()||this.view()?.listing?.revision!==listing.revision)return;
    this.mutateMedia(this.api.removeCatalogRotation(listing.id,asset.id,listing.revision),'Rotation removed.');
  }
  moveImage(index:number,offset:number) {
    if (!this.mediaEditable()) return;
    const items=[...this.gallery()]; const next=index+offset;
    if(next<0||next>=items.length) return;
    [items[index],items[next]]=[items[next],items[index]];
    this.gallery.set(items); this.galleryDirty.set(true);
  }
  setPrimary(id:string) {
    if (!this.mediaEditable()) return;
    this.gallery.update(items=>items.map(m=>({...m,isPrimary:m.id===id}))); this.galleryDirty.set(true);
  }
  editAlt(id:string,key:'altEn'|'altAr',value:string) {
    if (!this.mediaEditable()) return;
    this.gallery.update(items=>items.map(m=>m.id===id?{...m,[key]:value}:m)); this.galleryDirty.set(true);
  }
  variantImages(productId:number):ListingMedia[] {
    return this.gallery().filter(m=>m.variantIds?.includes(productId));
  }
  assignImage(mediaId:string,productId:number,checked:boolean) {
    if (!this.mediaEditable() || !this.selectedVariants().some(v=>v.productId===productId)) return;
    this.gallery.update(items=>items.map(m=>m.id===mediaId?{...m,variantIds:checked?[...new Set([...(m.variantIds??[]),productId])]:(m.variantIds??[]).filter(id=>id!==productId)}:m));
    this.galleryDirty.set(true);
  }
  cancelGallery() {
    this.gallery.set((this.view()?.media??[]).map(m=>({...m}))); this.galleryDirty.set(false);
  }
  saveGallery() {
    const listing=this.view()?.listing;
    if (!listing||!this.mediaEditable()||!this.galleryDirty()) return;
    this.mutateMedia(this.api.saveCatalogGallery(listing.id,{revision:listing.revision,items:this.gallery().map(({id,isPrimary,altEn,altAr,variantIds})=>({id,isPrimary,altEn,altAr,...(variantIds!==undefined?{variantIds}:{})}))}),'Gallery saved.');
  }
  async approveImage(asset:ListingMedia,approved:boolean) {
    const listing=this.view()?.listing;
    if (!listing||!this.admin()||!this.mediaEditable()||this.galleryDirty()||!asset.hasFile) return;
    const ok=await this.dialog.confirm(approved?'Approve catalog image':'Revoke image approval',
      approved?'Confirm this image is appropriate for the future public product catalog.':'Remove this image from the approved store preview?');
    if (!ok||!this.mediaEditable()||this.galleryDirty()) return;
    this.mutateMedia(this.api.approveCatalogImage(listing.id,asset.id,{revision:listing.revision,approved}),approved?'Image approved.':'Image approval revoked.');
  }
  async removeImage(asset:ListingMedia) {
    const listing=this.view()?.listing;
    if (!listing||!this.mediaEditable()||this.galleryDirty()) return;
    const ok=await this.dialog.confirm('Remove catalog image','Permanently remove this catalog copy? Existing ERP product attachments are unaffected.');
    if (!ok||!this.mediaEditable()||this.galleryDirty()) return;
    this.mutateMedia(this.api.removeCatalogImage(listing.id,asset.id,listing.revision),'Catalog image removed.');
  }
  async transition(state: ListingState) {
    const v = this.view();
    if (!this.admin() || !v?.listing || this.busy() || this.dirty() || this.galleryDirty() || (state === 'published' && v.issues.length)) return;
    const confirmed = await this.dialog.confirm('Change listing status', state === 'published' ? 'Publish this listing? Approved content, completed public specifications and FAQs can appear on the live storefront.' : 'Change listing status to ' + state + '?');
    if (!confirmed || this.busy()) return;
    this.mutate(this.api.transitionStoreListing(v.target.kind,v.target.id,{revision:v.listing.revision,state}),'Listing status updated.');
  }
}
