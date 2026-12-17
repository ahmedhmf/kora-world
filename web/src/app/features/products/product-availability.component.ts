import { Component, Input, OnChanges, OnDestroy, inject, signal } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { Subscription } from 'rxjs';
import { ApiService } from '../../core/services/api.service';
import { ProductAvailability } from '../../core/models/warehouse.model';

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
        <button type="button" (click)="load()" [disabled]="loading()" class="px-3 py-2 text-sm rounded-lg border border-zinc-700 text-white disabled:opacity-40">Refresh</button>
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
        <p class="text-xs text-zinc-400">Future event commitments are protected per location. Dispatched stock is already excluded from physical stock. Online allocation, safety stock and checkout reservations are not yet configured.</p>
        <p class="text-xs text-zinc-500">Updated {{v.asOf | date:'medium'}}</p>
      }
    </section>
  `,
})
export class ProductAvailabilityComponent implements OnChanges, OnDestroy {
  @Input({ required: true }) productId!: number;
  private readonly api = inject(ApiService);
  private request?: Subscription;
  readonly view = signal<ProductAvailability | null>(null);
  readonly loading = signal(false);
  readonly error = signal(false);

  ngOnChanges(): void { this.load(); }
  load(): void {
    this.request?.unsubscribe();
    this.view.set(null);
    this.error.set(false);
    this.loading.set(true);
    this.request = this.api.getProductAvailability(this.productId).subscribe({
      next: v => { this.view.set(v); this.loading.set(false); },
      error: () => { this.error.set(true); this.loading.set(false); },
    });
  }
  ngOnDestroy(): void { this.request?.unsubscribe(); }
}
