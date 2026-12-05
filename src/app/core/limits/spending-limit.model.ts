import { isSupportedCurrency } from '../currency/exchange-rates';
import { Expense } from '../expenses/expense.model';

export interface SpendingLimits {
  showOnDashboard: boolean;
  dailyLimitCents: number | null;
  monthlyLimitCents: number | null;
  excludeIncome: boolean;
  emailAlertsEnabled: boolean;
  alertThresholds: number[];
  baseCurrency: string;
  /** Carries what is left of the monthly limit, or what went over it, into the next month. */
  rolloverEnabled: boolean;
  /** First month (`yyyy-mm`) whose result is carried forward; `null` while rollover is off. */
  rolloverStartMonth: string | null;
  /** Amount already carried into `rolloverStartMonth`, in the base currency. */
  rolloverCarryCents: number;
}

export interface SpendingLimitStatus {
  /** The limit that applies now: the saved limit plus anything carried over. */
  limitCents: number;
  spentCents: number;
  remainingCents: number;
  exceededByCents: number;
  usedPercent: number;
  exceededPercent: number;
  isExceeded: boolean;
  /** The limit as the user saved it. */
  baseLimitCents: number;
  /** Carried over from earlier months: positive adds to the limit, negative takes from it. */
  carryCents: number;
}

export interface SpendingLimitSummary {
  daily: SpendingLimitStatus | null;
  monthly: SpendingLimitStatus | null;
}

/** The settings that decide how much of a month's limit was used. */
export type RolloverBasis = Pick<
  SpendingLimits,
  'rolloverEnabled' | 'monthlyLimitCents' | 'baseCurrency' | 'excludeIncome'
>;

export type RolloverState = Pick<
  SpendingLimits,
  'rolloverEnabled' | 'rolloverStartMonth' | 'rolloverCarryCents'
>;

export const EMPTY_SPENDING_LIMITS: SpendingLimits = {
  showOnDashboard: false,
  dailyLimitCents: null,
  monthlyLimitCents: null,
  excludeIncome: true,
  emailAlertsEnabled: false,
  alertThresholds: [],
  baseCurrency: 'EUR',
  rolloverEnabled: false,
  rolloverStartMonth: null,
  rolloverCarryCents: 0,
};

const MAX_LIMIT_CENTS = 100_000_000_000;
const MONTH_KEY_PATTERN = /^(\d{4})-(0[1-9]|1[0-2])$/u;

/** Reads saved limits, falling back to a safe default for every missing or invalid field. */
export function normalizeSpendingLimits(
  data: Record<string, unknown>,
): SpendingLimits {
  const dailyLimitCents = limitCents(data['dailyLimitCents']);
  const monthlyLimitCents = limitCents(data['monthlyLimitCents']);
  const rolloverStartMonth = data['rolloverStartMonth'];
  const rolloverCarryCents = data['rolloverCarryCents'];

  return {
    showOnDashboard:
      typeof data['showOnDashboard'] === 'boolean'
        ? data['showOnDashboard']
        : dailyLimitCents !== null || monthlyLimitCents !== null,
    dailyLimitCents,
    monthlyLimitCents,
    excludeIncome:
      typeof data['excludeIncome'] === 'boolean' ? data['excludeIncome'] : true,
    emailAlertsEnabled: data['emailAlertsEnabled'] === true,
    alertThresholds: Array.isArray(data['alertThresholds'])
      ? data['alertThresholds'].filter(
          (threshold): threshold is number =>
            typeof threshold === 'number' && Number.isFinite(threshold),
        )
      : [],
    baseCurrency: isSupportedCurrency(data['baseCurrency'])
      ? data['baseCurrency']
      : 'EUR',
    rolloverEnabled: data['rolloverEnabled'] === true,
    rolloverStartMonth:
      typeof rolloverStartMonth === 'string' &&
      MONTH_KEY_PATTERN.test(rolloverStartMonth)
        ? rolloverStartMonth
        : null,
    rolloverCarryCents:
      typeof rolloverCarryCents === 'number' &&
      Number.isInteger(rolloverCarryCents) &&
      Math.abs(rolloverCarryCents) <= MAX_LIMIT_CENTS
        ? rolloverCarryCents
        : 0,
  };
}

