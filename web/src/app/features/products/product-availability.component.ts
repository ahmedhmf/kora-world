import { Component, Input, OnChanges, OnDestroy, computed, inject, signal } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { Subscription } from 'rxjs';
import { ApiService } from '../../core/services/api.service';
import { ChannelAllocationQuantities, ProductAvailability } from '../../core/models/warehouse.model';

@Component({
  selector: 'app-product-availability',
  standalone: true,
  imports: [DatePipe, DecimalPipe],
  template: `
    <section aria-label="Stock availability" class="rounded-xl border border-zinc-800 bg-zinc-900 p-4 sm:p-5 space-y-4">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 class="text-lg font-bold text-white">Stock Availability</h2>
          <p class="text-xs text-zinc-400 mt-1">Current SKU · across warehouses</p>
        </div>
        <button type="button" (click)="load()" [disabled]="loading() || saving()" class="px-3 py-2 text-sm rounded-lg border border-zinc-700 text-white disabled:opacity-40">Refresh</button>
      </div>
      @if (loading()) {
        <p role="status" class="text-sm text-zinc-400">Loading warehouse availability…</p>
      } @else if (error()) {
        <p role="alert" class="text-sm text-red-300">Could not load availability. Refresh to try again.</p>
      } @else if (view(); as v) {
        @if (!v.isActive) {
          <p class="text-sm text-amber-300">Inactive SKU — no stock is available for sale.</p>
        }
        <div class="rounded-lg border border-emerald-800/60 bg-emerald-950/20 p-4">
          <p class="text-sm text-emerald-300">Available before channel allocation</p>
          <p class="text-3xl font-bold text-white tabular-nums mt-1">{{ v.totals.available | number }} <span class="text-sm font-normal text-zinc-400">units</span></p>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-3 gap-2 text-sm">
          <div class="rounded-lg border border-zinc-800 p-3"><p class="text-xs text-zinc-400">Physical stock</p><p class="text-xl text-white font-semibold tabular-nums">{{v.totals.physical | number}}</p></div>
          <div class="rounded-lg border border-zinc-800 p-3"><p class="text-xs text-zinc-400">Event-protected</p><p class="text-xl text-white font-semibold tabular-nums">{{v.totals.eventProtected | number}}</p></div>
          <div class="rounded-lg border border-zinc-800 p-3"><p class="text-xs text-zinc-400">Inactive stock excluded</p><p class="text-xl text-white font-semibold tabular-nums">{{v.totals.excluded | number}}</p></div>
        </div>
        @if (v.totals.eventShortfall > 0) {
          <p role="alert" class="rounded-lg p-3 bg-amber-950/30 border border-amber-800 text-amber-200 text-sm">Event reservations exceed physical stock by {{v.totals.eventShortfall | number}} units in affected locations. Review the warehouse before selling.</p>
        }
        <div class="rounded-lg border border-zinc-700 p-3 sm:p-4 space-y-3">
          <h3 class="text-sm font-semibold text-white">Online Stock Reservations</h3>
          <div class="grid grid-cols-2 sm:grid-cols-3 gap-2">
            <div class="rounded-lg bg-zinc-800 p-3"><p class="text-xs text-zinc-400">Available for new online holds</p><p class="text-xl font-semibold text-emerald-300 tabular-nums">{{v.reservation.onlineAvailable | number}}</p></div>
            <div class="rounded-lg bg-zinc-800 p-3"><p class="text-xs text-zinc-400">Temporary holds</p><p class="text-xl font-semibold text-white tabular-nums">{{v.reservation.temporary | number}}</p></div>
            <div class="rounded-lg bg-zinc-800 p-3"><p class="text-xs text-zinc-400">Confirmed, awaiting fulfillment</p><p class="text-xl font-semibold text-white tabular-nums">{{v.reservation.confirmed | number}}</p></div>
          </div>
          <p class="text-xs text-zinc-400">Temporary holds expire after 15 minutes. Confirmed units stay held until fulfilled or cancelled. Refresh for the latest quantities.</p>
        </div>
        <div class="rounded-lg border border-zinc-700 p-3 sm:p-4 space-y-3">
          <div class="flex flex-wrap justify-between gap-2">
            <div>
              <h3 class="text-sm font-semibold text-white">Sales Channel Allocation</h3>
              <p class="text-xs text-zinc-400 mt-1">Planning quantities for this SKU across all warehouses.</p>
            </div>
            <span class="text-xs text-zinc-400">{{v.allocation.updatedAt ? 'Updated ' + (v.allocation.updatedAt | date:'medium') : 'Not allocated yet'}}</span>
          </div>
          <div class="grid grid-cols-2 gap-2">
            <div class="rounded-lg bg-zinc-800 p-3"><p class="text-xs text-zinc-400">Allocated</p><p class="text-xl font-semibold text-white tabular-nums">{{v.allocation.allocated | number}}</p></div>
            <div class="rounded-lg bg-zinc-800 p-3"><p class="text-xs text-zinc-400">Unallocated</p><p class="text-xl font-semibold text-emerald-300 tabular-nums">{{v.allocation.unallocated | number}}</p></div>
          </div>
          @if (v.allocation.shortfall > 0) {
            <p role="alert" class="rounded-lg border border-amber-800 bg-amber-950/30 p-3 text-sm text-amber-200">Allocation shortfall: {{v.allocation.shortfall | number}} units. Reduce the plan to match current available stock.</p>
          }
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            @for (channel of channels; track channel.key) {
              <label class="block text-sm text-zinc-300">
                {{channel.label}}
                <input type="number" min="0" step="1" max="2147483647" [value]="draft()[channel.key]" (input)="change(channel.key,$event)" [disabled]="saving()" class="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 text-white px-3 py-2 tabular-nums disabled:opacity-50">
              </label>
            }
          </div>
          @if (!validDraft()) {
            <p role="alert" class="text-sm text-amber-300">Enter whole, non-negative quantities with a total no greater than {{v.totals.available | number}} available units. Online allocation must cover {{v.reservation.held | number}} held units.</p>
          } @else {
            <p class="text-sm text-zinc-300">Unallocated after saving: <strong class="text-white">{{v.totals.available - draftTotal() | number}}</strong> units</p>
          }
          @if (saveError()) { <p role="alert" class="text-sm text-red-300">{{saveError()}}</p> }
          @if (saved()) { <p role="status" class="text-sm text-emerald-300">Allocation saved.</p> }
          <div class="flex flex-wrap justify-end gap-2">
            <button type="button" (click)="reset()" [disabled]="!dirty() || saving()" class="px-3 py-2 rounded-lg border border-zinc-700 text-sm text-white disabled:opacity-40">Reset</button>
            <button type="button" (click)="save()" [disabled]="!dirty() || !validDraft() || saving()" class="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-white text-sm font-semibold disabled:opacity-40">{{saving() ? 'Saving…' : 'Save allocation'}}</button>
          </div>
          <p class="text-xs text-zinc-400">Online fulfillment consumes online allocation. B2B, retail and buffer remain internal planning quantities.</p>
        </div>
        <div class="space-y-2">
          <h3 class="text-sm font-semibold text-white">By warehouse</h3>
          @for (w of v.warehouses; track w.warehouseId) {
            <article class="rounded-lg border border-zinc-800 p-3 space-y-2">
              <div class="flex flex-wrap justify-between gap-2">
                <div class="min-w-0">
                  <p class="text-sm font-semibold text-white break-words">{{w.warehouseName}}</p>
                  <p class="text-xs text-zinc-400 break-words">{{w.warehouseCode}}{{w.isActive ? '' : ' · Inactive'}}</p>
                </div>
                <div class="text-right shrink-0"><span class="text-lg text-emerald-300 font-semibold tabular-nums">{{w.available | number}}</span><p class="text-xs text-zinc-400">available</p></div>
              </div>
              <div class="grid grid-cols-3 gap-2 text-xs">
                <div><p class="text-zinc-400">Physical</p><p class="text-white tabular-nums">{{w.physical | number}}</p></div>
                <div><p class="text-zinc-400">Protected</p><p class="text-white tabular-nums">{{w.eventProtected | number}}</p></div>
                <div><p class="text-zinc-400">Excluded</p><p class="text-white tabular-nums">{{w.excluded | number}}</p></div>
              </div>
              @if (w.eventShortfall > 0) { <p class="text-xs text-amber-300">Event stock shortfall: {{w.eventShortfall | number}}</p> }
            </article>
          } @empty {
            <p class="text-sm text-zinc-400">No warehouse stock recorded.</p>
          }
        </div>
        <p class="text-xs text-zinc-400">Future event commitments are protected per location. Dispatched stock is already excluded from physical stock. Online holds protect physical stock but payment integration is not yet enabled.</p>
        <p class="text-xs text-zinc-500">Updated {{v.asOf | date:'medium'}}</p>
      }
    </section>
  `,
})
export class ProductAvailabilityComponent implements OnChanges, OnDestroy {
  @Input({ required: true }) productId!: number;
  private readonly api = inject(ApiService);
  private request?: Subscription;
  private saveRequest?: Subscription;
  readonly view = signal<ProductAvailability | null>(null);
  readonly loading = signal(false);
  readonly error = signal(false);
  readonly saving = signal(false);
  readonly saved = signal(false);
  readonly saveError = signal('');
  readonly channels = [
    {key:'online',label:'Online store (B2C)'},
    {key:'b2b',label:'Direct B2B'},
    {key:'retail',label:'Retail partners'},
    {key:'buffer',label:'Internal stock buffer'},
  ] as const;
  readonly draft = signal<ChannelAllocationQuantities>({online:0,b2b:0,retail:0,buffer:0});
  readonly draftTotal = computed(()=>this.channels.reduce((sum,c)=>sum+this.draft()[c.key],0));
  readonly dirty = computed(()=>this.channels.some(c=>this.draft()[c.key]!==this.view()?.allocation[c.key]));
  readonly validDraft = computed(()=>this.channels.every(c=>Number.isInteger(this.draft()[c.key]) && this.draft()[c.key]>=0 && this.draft()[c.key]<=2147483647) &&
    this.draftTotal()<=(this.view()?.totals.available??0) && this.draft().online >= (this.view()?.reservation.held??0));

