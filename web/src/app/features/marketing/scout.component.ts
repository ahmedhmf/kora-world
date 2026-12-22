import { CommonModule } from '@angular/common';
import { Component, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ScoutApiService } from './scout-api.service';
import { scoutCanRun, scoutCategories, ScoutCandidate, ScoutSettings, ScoutSnapshot } from './scout.model';

@Component({
  selector: 'app-influencer-scout', standalone: true, imports: [CommonModule, FormsModule, RouterLink],
  templateUrl: './scout.component.html',
  styles: [`
    .field { display:flex; flex-direction:column; gap:.375rem; font-size:.875rem; color:#d4d4d8 }
    .control { width:100%; min-width:0; background:#18181b; border:1px solid #3f3f46; color:#fafafa; border-radius:.5rem; padding:.625rem .75rem; font-size:.875rem }
    .control:focus { outline:2px solid #a1a1aa; outline-offset:1px }
    .secondary { border:1px solid #3f3f46; color:#e4e4e7; border-radius:.5rem; padding:.5rem .875rem; font-size:.875rem }
    .secondary:hover { background:#27272a }
    button:disabled { opacity:.5; cursor:not-allowed }
  `],
})
export class ScoutComponent implements OnInit {
  private readonly api = inject(ScoutApiService);
  private readonly destroyRef = inject(DestroyRef);
  readonly data = signal<ScoutSnapshot | null>(null);
  readonly draft = signal<ScoutSettings | null>(null);
  readonly working = signal(false);
  readonly loading = signal(false);
  readonly error = signal('');
  readonly notice = signal('');
  readonly confirmRun = signal(false);
  readonly review = signal<{ candidate: ScoutCandidate; name: string; country: string } | null>(null);
  readonly categories = scoutCategories;

  ngOnInit() {
    this.refresh();
    const timer = setInterval(() => {
      if (!this.working() && this.data()?.runs.some(run => run.status === 'running')) this.refresh();
    }, 5000);
    this.destroyRef.onDestroy(() => clearInterval(timer));
  }

  refresh() {
    if (this.loading()) return;
    this.loading.set(true);
    this.api.snapshot().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: value => { this.data.set(value); if (!this.draft()) this.draft.set({...value.settings}); this.loading.set(false); },
      error: err => { this.error.set(this.message(err)); this.loading.set(false); },
    });
  }

  get dirty() { return JSON.stringify(this.draft()) !== JSON.stringify(this.data()?.settings); }
  canRun(snapshot: ScoutSnapshot) {
    return !this.working() && !this.loading() && !this.dirty && scoutCanRun(snapshot);
  }

  save(settings: ScoutSettings) {
    this.error.set(''); this.notice.set(''); this.confirmRun.set(false);
    if (settings.minFollowers > settings.maxFollowers) { this.error.set('Minimum followers cannot exceed maximum.'); return; }
    this.working.set(true);
    this.api.save({...settings}).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: value => { this.data.set(value); this.draft.set({...value.settings}); this.working.set(false); this.notice.set('Settings saved.'); },
      error: err => this.fail(err),
    });
  }

  run() {
    const snapshot = this.data();
    if (!snapshot || !this.canRun(snapshot)) return;
    this.confirmRun.set(false); this.working.set(true); this.error.set(''); this.notice.set('');
    this.api.run().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: run => { this.working.set(false); this.notice.set('Run #' + run.id + ' started. Results appear here after completion.'); this.refresh(); },
      error: err => this.fail(err),
    });
  }

  select(candidate: ScoutCandidate) {
    this.review.set({ candidate, name: candidate.name, country: candidate.country ?? '' });
    this.notice.set(''); this.error.set('');
  }

  importReview(value: {candidate:ScoutCandidate; name:string; country:string}) {
    if (!value.name.trim() || !/^[A-Za-z]{2}$/.test(value.country)) return;
    this.working.set(true); this.error.set('');
    this.api.importCandidate(value.candidate.id, {name:value.name.trim(), country:value.country.toUpperCase()})
      .pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: () => { this.review.set(null); this.working.set(false); this.notice.set('Creator imported as Discovered. Verification remains manual.'); this.refresh(); },
        error: err => this.fail(err),
      });
  }
  dismiss(candidate: ScoutCandidate) {
    this.working.set(true); this.error.set('');
    this.api.dismiss(candidate.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => { this.working.set(false); this.review.set(null); this.notice.set('Candidate dismissed.'); this.refresh(); },
      error: err => this.fail(err),
    });
  }

  private fail(err: unknown) { this.error.set(this.message(err)); this.working.set(false); }
  private message(err: unknown) {
    const value = (err as {error?:{message?:unknown}})?.error?.message;
    return Array.isArray(value) ? value.join(' · ') : typeof value === 'string' ? value : 'Could not complete the request. Please try again.';
  }
}
