import { Component, Input, OnChanges, OnDestroy, SimpleChanges, computed, inject, signal } from '@angular/core';
import { catchError, forkJoin, Observable, of, Subscription } from 'rxjs';
import { ApiService } from '../../core/services/api.service';
import { AuthService } from '../../core/services/auth.service';
import {
  B2bPrice, B2bPriceTier, RetailPrice, canManageCommercePricing, formatPriceMinor, parsePriceMinor,
} from '../../core/models/commerce-pricing.model';

type PriceRow = {
  key: string;
  kind: 'retail' | B2bPriceTier;
  price: RetailPrice | B2bPrice;
  draft: string;
  saving: boolean;
  error: string | null;
  saved: boolean;
};

@Component({
  selector: 'app-commerce-pricing',
  standalone: true,
  templateUrl: './commerce-pricing.component.html',
})
export class CommercePricingComponent implements OnChanges, OnDestroy {
  @Input({ required: true }) productId!: number;
  @Input() editable = false;
  @Input() active = true;
  @Input() draftSourceId: number | null = null;

  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  readonly allowed = computed(() => canManageCommercePricing(this.auth.currentUser()?.role));
  private requests = new Subscription();
  readonly rows = signal<PriceRow[]>([]);
  readonly loading = signal(false);
  readonly loadError = signal<string | null>(null);
  readonly sourceWarning = signal(false);
  readonly inheritedDrafts = signal(false);
  readonly retailRows = computed(() => this.rows().filter(row => row.kind === 'retail'));
  readonly b2bRows = computed(() => this.rows().filter(row => row.kind !== 'retail'));
  readonly formatPrice = formatPriceMinor;

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['productId'] || changes['draftSourceId']) this.load();
  }

  ngOnDestroy(): void {
    this.requests.unsubscribe();
  }

  load(): void {
    this.requests.unsubscribe();
    this.requests = new Subscription();
    this.rows.set([]);
    this.loadError.set(null);
    this.sourceWarning.set(false);
    this.inheritedDrafts.set(false);
    this.loading.set(false);
    if (!this.allowed() || !Number.isSafeInteger(this.productId) || this.productId <= 0) return;
    this.loading.set(true);
    const sourceId = this.draftSourceId;
    const source$ = this.editable && this.active && sourceId !== null &&
      Number.isSafeInteger(sourceId) && sourceId > 0 && sourceId !== this.productId
      ? forkJoin({ retail: this.api.getRetailPrices(sourceId), b2b: this.api.getB2bPrices(sourceId) }).pipe(
        catchError(() => { this.sourceWarning.set(true); return of(null); }),
      )
      : of(null);
    this.requests.add(forkJoin({
      retail: this.api.getRetailPrices(this.productId),
      b2b: this.api.getB2bPrices(this.productId),
      source: source$,
    }).subscribe({
      next: ({ retail, b2b, source }) => {
        const rows = [
          ...retail.map(price => this.makeRow('retail', price)),
          ...b2b.map(price => this.makeRow(price.tier, price)),
        ];
        // Only seed empty target prices; never overwrite a configured variant price.
        // Matching exact lists/tiers keeps tax treatment, currency and exponent consistent.
        if (source) {
          for (const row of rows) {
            if (row.price.amountMinor !== null) continue;
            const sourcePrice = row.kind === 'retail'
              ? source.retail.find(p => p.priceListId === row.price.priceListId)
              : source.b2b.find(p => p.priceListId === row.price.priceListId && p.tier === row.kind);
            if (sourcePrice && sourcePrice.amountMinor !== null &&
              sourcePrice.currency === row.price.currency &&
              sourcePrice.minorUnitExponent === row.price.minorUnitExponent &&
              sourcePrice.taxTreatment === row.price.taxTreatment) {
              row.draft = formatPriceMinor(sourcePrice.amountMinor, row.price.minorUnitExponent);
              this.inheritedDrafts.set(true);
            }
          }
        }
        this.rows.set(rows);
        this.loading.set(false);
      },
      error: () => {
        this.loadError.set('Could not load commerce prices. No prices have been changed.');
        this.loading.set(false);
      },
    }));
  }

  private makeRow(kind: PriceRow['kind'], price: PriceRow['price']): PriceRow {
    return {
      key: kind + '-' + price.priceListId, kind, price,
      draft: formatPriceMinor(price.amountMinor, price.minorUnitExponent),
      saving: false, error: null, saved: false,
    };
  }

  label(kind: PriceRow['kind']): string {
    switch (kind) {
      case 'retail': return 'Retail / Unit price';
      case '50_plus': return '50+ price';
      case '100_plus': return '100+ price';
      case 'bulk': return 'Bulk price';
    }
  }

  description(kind: PriceRow['kind']): string {
    switch (kind) {
      case 'retail': return 'Future online store and direct sales';
      case '50_plus': return '50–99 units of this product';
      case '100_plus': return '100+ units of this product';
      case 'bulk': return 'Manually negotiated · No minimum quantity';
    }
  }

  taxLabel(treatment: PriceRow['price']['taxTreatment']): string {
    return treatment === 'inclusive' ? 'Tax included'
      : treatment === 'exclusive' ? 'Tax excluded' : 'Tax treatment unconfirmed';
  }

  retailReady(row: PriceRow): boolean {
    return row.kind === 'retail' && (row.price as RetailPrice).priceReady && this.active;
  }

  validAmount(row: PriceRow): number | null {
    return parsePriceMinor(row.draft, row.price.minorUnitExponent);
  }

  canSave(row: PriceRow): boolean {
    const amount = this.validAmount(row);
    return this.allowed() && this.editable && this.active && !row.saving &&
      amount !== null && amount !== row.price.amountMinor;
  }

  private patch(key: string, patch: Partial<PriceRow>): void {
    this.rows.update(rows => rows.map(row => row.key === key ? { ...row, ...patch } : row));
  }

  edit(row: PriceRow, value: string): void {
    if (!this.allowed() || !this.editable || !this.active || row.saving) return;
    this.patch(row.key, { draft: value, error: null, saved: false });
  }

  hasSavableDrafts(): boolean {
    return this.rows().some(row => this.canSave(row));
  }

  saveDrafts(): void {
    for (const row of this.rows()) if (this.canSave(row)) this.save(row.key);
  }

  save(key: string): void {
    const row = this.rows().find(item => item.key === key);
    if (!row || !this.canSave(row)) return;
    const amount = this.validAmount(row)!;
    this.patch(key, { saving: true, error: null, saved: false });
    const request: Observable<RetailPrice | B2bPrice> = row.kind === 'retail'
      ? this.api.setRetailPrice(this.productId, row.price.priceListId, amount)
      : this.api.setB2bPrice(this.productId, row.price.priceListId, row.kind, amount);
    this.requests.add(request.subscribe({
      next: price => {
        this.patch(key, {
          price, draft: formatPriceMinor(price.amountMinor, price.minorUnitExponent),
          saving: false, saved: true,
        });
      },
      error: () => {
        this.patch(key, { saving: false, error: 'Price could not be saved. Check the connection and try again.' });
      },
    }));
  }
}
