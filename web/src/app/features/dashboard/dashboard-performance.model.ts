export type Period = 'month' | 'quarter' | 'year';
export type Metric = 'balls' | 'revenue' | 'product_units' | 'new_customers';
export interface Money { currency: string; cents: string; }
export interface RankedProduct {
  id: number; name: string; articleNumber: string; category: string | null;
  exists: boolean; active: boolean; units: number; revenue: Money[];
}
export interface RankedCustomer { id: number; name: string; exists: boolean; units: number; revenue: Money[]; outstanding: Money[]; }
export interface CompanyTarget { id: number; metric: Metric; scope: string; label: string | null; value: string; actual: string; updatedAt: string; }
export interface PerformanceOverview {
  period: Period; start: string; end: string; canManageTargets: boolean;
  currencies: string[]; units: number; balls: number; newCustomers: number; revenue: Money[];
  products: RankedProduct[]; customers: RankedCustomer[]; targets: CompanyTarget[];
}
export function currencyCents(rows: Money[], currency: string): string {
  return rows.find(row => row.currency === currency)?.cents ?? '0';
}
export function compareCents(left: string, right: string): number {
  const l = BigInt(left), r = BigInt(right);
  return l === r ? 0 : l < r ? -1 : 1;
}
export function progressPercent(actual: string, target: string): number {
  if (BigInt(target) <= 0n) return 0;
  return Number((BigInt(actual) * 100n + BigInt(target) / 2n) / BigInt(target));
}
export function targetEditValue(target: CompanyTarget): string {
  if (target.metric !== 'revenue') return target.value;
  const cents = BigInt(target.value);
  return String(cents / 100n) + '.' + String(cents % 100n).padStart(2,'0');
}
