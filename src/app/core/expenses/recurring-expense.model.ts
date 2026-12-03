import { Timestamp } from 'firebase/firestore';

import {
  ExpenseDraft,
  ExpenseCategory,
  PaymentMethod,
  TransactionType,
} from './expense.model';

export const RECURRING_FREQUENCIES = ['weekly', 'monthly'] as const;

export type RecurringFrequency = (typeof RECURRING_FREQUENCIES)[number];

const MAX_OCCURRENCES_PER_SYNC = 400;

export interface RecurringExpenseSchedule {
  id: string;
  description: string;
  amountCents: number;
  category: ExpenseCategory;
  transactionType: TransactionType;
  paymentMethod: PaymentMethod | null;
  frequency: RecurringFrequency;
  currency: string;
  startDate: Timestamp;
  nextOccurrenceAt: Timestamp;
  active: boolean;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface RecurringExpenseDraft {
  description: string;
  amountCents: number;
  category: ExpenseCategory;
  transactionType: TransactionType;
  paymentMethod: PaymentMethod;
  frequency: RecurringFrequency;
  currency: string;
  startDate: Timestamp;
}

export function normalizeRecurringExpenseSchedule(
  id: string,
  data: Record<string, unknown>,
): RecurringExpenseSchedule {
  const paymentMethod = data['paymentMethod'];

  return {
    ...(data as unknown as Omit<
      RecurringExpenseSchedule,
      'id' | 'transactionType' | 'paymentMethod' | 'currency'
    >),
    id,
    transactionType: data['transactionType'] === 'income' ? 'income' : 'expense',
    paymentMethod:
      paymentMethod === 'cash' ||
      paymentMethod === 'card' ||
      paymentMethod === 'bankTransfer'
        ? paymentMethod
        : null,
    currency: typeof data['currency'] === 'string' ? data['currency'] : 'EUR',
  };
}

export function buildDueRecurringExpenses(
  schedule: RecurringExpenseSchedule,
  throughDate: Date,
) {
  const expenses: Array<{
    date: string;
    draft: Omit<ExpenseDraft, 'paymentMethod'> & { paymentMethod: PaymentMethod | null };
  }> = [];
  let occurrence = schedule.nextOccurrenceAt.toDate();
  const anchorDay = schedule.startDate.toDate().getDate();

  while (occurrence <= throughDate && expenses.length < MAX_OCCURRENCES_PER_SYNC) {
    expenses.push({
      date: dateKey(occurrence),
      draft: {
        description: schedule.description,
        amountCents: schedule.amountCents,
        category: schedule.category,
        transactionType: schedule.transactionType,
        paymentMethod: schedule.paymentMethod,
        currency: schedule.currency,
        occurredAt: Timestamp.fromDate(occurrence),
      },
    });
    occurrence = nextRecurringDate(occurrence, schedule.frequency, anchorDay);
  }

  return { expenses, nextOccurrenceAt: Timestamp.fromDate(occurrence) };
}

export function nextRecurringDate(
  current: Date,
  frequency: RecurringFrequency,
  anchorDay = current.getDate(),
): Date {
  if (frequency === 'weekly') {
    const next = atLocalNoon(current);
    next.setDate(next.getDate() + 7);
    return next;
  }

  const nextMonth = new Date(
    current.getFullYear(),
    current.getMonth() + 1,
    1,
    12,
  );
  const lastDay = new Date(
    nextMonth.getFullYear(),
    nextMonth.getMonth() + 1,
    0,
    12,
  ).getDate();

  nextMonth.setDate(Math.min(anchorDay, lastDay));
  return nextMonth;
}

export function nextOccurrenceOnOrAfter(
  startDate: Date,
  targetDate: Date,
  frequency: RecurringFrequency,
): Date {
  let occurrence = atLocalNoon(startDate);
  const target = atLocalNoon(targetDate);
  const anchorDay = occurrence.getDate();

  while (occurrence < target) {
    occurrence = nextRecurringDate(occurrence, frequency, anchorDay);
  }

  return occurrence;
}

/** Active schedules ordered by their next occurrence, soonest first. */
export function upcomingRecurringSchedules(
  schedules: readonly RecurringExpenseSchedule[],
  limit = 3,
): RecurringExpenseSchedule[] {
  return schedules
    .filter((schedule) => schedule.active)
    .sort(
      (left, right) =>
        left.nextOccurrenceAt.toMillis() - right.nextOccurrenceAt.toMillis(),
    )
    .slice(0, Math.max(0, limit));
}

export function dateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');

  return `${year}-${month}-${day}`;
}

function atLocalNoon(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12);
}