export function convertCurrency(
  amountCents: number,
  fromCurrency: string,
  toCurrency: string,
  rates: Record<string, number>,
): number {
  const from = fromCurrency || 'EUR';
  const to = toCurrency || 'EUR';
  if (from === to) {
    return amountCents;
  }
  const rateFrom = rates[from] || 1;
  const rateTo = rates[to] || 1;
  // Convert fromCurrency to EUR, then EUR to toCurrency
  const amountInEur = amountCents / rateFrom;
  return Math.round(amountInEur * rateTo);
}

export function buildSpendingLimitSummary(
  expenses: Expense[],
  limits: SpendingLimits,
  rates: Record<string, number> = { EUR: 1.0 },
  now = new Date(),
): SpendingLimitSummary {
  let dailySpentCents = 0;
  let monthlySpentCents = 0;

  expenses.forEach((transaction) => {
    const occurredAt = transaction.occurredAt.toDate();
    const isCurrentMonth =
      occurredAt.getFullYear() === now.getFullYear() &&
      occurredAt.getMonth() === now.getMonth();

    if (!isCurrentMonth) {
      return;
    }

    const signedAmount = signedSpendingCents(transaction, limits, rates);

    monthlySpentCents += signedAmount;

    if (occurredAt.getDate() === now.getDate()) {
      dailySpentCents += signedAmount;
    }
  });

  return {
    daily: buildLimitStatus(Math.max(dailySpentCents, 0), limits.dailyLimitCents),
    monthly: buildLimitStatus(
      Math.max(monthlySpentCents, 0),
      limits.monthlyLimitCents,
      buildRolloverCarryCents(expenses, limits, rates, now),
    ),
  };
}

/**
 * What earlier months carry into the current one: the saved starting amount plus, for every
 * finished month since rollover started, the monthly limit minus what was spent. A positive
 * result is unused budget; a negative one is overspending that the current month has to
 * absorb.
 */
export function buildRolloverCarryCents(
  expenses: readonly Expense[],
  limits: SpendingLimits,
  rates: Record<string, number> = { EUR: 1.0 },
  now = new Date(),
): number {
  const monthlyLimitCents = limits.monthlyLimitCents;
  const startMonth = monthNumber(limits.rolloverStartMonth);

  if (
    !limits.rolloverEnabled ||
    startMonth === null ||
    monthlyLimitCents === null ||
    monthlyLimitCents <= 0
  ) {
    return 0;
  }

  const currentMonth = now.getFullYear() * 12 + now.getMonth();
  const spentByMonth = new Map<number, number>();

  for (const transaction of expenses) {
    const occurredAt = transaction.occurredAt.toDate();
    const month = occurredAt.getFullYear() * 12 + occurredAt.getMonth();

    if (month >= startMonth && month < currentMonth) {
      spentByMonth.set(
        month,
        (spentByMonth.get(month) ?? 0) +
          signedSpendingCents(transaction, limits, rates),
      );
    }
  }

  let carryCents = limits.rolloverCarryCents;

  for (let month = startMonth; month < currentMonth; month += 1) {
    carryCents += monthlyLimitCents - Math.max(spentByMonth.get(month) ?? 0, 0);
  }

  return carryCents;
}

/**
 * Decides where rollover starts after the limits are saved.
 *
 * Turning rollover on starts it at the current month with nothing carried. While it stays on,
 * changing the monthly limit, the base currency or how income counts would rewrite every past
 * month, so the amount carried so far is frozen under the previous settings and counting
 * restarts from the current month.
 */
