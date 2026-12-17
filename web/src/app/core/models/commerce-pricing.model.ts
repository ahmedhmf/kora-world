export type PriceTaxTreatment = 'inclusive' | 'exclusive' | 'unconfirmed';
export type B2bPriceTier = '50_plus' | '100_plus' | 'bulk';

export interface CommercePrice {
  priceListId: number;
  code: string;
  name: string;
  marketCode: string;
  currency: string;
  minorUnitExponent: number;
  taxTreatment: PriceTaxTreatment;
  amountMinor: number | null;
  updatedAt: string | null;
}
export interface RetailPrice extends CommercePrice {
  priceReady: boolean;
}
export interface B2bPrice extends CommercePrice {
  tier: B2bPriceTier;
  minimumQuantity: number | null;
  manualOnly: boolean;
}

export function canManageCommercePricing(role: unknown): boolean {
  return role === 'admin' || role === 'employee';
}

// Convert decimal text exactly (not floating-point multiplication/rounding).
export function parsePriceMinor(text: string, exponent: number): number | null {
  if (!Number.isInteger(exponent) || exponent < 0 || exponent > 3) return null;
  const match = /^(\d+)(?:\.(\d+))?$/.exec(text.trim());
  if (!match || (match[2]?.length ?? 0) > exponent) return null;
  const digits = (match[1] + (match[2] ?? '').padEnd(exponent, '0')).replace(/^0+/, '');
  const amount = Number(digits);
  return Number.isSafeInteger(amount) && amount > 0 && amount <= 2147483647 ? amount : null;
}

export function formatPriceMinor(amount: number | null, exponent: number): string {
  if (amount === null) return '';
  const digits = String(amount).padStart(exponent + 1, '0');
  return exponent ? digits.slice(0, -exponent) + '.' + digits.slice(-exponent) : digits;
}
