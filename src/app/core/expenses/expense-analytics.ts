import {
  Expense,
  ExpenseCategory,
  TransactionType,
} from './expense.model';
import { formatMonthName } from '../i18n/date-labels';
import { convertCurrency } from '../limits/spending-limit.model';

export type AnalyticsMode = 'month' | 'year';
export type AnalyticsCategory = ExpenseCategory | 'All';
export type AnalyticsTransactionType = TransactionType | 'merged';

export interface AnalyticsFilters {
  mode: AnalyticsMode;
  year: number;
  month: number;
  category: AnalyticsCategory;
  transactionType: AnalyticsTransactionType;
}

export interface AnalyticsPoint {
  label: string;
  shortLabel: string;
  amountCents: number;
  percentage: number;
}

export interface CategoryBreakdown {
  category: ExpenseCategory;
  amountCents: number;
  count: number;
  percentage: number;
}

export interface ExpenseAnalytics {
  periodLabel: string;
  chartLabel: string;
  totalCents: number;
  previousTotalCents: number;
  changePercent: number | null;
  incomeChangePercent: number | null;
  expenseChangePercent: number | null;
  incomeCents: number;
  expenseCents: number;
  count: number;
  averageCents: number;
  topCategory: ExpenseCategory | null;
  points: AnalyticsPoint[];
  categories: CategoryBreakdown[];
}

export function availableTransactionYears(
  expenses: Expense[],
  transactionType: AnalyticsTransactionType,
  currentYear = new Date().getFullYear(),
  selectedYear = currentYear,
): number[] {
  const years = new Set<number>([currentYear, selectedYear]);

  expenses
    .filter(
      (expense) =>
        transactionType === 'merged' ||
        expense.transactionType === transactionType,
    )
    .forEach((expense) => years.add(expense.occurredAt.toDate().getFullYear()));

  return [...years].sort((left, right) => right - left);
}

export function buildExpenseAnalytics(
  expenses: Expense[],
  filters: AnalyticsFilters,
  baseCurrency = 'EUR',
  rates: Record<string, number> = { EUR: 1.0 },
  locale = 'en-GB',
  today = new Date(),
): ExpenseAnalytics {
  const convertedExpenses = expenses.map((expense) => ({
    ...expense,
    amountCents: convertCurrency(
      expense.amountCents,
      expense.currency || 'EUR',
      baseCurrency,
      rates,
    ),
  }));

  const periodExpenses = filterForPeriod(convertedExpenses, filters);
  const comparisonCutoff = runningYearComparisonCutoff(
    convertedExpenses,
    filters,
    today,
  );
  const previousExpenses = filterForPeriod(
    convertedExpenses,
    previousPeriod(filters),
  ).filter((expense) =>
    comparisonCutoff
      ? isOnOrBeforeMonthAndDay(expense.occurredAt.toDate(), comparisonCutoff)
      : true,
  );
  const incomeCents = sumByType(periodExpenses, 'income');
  const expenseCents = sumByType(periodExpenses, 'expense');
  const previousIncomeCents = sumByType(previousExpenses, 'income');
  const previousExpenseCents = sumByType(previousExpenses, 'expense');
  const isMerged = filters.transactionType === 'merged';
  const totalCents = isMerged
    ? incomeCents - expenseCents
    : sumExpenses(periodExpenses);
  const previousTotalCents = isMerged
    ? previousIncomeCents - previousExpenseCents
    : sumExpenses(previousExpenses);
  const categories = isMerged
    ? []
    : buildCategoryBreakdown(periodExpenses, totalCents);

  return {
    periodLabel:
      filters.mode === 'month'
        ? `${formatMonthName(locale, filters.month)} ${filters.year}`
        : String(filters.year),
    chartLabel:
      locale === 'el-GR'
        ? filters.mode === 'month'
          ? filters.transactionType === 'merged'
            ? 'Ημερήσιο καθαρό υπόλοιπο'
            : filters.transactionType === 'income'
              ? 'Ημερήσια έσοδα'
              : 'Ημερήσια έξοδα'
          : filters.transactionType === 'merged'
            ? 'Μηνιαίο καθαρό υπόλοιπο'
            : filters.transactionType === 'income'
              ? 'Μηνιαία έσοδα'
              : 'Μηνιαία έξοδα'
        : filters.mode === 'month'
          ? filters.transactionType === 'merged'
            ? 'Daily net balance'
            : filters.transactionType === 'income'
              ? 'Daily income'
              : 'Daily spending'
          : filters.transactionType === 'merged'
            ? 'Monthly net balance'
            : filters.transactionType === 'income'
              ? 'Monthly income'
              : 'Monthly spending',
    totalCents,
    previousTotalCents,
    changePercent: calculateChange(
      totalCents,
      previousTotalCents,
      isMerged,
    ),
    incomeChangePercent: calculateChange(incomeCents, previousIncomeCents),
    expenseChangePercent: calculateChange(expenseCents, previousExpenseCents),
    incomeCents,
    expenseCents,
    count: periodExpenses.length,
    averageCents:
      !isMerged && periodExpenses.length
        ? Math.round(totalCents / periodExpenses.length)
        : 0,
    topCategory: categories[0]?.category ?? null,
    points:
      filters.mode === 'month'
        ? buildDailyPoints(
            periodExpenses,
            filters.year,
            filters.month,
            locale,
            filters.transactionType,
          )
        : buildMonthlyPoints(
            periodExpenses,
            filters.year,
            locale,
            filters.transactionType,
          ),
    categories,
  };
}

