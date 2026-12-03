import { convertCurrency } from '../limits/spending-limit.model';
import { Expense } from './expense.model';

export interface ExpenseDayGroup {
  /** Local calendar day in `yyyy-mm-dd` form. */
  dateKey: string;
  /** Local noon of the day, safe to format in any locale. */
  date: Date;
  expenses: Expense[];
  /** Income minus expenses for the whole day, in the base currency. */
  netCents: number;
}

/**
 * Groups already-sorted transactions by local calendar day.
 *
 * `totalsFrom` is the complete list the visible page was taken from, so a day that is split
 * across two pages still reports the net amount of the whole day.
 */
export function groupExpensesByDay(
  expenses: readonly Expense[],
  totalsFrom: readonly Expense[] = expenses,
  baseCurrency = 'EUR',
  rates: Record<string, number> = { EUR: 1 },
): ExpenseDayGroup[] {
  const totals = new Map<string, number>();

  for (const expense of totalsFrom) {
    const key = localDateKey(expense.occurredAt.toDate());
    const amountCents = convertCurrency(
      expense.amountCents,
      expense.currency,
      baseCurrency,
      rates,
    );

    totals.set(
      key,
      (totals.get(key) ?? 0) +
        (expense.transactionType === 'income' ? amountCents : -amountCents),
    );
  }

  const groups = new Map<string, ExpenseDayGroup>();

  for (const expense of expenses) {
    const occurredAt = expense.occurredAt.toDate();
    const key = localDateKey(occurredAt);
    let group = groups.get(key);

    if (!group) {
      group = {
        dateKey: key,
        date: new Date(
          occurredAt.getFullYear(),
          occurredAt.getMonth(),
          occurredAt.getDate(),
          12,
        ),
        expenses: [],
        netCents: totals.get(key) ?? 0,
      };
      groups.set(key, group);
    }

    group.expenses.push(expense);
  }

  return [...groups.values()];
}

/** Whole calendar days from `from` to `to`; negative when `to` is earlier. */
export function calendarDayDifference(from: Date, to: Date): number {
  const start = Date.UTC(from.getFullYear(), from.getMonth(), from.getDate());
  const end = Date.UTC(to.getFullYear(), to.getMonth(), to.getDate());

  return Math.round((end - start) / 86_400_000);
}

export function localDateKey(date: Date): string {
  const year = String(date.getFullYear()).padStart(4, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');

  return `${year}-${month}-${day}`;
}
