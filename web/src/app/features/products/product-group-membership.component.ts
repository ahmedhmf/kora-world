import { Component, Input, OnChanges, OnDestroy, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { of, Subscription, switchMap } from 'rxjs';
import { ApiService } from '../../core/services/api.service';
import { AuthService } from '../../core/services/auth.service';
import { canManageCommercePricing } from '../../core/models/commerce-pricing.model';
import { ProductGroupDetail, ProductGroupMembership } from '../../core/models/commerce-groups.model';

@Component({
  selector: 'app-product-group-membership',
  standalone: true,
  imports: [RouterLink],
  template: `
    @if (allowed()) {
      <section class="bg-zinc-900 border border-zinc-800 rounded-xl p-5 space-y-4" aria-label="Product variants">
        <div class="flex flex-wrap justify-between items-start gap-3">
          <div class="min-w-0">
            <h2 class="text-lg font-bold text-white">Product Variants</h2>
            @if (membership(); as group) {
              <p class="text-sm text-zinc-400 mt-1 break-words">{{ group.groupName }}</p>
            }
          </div>
          <div class="flex flex-wrap gap-2">
          @if (active && !loading() && !error()) {
            <a routerLink="/products/new" [queryParams]="{variantOf: productId}" class="px-3 py-2 rounded-lg bg-white text-zinc-900 text-sm font-semibold hover:bg-zinc-200">+ Add Variant</a>
          }
          <a routerLink="/products/groups" [queryParams]="membership() ? {groupId: membership()!.groupId} : {}"
            class="px-3 py-2 rounded-lg border border-zinc-700 text-sm font-semibold text-white hover:bg-zinc-800">Manage variants</a>
          </div>
        </div>
        @if (loading()) { <p class="text-zinc-400 text-sm" role="status">Loading variants…</p> }
        @else if (error()) { <p class="text-red-300 text-sm" role="alert">Could not load all product variants. Use Manage variants to try again.</p> }
        @else if (family(); as group) {
          <p class="text-xs text-zinc-400">Each size and color combination has its own SKU, stock and selling prices in KORA World.</p>
          <div class="space-y-2">
            @for (variant of group.variants; track variant.productId) {
              <article class="rounded-lg border border-zinc-800 bg-zinc-950/50 p-3 space-y-2" [class.border-zinc-500]="variant.productId === productId">
                <div class="flex flex-wrap justify-between items-start gap-2">
                  <div class="min-w-0">
                    @if (variant.productId === productId) {
                      <p class="text-white font-semibold text-sm break-words">{{ variant.name }}</p>
                    } @else {
                      <a [routerLink]="['/products', variant.productId]" class="text-white font-semibold text-sm hover:underline break-words">{{ variant.name }}</a>
                    }
                    <p class="text-xs font-mono text-zinc-400 break-words">{{ variant.articleNumber }}</p>
                  </div>
                  <div class="flex flex-wrap gap-2">
                    @if (variant.productId === productId) { <span class="text-xs text-white bg-zinc-700 rounded px-2 py-1">Current SKU</span> }
                    @if (!variant.isActive) { <span class="text-xs text-amber-300">Inactive</span> }
                  </div>
                </div>
                <div class="grid grid-cols-2 gap-3 text-sm">
                  <div class="min-w-0"><span class="block text-xs text-zinc-400">Size</span><span class="text-white break-words">{{ variant.sizeLabel || variant.productSize || '—' }}</span></div>
                  <div class="min-w-0"><span class="block text-xs text-zinc-400">Color</span><span class="text-white break-words">{{ variant.colorLabel || '—' }}</span></div>
                </div>
                @if (variant.isActive) {
                  <a [routerLink]="['/products', variant.productId, 'edit']" class="inline-block text-sm text-zinc-300 hover:text-white underline">Edit SKU &amp; prices</a>
                }
              </article>
            } @empty { <p class="text-sm text-zinc-400">No variants found in this group.</p> }
          </div>
        } @else {
          <p class="text-zinc-400 text-sm">Standalone product. To offer other sizes or colors, create or attach individual SKUs in Product Groups.</p>
        }
      </section>
    }
  `,
})
export class ProductGroupMembershipComponent implements OnChanges, OnDestroy {
  @Input({ required: true }) productId!: number;
  @Input() active = true;
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private request?: Subscription;
  readonly allowed = computed(() => canManageCommercePricing(this.auth.currentUser()?.role));
  readonly membership = signal<ProductGroupMembership | null>(null);
  readonly family = signal<ProductGroupDetail | null>(null);
  readonly loading = signal(false);
  readonly error = signal(false);

  ngOnChanges(): void {
    this.request?.unsubscribe();
    this.membership.set(null);
    this.family.set(null);
    this.loading.set(false);
    this.error.set(false);
    if (!this.allowed()) return;
    this.loading.set(true);
    this.request = this.api.getProductGroupMembership(this.productId).pipe(
      switchMap(group => {
        this.membership.set(group);
        return group ? this.api.getProductGroup(group.groupId) : of(null);
      }),
    ).subscribe({
      next: group => { this.family.set(group); this.loading.set(false); },
      error: () => { this.error.set(true); this.loading.set(false); },
    });
  }

  ngOnDestroy(): void { this.request?.unsubscribe(); }
}