function filterForPeriod(expenses: Expense[], filters: AnalyticsFilters): Expense[] {
  return expenses.filter((expense) => {
    if (
      filters.transactionType !== 'merged' &&
      expense.transactionType !== filters.transactionType
    ) {
      return false;
    }

    const date = expense.occurredAt.toDate();
    const matchesPeriod =
      date.getFullYear() === filters.year &&
      (filters.mode === 'year' || date.getMonth() === filters.month);
    const matchesCategory =
      filters.category === 'All' || expense.category === filters.category;

    return matchesPeriod && matchesCategory;
  });
}

function previousPeriod(filters: AnalyticsFilters): AnalyticsFilters {
  if (filters.mode === 'year') {
    return { ...filters, year: filters.year - 1 };
  }

  const previousMonth = new Date(filters.year, filters.month - 1, 1);
  return {
    ...filters,
    year: previousMonth.getFullYear(),
    month: previousMonth.getMonth(),
  };
}

function buildDailyPoints(
  expenses: Expense[],
  year: number,
  month: number,
  locale: string,
  transactionType: AnalyticsTransactionType,
): AnalyticsPoint[] {
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const totals = new Array<number>(daysInMonth).fill(0);

  expenses.forEach((expense) => {
    const day = expense.occurredAt.toDate().getDate();
    totals[day - 1] += analyticsAmount(expense, transactionType);
  });

  return normalizePoints(
    totals.map((amountCents, index) => ({
      label: locale.startsWith('el')
        ? `${index + 1} ${formatMonthName(locale, month, 'long', 'date')}`
        : `${formatMonthName(locale, month)} ${index + 1}`,
      shortLabel: String(index + 1),
      amountCents,
    })),
  );
}

function buildMonthlyPoints(
  expenses: Expense[],
  year: number,
  locale: string,
  transactionType: AnalyticsTransactionType,
): AnalyticsPoint[] {
  const totals = new Array<number>(12).fill(0);

  expenses.forEach((expense) => {
    totals[expense.occurredAt.toDate().getMonth()] += analyticsAmount(
      expense,
      transactionType,
    );
  });

  return normalizePoints(
    totals.map((amountCents, month) => ({
      label: `${formatMonthName(locale, month)} ${year}`,
      shortLabel: formatMonthName(locale, month, 'short'),
      amountCents,
    })),
  );
}

function normalizePoints(
  points: Array<Omit<AnalyticsPoint, 'percentage'>>,
): AnalyticsPoint[] {
  const maximum = Math.max(
    ...points.map((point) => Math.abs(point.amountCents)),
    0,
  );

  return points.map((point) => ({
    ...point,
    percentage:
      maximum && point.amountCents
        ? Math.max((Math.abs(point.amountCents) / maximum) * 100, 3)
        : 0,
  }));
}

