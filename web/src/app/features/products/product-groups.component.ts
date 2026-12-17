import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { Observable, Subscription, forkJoin } from 'rxjs';
import { ApiService } from '../../core/services/api.service';
import { AuthService } from '../../core/services/auth.service';
import { DialogService } from '../../core/services/dialog.service';
import { canManageCommercePricing } from '../../core/models/commerce-pricing.model';
import { ProductGroupCandidate, ProductGroupDetail, ProductGroupSummary, ProductGroupVariant } from '../../core/models/commerce-groups.model';

type Draft = { sizeLabel: string; colorLabel: string };

@Component({
  selector: 'app-product-groups',
  standalone: true,
  imports: [RouterLink],
  templateUrl: './product-groups.component.html',
})
export class ProductGroupsComponent implements OnInit, OnDestroy {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly dialog = inject(DialogService);
  private readonly route = inject(ActivatedRoute);
  private readonly requests = new Subscription();
  private detailRequest?: Subscription;
  private destroyed = false;
  readonly allowed = computed(() => canManageCommercePricing(this.auth.currentUser()?.role));
  readonly groups = signal<ProductGroupSummary[]>([]);
  readonly candidates = signal<ProductGroupCandidate[]>([]);
  readonly detail = signal<ProductGroupDetail | null>(null);
  readonly selectedId = signal<number | null>(null);
  readonly loading = signal(false);
  readonly detailLoading = signal(false);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly message = signal<string | null>(null);
  readonly newName = signal('');
  readonly groupName = signal('');
  readonly query = signal('');
  readonly candidateId = signal<number | null>(null);
  readonly attachSize = signal('');
  readonly attachColor = signal('');
  readonly drafts = signal<Record<number, Draft>>({});
  readonly selectedCandidate = computed(() => this.candidates().find(c => c.productId === this.candidateId()) ?? null);
  readonly filteredCandidates = computed(() => {
    const term = this.query().trim().toLowerCase();
    return this.candidates().filter(c => c.groupId !== this.selectedId() &&
      (!term || [c.name, c.articleNumber, c.groupName, c.productSize].some(value => value?.toLowerCase().includes(term))));
  });

  ngOnInit(): void {
    const id = Number(this.route.snapshot.queryParamMap.get('groupId'));
    this.reload(Number.isSafeInteger(id) && id > 0 ? id : null);
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.requests.unsubscribe();
    this.detailRequest?.unsubscribe();
  }

  private showError(error: unknown): void {
    const response = error as { error?: { message?: unknown } };
    this.error.set(typeof response?.error?.message === 'string' ? response.error.message : 'Request failed. Please reload and try again.');
  }

  reload(preferred = this.selectedId()): void {
    if (!this.allowed() || this.busy() || this.loading()) return;
    this.detailRequest?.unsubscribe();
    this.detailLoading.set(false);
    this.loading.set(true);
    this.error.set(null);
    this.requests.add(forkJoin({ groups: this.api.getProductGroups(), candidates: this.api.getProductGroupCandidates() }).subscribe({
      next: ({ groups, candidates }) => {
        this.groups.set(groups);
        this.candidates.set(candidates);
        this.loading.set(false);
        const nextId = groups.some(g => g.id === preferred) ? preferred : groups[0]?.id ?? null;
        this.open(nextId);
      },
      error: error => { this.loading.set(false); this.showError(error); },
    }));
  }

  open(groupId: number | null): void {
    if (!this.allowed() || this.busy() || this.loading()) return;
    this.detailRequest?.unsubscribe();
    this.selectedId.set(groupId);
    this.detail.set(null);
    this.detailLoading.set(false);
    this.groupName.set('');
    this.query.set('');
    this.choose('');
    this.drafts.set({});
    if (groupId === null) return;
    this.detailLoading.set(true);
    this.detailRequest = this.api.getProductGroup(groupId).subscribe({
      next: detail => {
        this.detail.set(detail);
        this.groupName.set(detail.name);
        this.drafts.set(Object.fromEntries(detail.variants.map(v => [v.productId,
          { sizeLabel: v.sizeLabel ?? '', colorLabel: v.colorLabel ?? '' }])));
        this.detailLoading.set(false);
      },
      error: error => { this.detailLoading.set(false); this.showError(error); },
    });
  }

