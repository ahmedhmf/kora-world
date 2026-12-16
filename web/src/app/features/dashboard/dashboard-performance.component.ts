import { Component, computed, DestroyRef, effect, inject, input, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subscription } from 'rxjs';
import { CompanyTarget, currencyCents, compareCents, Metric, Period, PerformanceOverview, progressPercent, targetEditValue } from './dashboard-performance.model';

@Component({
  selector:'app-dashboard-performance',
  standalone:true,
  imports:[CommonModule,FormsModule,RouterLink],
  templateUrl:'./dashboard-performance.component.html',
  styleUrl:'./dashboard-performance.component.css',
})
export class DashboardPerformanceComponent {
  readonly month = input.required<string>();
  readonly refreshKey = input(0);
  private readonly http = inject(HttpClient);
  private readonly destroy = inject(DestroyRef);
  private readonly base = ['localhost','127.0.0.1'].includes(window.location.hostname) ? 'http://localhost:3000' : '/api';
  private request?: Subscription;
  readonly period = signal<Period>('month');
  readonly data = signal<PerformanceOverview | null>(null);
  readonly loading = signal(true);
  readonly error = signal('');
  readonly currency = signal('EGP');
  readonly productMode = signal<'top'|'low'>('top');
  readonly productSort = signal<'units'|'revenue'>('units');
  readonly customerSort = signal<'units'|'revenue'>('units');
  readonly productSearch = signal('');
  readonly customerSearch = signal('');
  readonly showAllProducts = signal(false);
  readonly showAllCustomers = signal(false);
  readonly editing = signal(false);
  readonly editId = signal<number | null>(null);
  readonly metric = signal<Metric>('balls');
  readonly scope = signal('');
  readonly value = signal('');
  readonly saving = signal(false);
  readonly savingError = signal('');
  readonly notice = signal('');
  readonly pendingDelete = signal<number|null>(null);
  readonly cents = currencyCents;
  readonly progress = progressPercent;
  readonly products = computed(() => {
    const term = this.productSearch().trim().toLowerCase();
    const rows = (this.data()?.products ?? []).filter(p =>
      (this.productMode()==='low' ? p.active : p.units>0) &&
      (p.name + ' ' + p.articleNumber).toLowerCase().includes(term));
    const direction = this.productMode()==='top' ? -1 : 1;
    return rows.sort((a,b) => direction * (this.productSort()==='revenue'
      ? compareCents(currencyCents(a.revenue,this.currency()),currencyCents(b.revenue,this.currency())) : a.units-b.units)
      || a.name.localeCompare(b.name) || a.id-b.id);
  });
  readonly customers = computed(() => {
    const term = this.customerSearch().trim().toLowerCase();
    return (this.data()?.customers ?? []).filter(c => c.name.toLowerCase().includes(term))
      .sort((a,b) => -(this.customerSort()==='revenue'
        ? compareCents(currencyCents(a.revenue,this.currency()),currencyCents(b.revenue,this.currency())) : a.units-b.units)
        || a.name.localeCompare(b.name) || a.id-b.id);
  });
  readonly barMax = computed(() => Math.max(1,...this.products().map(p=>p.units)));
  readonly editingTarget = computed(() => this.data()?.targets.find(t => t.id === this.editId()) ?? null);
  readonly selectedRevenue = computed(() => currencyCents(this.data()?.revenue ?? [],this.currency()));

  constructor() {
    effect(() => {
      const month = this.month(), period = this.period();
      this.refreshKey();
      this.editing.set(false); this.pendingDelete.set(null);
      this.load(month,period);
    });
  }
  load(month = this.month(), period = this.period()): void {
    this.request?.unsubscribe();
    this.loading.set(true); this.error.set(''); this.data.set(null);
    this.request=this.http.get<PerformanceOverview>(this.base+'/dashboard/performance',{params:{month,period}})
      .pipe(takeUntilDestroyed(this.destroy)).subscribe({
        next:d=>{this.data.set(d);if(!d.currencies.includes(this.currency()))this.currency.set(d.currencies[0]??'EGP');this.loading.set(false);},
        error:()=>{this.error.set('Sales performance could not be loaded. Please try again.');this.loading.set(false);},
      });
  }
  selectPeriod(period: Period): void {
    if (this.saving()) return;
    this.period.set(period); this.showAllProducts.set(false); this.showAllCustomers.set(false); this.notice.set('');
  }
  startTarget(target?: CompanyTarget): void {
    if (!this.data()?.canManageTargets || this.saving()) return;
    this.editing.set(true); this.pendingDelete.set(null); this.savingError.set(''); this.notice.set('');
    this.editId.set(target?.id ?? null);
    this.metric.set(target?.metric ?? 'balls'); this.scope.set(target?.scope ?? '');
    this.value.set(target ? targetEditValue(target) : '');
  }
  changeMetric(metric: Metric): void {
    this.metric.set(metric); this.scope.set(metric==='revenue'?this.currency():'');
    this.value.set(''); this.savingError.set('');
  }
  save(): void {
    const d=this.data(); if (!d?.canManageTargets || this.saving()) return;
    const value=this.value().trim(),metric=this.metric(),scope=this.scope();
    if (!(metric==='revenue'? /^\d{1,12}(\.\d{1,2})?$/.test(value) : /^\d{1,9}$/.test(value)) || Number(value)<=0) {
      this.savingError.set(metric==='revenue'?'Enter a positive amount with up to two decimals.':'Enter a positive whole number.'); return;
    }
    if ((metric==='product_units'||metric==='revenue')&&!scope){this.savingError.set('Choose a product or currency.');return;}
    if (!this.editId() && d.targets.some(t=>t.metric===metric&&t.scope===scope)){this.savingError.set('This target already exists. Edit it from the list.');return;}
    this.saving.set(true); this.savingError.set('');
    this.http.put(this.base+'/dashboard/targets',{month:this.month(),period:this.period(),metric,scope,value})
      .pipe(takeUntilDestroyed(this.destroy)).subscribe({
        next:()=>{this.saving.set(false);this.editing.set(false);this.notice.set('Company target saved for '+this.periodLabel(d)+'.');this.load();},
        error:()=>{this.saving.set(false);this.savingError.set('Could not save this target. Check the amount and try again.');},
      });
  }
  remove(id:number):void {
    if(!this.data()?.canManageTargets||this.saving())return;
    this.saving.set(true);this.savingError.set('');
    this.http.delete(this.base+'/dashboard/targets/'+id).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next:()=>{this.saving.set(false);this.pendingDelete.set(null);this.notice.set('Company target removed.');this.load();},
      error:()=>{this.saving.set(false);this.savingError.set('Could not remove the target. Please try again.');},
    });
  }
  targetName(t:CompanyTarget):string {
    if(t.metric==='balls')return 'Balls sold';
    if(t.metric==='new_customers')return 'New customer accounts';
    if(t.metric==='revenue')return 'B2B settlement sales · '+t.scope;
    return 'Product units · '+(this.data()?.products.find(p=>String(p.id)===t.scope)?.name??t.label??'Product #'+t.scope);
  }
  monetaryValue(cents:string):number { return Number(cents)/100; }
  periodLabel(d:PerformanceOverview):string {
    const year=d.start.slice(0,4);
    if(d.period==='year')return year;
    if(d.period==='quarter')return 'Q'+(Math.floor((Number(d.start.slice(5,7))-1)/3)+1)+' '+year;
    return new Intl.DateTimeFormat('en-GB',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(d.start+'T00:00:00Z'));
  }
}
