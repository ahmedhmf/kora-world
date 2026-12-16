import { Component, computed, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subscription } from 'rxjs';
import { LucideAngularModule } from 'lucide-angular';
import { AuthService } from '../../core/services/auth.service';
import { DashboardOverview, monthSeries } from './dashboard.model';

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, LucideAngularModule],
  templateUrl: './dashboard.component.html',
  styleUrls: ['./dashboard.component.css', './dashboard-panels.css'],
})
export class DashboardComponent implements OnInit {
  readonly auth = inject(AuthService);
  private readonly http = inject(HttpClient);
  private readonly destroyRef = inject(DestroyRef);
  private request?: Subscription;
  private readonly base = ['localhost', '127.0.0.1'].includes(window.location.hostname) ? 'http://localhost:3000' : '/api';

  readonly month = signal(this.currentMonth());
  readonly data = signal<DashboardOverview | null>(null);
  readonly loading = signal(true);
  readonly error = signal(false);
  readonly target = signal<number | null>(null);
  readonly targetInput = signal<number | null>(null);
  readonly targetError = signal('');
  readonly editingTarget = signal(false);
  readonly customerId = signal<number | null>(null);
  readonly financeCurrency = signal('');
  readonly trend = computed(() => monthSeries(this.month(), this.data()?.sales?.trend ?? []));
  readonly currentSales = computed(() => this.trend().at(-1)!);
  readonly maxBalls = computed(() => Math.max(1, ...this.trend().map(row => row.balls)));
  readonly targetPercent = computed(() => this.target() ? Math.round(this.currentSales().balls / this.target()! * 100) : 0);
  readonly selectedReceivables = computed(() => {
    const finance = this.data()?.finance;
    return (finance?.customers ?? []).filter(c => c.currency === this.financeCurrency()).slice(0, 5);
  });
  readonly firstName = computed(() => (this.auth.currentUser()?.name ?? '').trim().split(/\s+/)[0]);
  readonly attentionCount = computed(() => {
    const d = this.data();
    return (d?.production?.overdueOrders ?? 0) + (d?.production?.reviewSamples ?? 0)
      + (d?.inventory?.lowCount ?? 0) + (d?.approvals?.total ?? 0) + (d?.deliveries?.total ?? 0);
  });

  ngOnInit(): void { this.loadTarget(); this.refresh(); }

  changeMonth(month: string): void {
    if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month) || month === this.month()) return;
    this.month.set(month);
    this.editingTarget.set(false);
    this.loadTarget();
    this.refresh();
  }

  refresh(): void {
    this.request?.unsubscribe();
    this.loading.set(true);
    this.error.set(false);
    this.data.set(null);
    this.request = this.http.get<DashboardOverview>(this.base + '/dashboard', { params: { month: this.month() } })
      .pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: result => {
          this.data.set(result);
          const currencies = result.finance?.currencies ?? [];
          if (!currencies.some(c => c.currency === this.financeCurrency())) {
            this.financeCurrency.set(currencies.find(c => c.currency === 'EGP')?.currency ?? currencies[0]?.currency ?? '');
          }
          if (!result.customers?.some(c => c.id === this.customerId())) this.customerId.set(null);
          this.loading.set(false);
        },
        error: () => { this.error.set(true); this.loading.set(false); },
      });
  }
  monthLabel(month: string, short = false): string {
    return new Intl.DateTimeFormat('en-GB', { month: short ? 'short' : 'long', year: short ? undefined : 'numeric', timeZone: 'UTC' })
      .format(new Date(month + '-01T00:00:00Z'));
  }
  trendDescription(): string { return this.trend().map(row => this.monthLabel(row.month) + ': ' + row.balls).join(', '); }
  statusLabel(status: string): string { return status.replace(/_/g, ' '); }
  openTarget(): void {
    this.targetInput.set(this.target());
    this.targetError.set('');
    this.editingTarget.set(true);
    document.getElementById('dashboard-target')?.scrollIntoView({ block: 'nearest' });
  }
  saveTarget(): void {
    const value = this.targetInput();
    if (value !== null && (!Number.isSafeInteger(value) || value <= 0 || value > 100000000)) {
      this.targetError.set('Enter a positive whole number up to 100,000,000.');
      return;
    }
    try {
      if (value === null) localStorage.removeItem(this.targetKey());
      else localStorage.setItem(this.targetKey(), String(value));
      this.target.set(value);
      this.editingTarget.set(false);
    } catch { this.targetError.set('Your browser could not save this target.'); }
  }
  private targetKey(): string { return 'kora.dashboard.target.' + (this.auth.currentUser()?.id ?? this.auth.currentUser()?.email ?? 'user') + '.' + this.month(); }
  private loadTarget(): void {
    this.target.set(null);
    this.targetError.set('');
    try {
      const raw = localStorage.getItem(this.targetKey());
      const value = Number(raw);
      if (Number.isSafeInteger(value) && value > 0) this.target.set(value);
    } catch { /* Local targets are optional. */ }
  }
  private currentMonth(): string {
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit' }).formatToParts(new Date());
    return parts.find(p => p.type === 'year')!.value + '-' + parts.find(p => p.type === 'month')!.value;
  }
}