  choose(value: string): void {
    const id = Number(value);
    const candidate = this.candidates().find(p => p.productId === id);
    this.candidateId.set(candidate?.productId ?? null);
    this.attachSize.set(candidate ? (candidate.groupId !== null ? candidate.sizeLabel ?? '' : candidate.productSize ?? '') : '');
    this.attachColor.set(candidate?.colorLabel ?? '');
  }

  private mutate<T>(request: Observable<T>, onSuccess: (value: T) => void): void {
    this.busy.set(true);
    this.error.set(null);
    this.message.set(null);
    this.requests.add(request.subscribe({
      next: result => { this.busy.set(false); onSuccess(result); },
      error: error => { this.busy.set(false); this.showError(error); },
    }));
  }

  create(): void {
    if (!this.allowed() || this.busy() || this.loading() || !this.newName().trim()) return;
    this.mutate(this.api.createProductGroup(this.newName().trim()), group => {
      this.newName.set('');
      this.message.set('Group created.');
      this.reload(group.id);
    });
  }

  rename(): void {
    const group = this.detail();
    if (!this.allowed() || this.busy() || this.loading() || !group || !this.groupName().trim()) return;
    this.mutate(this.api.renameProductGroup(group.id, this.groupName().trim()), () => {
      this.message.set('Group renamed.');
      this.reload(group.id);
    });
  }

  async attach(): Promise<void> {
    const group = this.detail();
    const candidate = this.selectedCandidate();
    if (!this.allowed() || this.busy() || this.loading() || !group || !candidate || candidate.groupId === group.id) return;
    if (candidate.groupId !== null) {
      this.busy.set(true);
      const confirmed = await this.dialog.confirm('Move product variant', 'Move ' + candidate.articleNumber + ' from ' + candidate.groupName + ' to ' + group.name + '? Its price, inventory and product record are unchanged.');
      this.busy.set(false);
      if (!confirmed || this.destroyed || !this.allowed()) return;
    }
    this.mutate(this.api.setProductGroupVariant(group.id, candidate.productId, {
      expectedGroupId: candidate.groupId, sizeLabel: this.attachSize(), colorLabel: this.attachColor(),
    }), () => {
      this.message.set(candidate.groupId === null ? 'Variant attached.' : 'Variant moved.');
      this.reload(group.id);
    });
  }

  editDraft(productId: number, field: keyof Draft, value: string): void {
    this.drafts.update(drafts => ({ ...drafts, [productId]: { ...drafts[productId], [field]: value } }));
  }

  saveVariant(variant: ProductGroupVariant): void {
    const group = this.detail();
    const draft = this.drafts()[variant.productId];
    if (!this.allowed() || this.busy() || this.loading() || !group || !variant.isActive || !draft) return;
    this.mutate(this.api.setProductGroupVariant(group.id, variant.productId, {
      expectedGroupId: group.id, ...draft,
    }), () => {
      this.message.set('Variant options updated.');
      this.reload(group.id);
    });
  }

  async detach(variant: ProductGroupVariant): Promise<void> {
    const group = this.detail();
    if (!this.allowed() || this.busy() || this.loading() || !group) return;
    this.busy.set(true);
    const confirmed = await this.dialog.confirm('Detach product variant', 'Detach ' + variant.articleNumber + ' from ' + group.name + '? This does not delete the product or its prices and stock.');
    this.busy.set(false);
    if (!confirmed || this.destroyed || !this.allowed()) return;
    this.mutate(this.api.detachProductGroupVariant(group.id, variant.productId), () => {
      this.message.set('Variant detached.');
      this.reload(group.id);
    });
  }
}