function buildCategoryBreakdown(
  expenses: Expense[],
  totalCents: number,
): CategoryBreakdown[] {
  const categories = new Map<ExpenseCategory, { amountCents: number; count: number }>();

  expenses.forEach((expense) => {
    const current = categories.get(expense.category) ?? { amountCents: 0, count: 0 };
    categories.set(expense.category, {
      amountCents: current.amountCents + expense.amountCents,
      count: current.count + 1,
    });
  });

  return [...categories.entries()]
    .map(([category, values]) => ({
      category,
      ...values,
      percentage: totalCents ? (values.amountCents / totalCents) * 100 : 0,
    }))
    .sort((left, right) => right.amountCents - left.amountCents);
}

function sumExpenses(expenses: Expense[]): number {
  return expenses.reduce((total, expense) => total + expense.amountCents, 0);
}

function sumByType(expenses: Expense[], type: TransactionType): number {
  return expenses.reduce(
    (total, expense) =>
      expense.transactionType === type
        ? total + expense.amountCents
        : total,
    0,
  );
}

function analyticsAmount(
  expense: Expense,
  transactionType: AnalyticsTransactionType,
): number {
  if (transactionType !== 'merged') {
    return expense.amountCents;
  }

  return expense.transactionType === 'income'
    ? expense.amountCents
    : -expense.amountCents;
}

function calculateChange(
  current: number,
  previous: number,
  useAbsoluteBaseline = false,
): number | null {
  if (!previous) {
    return current ? null : 0;
  }

  const baseline = useAbsoluteBaseline ? Math.abs(previous) : previous;
  return Math.round(((current - previous) / baseline) * 100);
}

function runningYearComparisonCutoff(
  expenses: Expense[],
  filters: AnalyticsFilters,
  today: Date,
): Date | null {
  if (
    filters.mode !== 'year' ||
    filters.year !== today.getFullYear()
  ) {
    return null;
  }

  const latestRecordedDate = expenses
    .map((expense) => expense.occurredAt.toDate())
    .filter(
      (date) =>
        date.getFullYear() === filters.year &&
        isOnOrBeforeMonthAndDay(date, today),
    )
    .reduce<Date | null>(
      (latest, date) =>
        !latest || date.getTime() > latest.getTime() ? date : latest,
      null,
    );

  return latestRecordedDate ?? today;
}

function isOnOrBeforeMonthAndDay(date: Date, cutoff: Date): boolean {
  return (
    date.getMonth() < cutoff.getMonth() ||
    (date.getMonth() === cutoff.getMonth() &&
      date.getDate() <= cutoff.getDate())
  );
}

/** Reads saved analytics filters, keeping `defaults` for every missing or invalid field. */
export function normalizeAnalyticsFilters(
  data: Record<string, unknown>,
  defaults: AnalyticsFilters,
): AnalyticsFilters {
  return {
    mode: isAnalyticsMode(data['mode']) ? data['mode'] : defaults.mode,
    year: isAnalyticsYear(data['year']) ? data['year'] : defaults.year,
    month: isAnalyticsMonth(data['month']) ? data['month'] : defaults.month,
    category: isAnalyticsCategory(data['category'])
      ? data['category']
      : defaults.category,
    transactionType: isAnalyticsTransactionType(data['transactionType'])
      ? data['transactionType']
      : defaults.transactionType,
  };
}

/** Reads analytics filters that must be complete, or returns `null`. */
export function parseAnalyticsFilters(value: unknown): AnalyticsFilters | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }

  const data = value as Record<string, unknown>;

  return isAnalyticsMode(data['mode']) &&
    isAnalyticsYear(data['year']) &&
    isAnalyticsMonth(data['month']) &&
    isAnalyticsCategory(data['category']) &&
    isAnalyticsTransactionType(data['transactionType'])
    ? {
        mode: data['mode'],
        year: data['year'],
        month: data['month'],
        category: data['category'],
        transactionType: data['transactionType'],
      }
    : null;
}

function isAnalyticsMode(value: unknown): value is AnalyticsMode {
  return value === 'month' || value === 'year';
}

function isAnalyticsTransactionType(
  value: unknown,
): value is AnalyticsTransactionType {
  return value === 'expense' || value === 'income' || value === 'merged';
}

function isAnalyticsYear(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 1900 &&
    value <= 2200
  );
}

function isAnalyticsMonth(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= 11
  );
}

function isAnalyticsCategory(value: unknown): value is AnalyticsCategory {
  return typeof value === 'string' && value.length > 0 && value.length <= 50;
}