  change(key:keyof ChannelAllocationQuantities,event:Event):void {
    this.draft.update(d=>({...d,[key]:(event.target as HTMLInputElement).valueAsNumber}));
    this.saved.set(false);
  }
  reset():void {
    const a=this.view()?.allocation;
    if(a) this.draft.set({online:a.online,b2b:a.b2b,retail:a.retail,buffer:a.buffer});
    this.saveError.set('');
    this.saved.set(false);
  }
  save():void {
    const v=this.view();
    if(!v || !this.dirty() || !this.validDraft() || this.saving())return;
    this.saving.set(true);
    this.saveError.set('');
    this.saveRequest=this.api.setChannelAllocation(v.productId,{...this.draft(),expectedRevision:v.allocation.revision}).subscribe({
      next: updated=>{this.view.set(updated);this.reset();this.saving.set(false);this.saved.set(true);},
      error: err=>{this.saving.set(false);this.saveError.set(err.status===409 ? 'Allocation changed in another session, or online holds changed. Refresh and review before saving.' : err.status===400 ? 'Stock or allocation is no longer valid. Refresh and review available quantities.' : 'Could not save allocation. Refresh before retrying.');},
    });
  }

  ngOnChanges(): void { this.load(); }
  load(): void {
    this.request?.unsubscribe();
    this.saveRequest?.unsubscribe();
    this.saving.set(false);
    this.saved.set(false);
    this.saveError.set('');
    this.view.set(null);
    this.error.set(false);
    this.loading.set(true);
    this.request = this.api.getProductAvailability(this.productId).subscribe({
      next: v => { this.view.set(v); this.reset(); this.loading.set(false); },
      error: () => { this.error.set(true); this.loading.set(false); },
    });
  }
  ngOnDestroy(): void { this.request?.unsubscribe(); this.saveRequest?.unsubscribe(); }
}
