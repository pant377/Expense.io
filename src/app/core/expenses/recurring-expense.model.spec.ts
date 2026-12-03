import { Timestamp } from 'firebase/firestore';

import {
  buildDueRecurringExpenses,
  dateKey,
  nextOccurrenceOnOrAfter,
  nextRecurringDate,
  normalizeRecurringExpenseSchedule,
  upcomingRecurringSchedules,
} from './recurring-expense.model';

describe('recurring expense dates', () => {
  it('advances weekly schedules by seven calendar days', () => {
    const next = nextRecurringDate(new Date(2026, 5, 13, 12), 'weekly');

    expect(dateKey(next)).toBe('2026-06-20');
  });

  it('clamps month-end schedules while preserving the anchor day', () => {
    const january = new Date(2026, 0, 31, 12);
    const february = nextRecurringDate(january, 'monthly', 31);
    const march = nextRecurringDate(february, 'monthly', 31);

    expect(dateKey(february)).toBe('2026-02-28');
    expect(dateKey(march)).toBe('2026-03-31');
  });

  it('finds the next occurrence on or after a target date', () => {
    const next = nextOccurrenceOnOrAfter(
      new Date(2026, 0, 31, 12),
      new Date(2026, 2, 1, 12),
      'monthly',
    );

    expect(dateKey(next)).toBe('2026-03-31');
  });

  it('normalizes legacy schedules without inventing transaction data', () => {
    const timestamp = Timestamp.fromDate(new Date(2026, 5, 13, 12));
    const schedule = normalizeRecurringExpenseSchedule('legacy', {
      description: 'Legacy schedule',
      amountCents: 1000,
      category: 'Food',
      frequency: 'monthly',
      startDate: timestamp,
      nextOccurrenceAt: timestamp,
      active: true,
      createdAt: timestamp,
      updatedAt: timestamp,
    });

    expect(schedule.transactionType).toBe('expense');
    expect(schedule.paymentMethod).toBeNull();
    expect(schedule.currency).toBe('EUR');
    const { expenses } = buildDueRecurringExpenses(schedule, timestamp.toDate());
    expect(expenses[0].draft.currency).toBe('EUR');
  });

  it('carries the original currency into each due transaction', () => {
    const startDate = Timestamp.fromDate(new Date(2026, 0, 31, 12));
    const schedule = normalizeRecurringExpenseSchedule('salary', {
      description: 'Salary',
      amountCents: 200_000,
      category: 'Other',
      transactionType: 'income',
      paymentMethod: 'bankTransfer',
      currency: 'USD',
      frequency: 'monthly',
      startDate,
      nextOccurrenceAt: startDate,
      active: true,
      createdAt: startDate,
      updatedAt: startDate,
    });

    const { expenses, nextOccurrenceAt } = buildDueRecurringExpenses(
      schedule,
      new Date(2026, 1, 28, 23),
    );

    expect(expenses.map(({ date }) => date)).toEqual(['2026-01-31', '2026-02-28']);
    for (const { draft } of expenses) {
      expect(draft.currency).toBe('USD');
      expect(draft.amountCents).toBe(200_000);
      expect(draft.transactionType).toBe('income');
    }
    expect(dateKey(nextOccurrenceAt.toDate())).toBe('2026-03-31');
  });

  it('lists only active schedules by their next occurrence', () => {
    const schedule = (id: string, day: number, active = true) =>
      normalizeRecurringExpenseSchedule(id, {
        description: id,
        amountCents: 1000,
        category: 'Home',
        transactionType: 'expense',
        paymentMethod: 'card',
        currency: 'EUR',
        frequency: 'monthly',
        startDate: Timestamp.fromDate(new Date(2026, 0, day, 12)),
        nextOccurrenceAt: Timestamp.fromDate(new Date(2026, 6, day, 12)),
        active,
        createdAt: Timestamp.fromDate(new Date(2026, 0, day, 12)),
        updatedAt: Timestamp.fromDate(new Date(2026, 0, day, 12)),
      });
    const schedules = [
      schedule('late', 28),
      schedule('paused', 1, false),
      schedule('soon', 2),
      schedule('middle', 12),
    ];

    expect(upcomingRecurringSchedules(schedules, 2).map(({ id }) => id)).toEqual([
      'soon',
      'middle',
    ]);
    expect(schedules.map(({ id }) => id)).toEqual(['late', 'paused', 'soon', 'middle']);
  });
});
