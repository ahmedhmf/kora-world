import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { Subscription, Observable } from 'rxjs';
import { ApiService } from '../../core/services/api.service';
import { AuthService } from '../../core/services/auth.service';
import { DialogService } from '../../core/services/dialog.service';
import { formatPriceMinor } from '../../core/models/commerce-pricing.model';
import { ListingDraft, ListingLocale, ListingState, ListingTarget, ListingText, ListingView } from '../../core/models/store-listing.model';

const emptyText = (): ListingText => ({name:'',description:'',shortDescription:'',seoTitle:'',seoDescription:''});
const emptyDraft = (): ListingDraft => ({revision:0,slug:null,content:{en:emptyText(),ar:emptyText()},category:null,featured:false,sortOrder:0,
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
  readonly locale = signal<ListingLocale>('en');
  readonly previewLocale = signal<ListingLocale>('en');
  readonly preview = computed(() => this.view()?.preview?.[this.previewLocale()] ?? null);
  readonly editable = computed(() => !!this.view() && !this.busy() && (!this.view()?.listing || this.view()?.listing?.state === 'draft'));
  readonly state = computed(() => this.view()?.listing?.state ?? 'draft');
  readonly formatPrice = (minor: number | null) => minor === null ? 'Not configured' : formatPriceMinor(minor,2) + ' EGP';
  readonly textFields: { key: keyof ListingText; label: string; max: number; multiline: boolean }[] = [
    {key:'name',label:'Product name',max:150,multiline:false}, {key:'shortDescription',label:'Short description (optional)',max:500,multiline:true},
    {key:'description',label:'Full description',max:10000,multiline:true}, {key:'seoTitle',label:'SEO title (optional)',max:150,multiline:false},
    {key:'seoDescription',label:'SEO description (optional)',max:500,multiline:true},
  ];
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
    this.draft.set(l ? { revision:l.revision,slug:l.slug,category:l.category,content:{en:{...emptyText(),...l.content.en},ar:{...emptyText(),...l.content.ar}},
      featured:l.featured,sortOrder:l.sortOrder,packedWeightG:l.packedWeightG,packedLengthMm:l.packedLengthMm,packedWidthMm:l.packedWidthMm,
      packedHeightMm:l.packedHeightMm,variantIds:view.variants.filter(v=>v.selected).map(v=>v.productId) } : emptyDraft());
    this.dirty.set(false);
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
    if (this.dirty() && !await this.dialog.confirm('Discard unsaved changes?', 'Reloading will discard the current edits.')) return;
    this.load();
  }
  update<K extends keyof ListingDraft>(key: K, value: ListingDraft[K]) {
    this.draft.update(d=>({...d,[key]:value})); this.dirty.set(true); this.message.set('');
  }
  updateText(key: keyof ListingText, value: string) {
    const locale = this.locale();
    this.update('content',{...this.draft().content,[locale]:{...this.draft().content[locale],[key]:value}});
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
  async transition(state: ListingState) {
    const v = this.view();
    if (!this.admin() || !v?.listing || this.busy() || this.dirty() || (state === 'published' && v.issues.length)) return;
    const confirmed = await this.dialog.confirm('Change listing status', state === 'published' ? 'Mark this listing published in KORA World? This does not launch the storefront.' : 'Change listing status to ' + state + '?');
    if (!confirmed || this.busy()) return;
    this.mutate(this.api.transitionStoreListing(v.target.kind,v.target.id,{revision:v.listing.revision,state}),'Listing status updated.');
  }
}
