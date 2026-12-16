import { BadRequestException } from '@nestjs/common';

export type DashboardPeriod = 'month' | 'quarter' | 'year';
export type TargetMetric = 'balls' | 'revenue' | 'product_units' | 'new_customers';

export function periodBounds(month: unknown, period: unknown) {
  if (typeof month !== 'string' || !/^20\d{2}-(0[1-9]|1[0-2])$/.test(month) ||
      (period !== 'month' && period !== 'quarter' && period !== 'year')) {
    throw new BadRequestException('Select a valid YYYY-MM month and month, quarter or year period');
  }
  const [year, selected] = month.split('-').map(Number);
  const index = period === 'year' ? 0 : period === 'quarter' ? Math.floor((selected - 1) / 3) * 3 : selected - 1;
  const length = period === 'year' ? 12 : period === 'quarter' ? 3 : 1;
  return { period, start: new Date(Date.UTC(year, index, 1)).toISOString().slice(0, 10),
    end: new Date(Date.UTC(year, index + length, 1)).toISOString().slice(0, 10) };
}

export function parseTarget(body: unknown) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new BadRequestException('Target data required');
  const input = body as Record<string, unknown>;
  const bounds = periodBounds(input.month, input.period);
  const { metric, scope, value } = input;
  if (metric !== 'balls' && metric !== 'revenue' && metric !== 'product_units' && metric !== 'new_customers')
    throw new BadRequestException('Invalid target metric');
  if (typeof scope !== 'string' || (metric === 'revenue' ? !/^[A-Z]{3}$/.test(scope) :
    metric === 'product_units' ? !/^[1-9]\d{0,9}$/.test(scope) || Number(scope) > 2147483647 : scope !== ''))
    throw new BadRequestException('Invalid target scope');
  if (typeof value !== 'string' || value.length > 18) throw new BadRequestException('Enter a positive target');
  let amount: bigint;
  if (metric === 'revenue') {
    if (!/^\d{1,12}(\.\d{1,2})?$/.test(value)) throw new BadRequestException('Revenue requires up to two decimal places');
    const [whole, fraction=''] = value.split('.');
    amount = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
    if (amount <= 0n || amount > 100000000000000n) throw new BadRequestException('Revenue target out of range');
  } else {
    if (!/^\d{1,9}$/.test(value)) throw new BadRequestException('Enter a positive whole number');
    amount = BigInt(value);
    if (amount <= 0n || amount > 100000000n) throw new BadRequestException('Target quantity out of range');
  }
  return { ...bounds, metric, scope, amount: amount.toString() };
}