export function nextRolloverState(
  previous: SpendingLimits,
  next: RolloverBasis,
  expenses: readonly Expense[],
  rates: Record<string, number> = { EUR: 1.0 },
  now = new Date(),
): RolloverState {
  if (
    !next.rolloverEnabled ||
    next.monthlyLimitCents === null ||
    next.monthlyLimitCents <= 0
  ) {
    return {
      rolloverEnabled: false,
      rolloverStartMonth: null,
      rolloverCarryCents: 0,
    };
  }

  const currentMonth = monthKey(now);

  if (!previous.rolloverEnabled || monthNumber(previous.rolloverStartMonth) === null) {
    return {
      rolloverEnabled: true,
      rolloverStartMonth: currentMonth,
      rolloverCarryCents: 0,
    };
  }

  if (
    previous.monthlyLimitCents === next.monthlyLimitCents &&
    previous.baseCurrency === next.baseCurrency &&
    previous.excludeIncome === next.excludeIncome
  ) {
    return {
      rolloverEnabled: true,
      rolloverStartMonth: previous.rolloverStartMonth,
      rolloverCarryCents: previous.rolloverCarryCents,
    };
  }

  return {
    rolloverEnabled: true,
    rolloverStartMonth: currentMonth,
    rolloverCarryCents: clampCents(
      convertCurrency(
        buildRolloverCarryCents(expenses, previous, rates, now),
        previous.baseCurrency,
        next.baseCurrency,
        rates,
      ),
    ),
  };
}

/** The `yyyy-mm` key of a date's local month. */
export function monthKey(date: Date): string {
  return `${String(date.getFullYear()).padStart(4, '0')}-${String(
    date.getMonth() + 1,
  ).padStart(2, '0')}`;
}

function buildLimitStatus(
  spentCents: number,
  baseLimitCents: number | null,
  carryCents = 0,
): SpendingLimitStatus | null {
  if (baseLimitCents === null || baseLimitCents <= 0) {
    return null;
  }

  // Earlier overspending can use up the whole limit, which leaves nothing, or less, to spend.
  const limitCents = baseLimitCents + carryCents;
  const differenceCents = spentCents - limitCents;
  const exceededByCents = Math.max(differenceCents, 0);

  return {
    limitCents,
    spentCents,
    remainingCents: Math.max(-differenceCents, 0),
    exceededByCents,
    usedPercent:
      limitCents > 0 ? Math.round((spentCents / limitCents) * 100) : 100,
    exceededPercent: roundToSingleDecimal(
      (exceededByCents / (limitCents > 0 ? limitCents : baseLimitCents)) * 100,
    ),
    isExceeded: exceededByCents > 0,
    baseLimitCents,
    carryCents,
  };
}

/** What a transaction adds to the spending a limit measures, in the base currency. */
function signedSpendingCents(
  transaction: Expense,
  limits: Pick<SpendingLimits, 'baseCurrency' | 'excludeIncome'>,
  rates: Record<string, number>,
): number {
  const amountInBase = convertCurrency(
    transaction.amountCents,
    transaction.currency || 'EUR',
    limits.baseCurrency || 'EUR',
    rates,
  );

  if (transaction.transactionType === 'expense') {
    return amountInBase;
  }

  return limits.excludeIncome ? 0 : -amountInBase;
}

function limitCents(value: unknown): number | null {
  return typeof value === 'number' &&
    Number.isInteger(value) &&
    value > 0 &&
    value <= MAX_LIMIT_CENTS
    ? value
    : null;
}

/** Months since year zero for a `yyyy-mm` key, or `null` when the key is not valid. */
function monthNumber(key: string | null): number | null {
  const match = key ? MONTH_KEY_PATTERN.exec(key) : null;

  return match ? Number(match[1]) * 12 + Number(match[2]) - 1 : null;
}

function clampCents(value: number): number {
  // Rounding a tiny negative amount gives `-0`, which Firestore would store as a double.
  return Math.min(Math.max(value, -MAX_LIMIT_CENTS), MAX_LIMIT_CENTS) || 0;
}

function roundToSingleDecimal(value: number): number {
  return Math.round(value * 10) / 10;
}
