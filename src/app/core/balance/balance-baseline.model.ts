import { Expense } from '../expenses/expense.model';
import { convertCurrency } from '../limits/spending-limit.model';

export type BalanceBaselineSource = 'manual' | 'statement';
export type BalanceInstitution =
  | 'alpha'
  | 'ethniki'
  | 'eurobank'
  | 'piraeus'
  | 'unknown';

export interface BalanceBaseline {
  amountCents: number | null;
  currency: string;
  effectiveDate: string;
  source: BalanceBaselineSource;
  institution: BalanceInstitution | null;
}

export const EMPTY_BALANCE_BASELINE: BalanceBaseline = {
  amountCents: null,
  currency: 'EUR',
  effectiveDate: '',
  source: 'manual',
  institution: null,
};

/** Reads a saved baseline, falling back to a safe default for every missing or invalid field. */
export function normalizeBalanceBaseline(
  data: Record<string, unknown>,
): BalanceBaseline {
  return {
    amountCents:
      typeof data['amountCents'] === 'number' ? data['amountCents'] : null,
    currency: typeof data['currency'] === 'string' ? data['currency'] : 'EUR',
    effectiveDate:
      typeof data['effectiveDate'] === 'string' ? data['effectiveDate'] : '',
    source: isBalanceBaselineSource(data['source']) ? data['source'] : 'manual',
    institution: isBalanceInstitution(data['institution'])
      ? data['institution']
      : null,
  };
}

/** Whether a baseline holds an amount and a date, so it can be saved and used. */
export function isCompleteBalanceBaseline(baseline: BalanceBaseline): boolean {
  return (
    baseline.amountCents !== null &&
    Number.isInteger(baseline.amountCents) &&
    Math.abs(baseline.amountCents) <= 100_000_000_000 &&
    isDateKey(baseline.effectiveDate)
  );
}

export function buildEstimatedBalanceCents(
  expenses: Expense[],
  baseline: BalanceBaseline,
  rates: Record<string, number> = { EUR: 1 },
): number | null {
  if (baseline.amountCents === null || !isDateKey(baseline.effectiveDate)) {
    return null;
  }

  return expenses.reduce((balanceCents, expense) => {
    const occurredOn = timestampDateKey(expense.occurredAt.toDate());

    if (!occurredOn || occurredOn <= baseline.effectiveDate) {
      return balanceCents;
    }

    const amountCents = convertCurrency(
      expense.amountCents,
      expense.currency,
      baseline.currency,
      rates,
    );

    return expense.transactionType === 'income'
      ? balanceCents + amountCents
      : balanceCents - amountCents;
  }, baseline.amountCents);
}

export function amountToSignedCents(value: number | string): number {
  const amount = typeof value === 'number' ? value : Number(value);

  if (!Number.isFinite(amount) || Math.abs(amount) > 1_000_000_000) {
    throw new Error('Balance amount is outside the supported range.');
  }

  return Math.round((amount + Math.sign(amount) * Number.EPSILON) * 100);
}

function timestampDateKey(date: Date): string | null {
  return [
    String(date.getFullYear()).padStart(4, '0'),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');
}

function isDateKey(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/u.test(value);
}

function isBalanceBaselineSource(value: unknown): value is BalanceBaselineSource {
  return value === 'manual' || value === 'statement';
}

function isBalanceInstitution(value: unknown): value is BalanceInstitution {
  return (
    value === 'alpha' ||
    value === 'ethniki' ||
    value === 'eurobank' ||
    value === 'piraeus' ||
    value === 'unknown'
  );
}
