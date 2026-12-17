import { Component, Input, OnChanges, OnDestroy, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';
import { ApiService } from '../../core/services/api.service';
import { AuthService } from '../../core/services/auth.service';
import { canManageCommercePricing } from '../../core/models/commerce-pricing.model';
import { ProductGroupMembership } from '../../core/models/commerce-groups.model';

@Component({
  selector: 'app-product-group-membership',
  standalone: true,
  imports: [RouterLink],
  template: `
    @if (allowed()) {
      <section class="bg-zinc-900 border border-zinc-800 rounded-xl p-5 space-y-2">
        <h2 class="text-lg font-bold text-white">Product Group</h2>
        @if (loading()) { <p class="text-zinc-400 text-sm" role="status">Loading group…</p> }
        @else if (error()) { <p class="text-red-300 text-sm" role="alert">Could not load product group.</p> }
        @else if (membership(); as group) {
          <a routerLink="/products/groups" [queryParams]="{groupId: group.groupId}" class="text-white font-semibold hover:underline">{{ group.groupName }}</a>
          <p class="text-zinc-400 text-sm">Size: {{ group.sizeLabel || '—' }} · Color: {{ group.colorLabel || '—' }}</p>
        } @else {
          <p class="text-zinc-400 text-sm">Standalone product — not assigned to a group.</p>
        }
        <a routerLink="/products/groups" class="text-sm text-zinc-300 hover:text-white underline">Manage product groups</a>
      </section>
    }
  `,
})
export class ProductGroupMembershipComponent implements OnChanges, OnDestroy {
  @Input({ required: true }) productId!: number;
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private request?: Subscription;
  readonly allowed = computed(() => canManageCommercePricing(this.auth.currentUser()?.role));
  readonly membership = signal<ProductGroupMembership | null>(null);
  readonly loading = signal(false);
  readonly error = signal(false);

  ngOnChanges(): void {
    this.request?.unsubscribe();
    this.membership.set(null);
    this.loading.set(false);
    this.error.set(false);
    if (!this.allowed()) return;
    this.loading.set(true);
    this.request = this.api.getProductGroupMembership(this.productId).subscribe({
      next: group => { this.membership.set(group); this.loading.set(false); },
      error: () => { this.error.set(true); this.loading.set(false); },
    });
  }

  ngOnDestroy(): void { this.request?.unsubscribe(); }
}
