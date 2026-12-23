import { CommonModule } from '@angular/common';
import { afterNextRender, Component, DestroyRef, inject, Injector, OnInit, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { MarketingApiService } from './marketing-api.service';
import { buildInfluencerPayload, collaborationStatuses, Influencer, InfluencerInput,
  newInfluencer, ProfileInput, socialPlatforms, statusLabel, toInfluencerInput } from './influencer.model';

@Component({
  selector: 'app-influencers',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './influencers.component.html',
  styles: [`
    .field { display: flex; flex-direction: column; gap: .375rem; font-size: .875rem; color: #d4d4d8; }
    .control { width: 100%; background: #18181b; border: 1px solid #3f3f46; color: #fafafa; border-radius: .5rem; padding: .625rem .75rem; font-size: .875rem; }
    .control:focus { outline: 2px solid #a1a1aa; outline-offset: 1px; }
    .secondary { border: 1px solid #3f3f46; border-radius: .5rem; padding: .5rem .875rem; color: #e4e4e7; font-size: .875rem; }
    .secondary:hover { background: #27272a; }
    button:disabled { opacity: .5; cursor: not-allowed; }
  `],
})
export class InfluencersComponent implements OnInit {
  private readonly api = inject(MarketingApiService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  readonly statuses = collaborationStatuses;
  readonly platforms = socialPlatforms;
  readonly statusLabel = statusLabel;
  readonly items = signal<Influencer[]>([]);
  readonly loading = signal(false);
  readonly saving = signal(false);
  readonly error = signal('');
  readonly formError = signal('');
  readonly notice = signal('');
  readonly total = signal(0);
  readonly offset = signal(0);
  readonly pageSize = 25;
  readonly draft = signal<InfluencerInput | null>(null);
  readonly editId = signal<number | null>(null);
  readonly deleteTarget = signal<Influencer | null>(null);
  private listRequest = 0;
  filters = { search: '', status: '', country: '', platform: '', verification: '',
    minFollowers: null as number | null, maxFollowers: null as number | null };

  private appliedFilters = { ...this.filters };

  ngOnInit() { this.load(); }

  applyFilters() { this.appliedFilters = { ...this.filters }; this.load(); }

  load(offset = 0) {
    const request = ++this.listRequest;
    this.loading.set(true);
    this.error.set('');
    const params: Record<string, string> = { offset: String(offset), limit: String(this.pageSize) };
    for (const [key, value] of Object.entries(this.appliedFilters)) {
      if (value !== '' && value !== null) params[key] = String(value).trim();
    }
    if (params['country']) params['country'] = params['country'].toUpperCase();
    this.api.list(params).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: page => {
        if (request !== this.listRequest) return;
        this.items.set(page.items); this.total.set(page.total); this.offset.set(page.offset);
        this.loading.set(false);
      },
      error: err => {
        if (request !== this.listRequest) return;
        this.loading.set(false);
        this.items.set([]); this.total.set(0); this.offset.set(0);
        this.error.set(this.message(err, 'Could not load creators. Please try again.'));
      },
    });
  }

  resetFilters() {
    this.filters = { search: '', status: '', country: '', platform: '', verification: '', minFollowers: null, maxFollowers: null };
    this.applyFilters();
  }

  private focusPanel(id: string) {
    afterNextRender(() => {
      const panel = document.getElementById(id);
      panel?.scrollIntoView({ block: 'start' });
      panel?.focus({ preventScroll: true });
    }, { injector: this.injector });
  }

  add() {
    this.notice.set(''); this.formError.set(''); this.deleteTarget.set(null);
    this.editId.set(null); this.draft.set(newInfluencer());
    this.focusPanel('editor-title');
  }

  edit(creator: Influencer) {
    this.notice.set(''); this.formError.set(''); this.deleteTarget.set(null);
    this.editId.set(creator.id); this.draft.set(toInfluencerInput(creator));
    this.focusPanel('editor-title');
  }

  cancel() { this.draft.set(null); this.editId.set(null); this.formError.set(''); }

  addProfile(draft: InfluencerInput) {
    if (draft.profiles.length >= 20) return;
    draft.profiles.push({ platform: 'instagram', username: '', profileUrl: '', followers: null,
      sourceUrl: null, verified: false });
  }

  removeProfile(draft: InfluencerInput, index: number) { draft.profiles.splice(index, 1); }
  clearVerification(profile: ProfileInput) { profile.verified = false; }

  save(draft: InfluencerInput) {
    if (this.saving()) return;
    this.formError.set('');
    const dto = buildInfluencerPayload(draft);
    if (!dto.name || !/^[A-Z]{2}$/.test(dto.country)) {
      this.formError.set('Enter a creator name and a two-letter country code.'); return;
    }
    if (dto.profiles.some(p => p.verified && !p.sourceUrl)) {
      this.formError.set('Every verified profile requires a source URL.'); return;
    }
    this.saving.set(true);
    const id = this.editId();
    const result = id === null ? this.api.create(dto) : this.api.update(id, dto);
    result.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.saving.set(false); this.cancel(); this.notice.set(id === null ? 'Creator added.' : 'Creator updated.');
        this.load();
      },
      error: err => { this.saving.set(false); this.formError.set(this.message(err, 'Could not save creator.')); },
    });
  }

  confirmDelete(creator: Influencer) {
    this.deleteTarget.set(creator);
    this.focusPanel('delete-confirmation');
  }

  remove(creator: Influencer) {
    if (this.saving()) return;
    this.saving.set(true); this.notice.set(''); this.error.set('');
    this.api.remove(creator.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.saving.set(false); this.deleteTarget.set(null); this.notice.set('Creator deleted.');
        this.load();
      },
      error: err => { this.saving.set(false); this.error.set(this.message(err, 'Could not delete creator.')); },
    });
  }

  private message(err: unknown, fallback: string): string {
    const value = (err as { error?: { message?: unknown } })?.error?.message;
    if (Array.isArray(value)) return value.join(' · ');
    return typeof value === 'string' ? value : fallback;
  }
}
