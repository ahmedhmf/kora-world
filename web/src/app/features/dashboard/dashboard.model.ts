export interface DashboardAccess {
  finance: boolean; warehouse: boolean; salesApproval: boolean; delivery: boolean;
  payment: boolean; purchase: boolean; sample: boolean; customer: boolean;
}
export interface SalesMonth { month: string; units: number; balls: number; }
export interface CurrencyAmount { currency: string; amount: string; }
export interface DashboardOverview {
  month: string;
  access: DashboardAccess;
  refreshedAt: string;
  monthlyTarget: number | null;
  unavailable: string[];
  sales: { trend: SalesMonth[]; revenue: CurrencyAmount[] } | null;
  finance: {
    currencies: { currency: string; outstanding: string; unallocated: string; received: string }[];
    customers: { id: number; name: string; currency: string; outstanding: string }[];
  } | null;
  inventory: { units: number; skus: number; lowCount: number; low: { id: number; name: string; articleNumber: string; quantity: number }[] } | null;
  production: {
    activeOrders: number; overdueOrders: number; activeSamples: number; reviewSamples: number;
    orders: { id: number; name: string; status: string; due: string | null; overdue: boolean }[];
    samples: { id: number; name: string; status: string }[];
  } | null;
  approvals: { total: number; rows: { id: number; accountId: number; name: string; date: string }[] } | null;
  deliveries: { total: number; rows: { id: number; accountId: number; name: string; customer: string; action: 'dispatch' | 'signature' }[] } | null;
  customers: { id: number; name: string }[] | null;
}
export function monthSeries(month: string, rows: SalesMonth[]): SalesMonth[] {
  const [year, selected] = month.split('-').map(Number);
  return Array.from({ length: 6 }, (_, index) => {
    const key = new Date(Date.UTC(year, selected - 6 + index, 1)).toISOString().slice(0, 7);
    return rows.find(row => row.month === key) ?? { month: key, units: 0, balls: 0 };
  });
}
