import { Timestamp } from 'firebase/firestore';

import { Expense } from './expense.model';
import {
  calendarDayDifference,
  groupExpensesByDay,
  localDateKey,
} from './expense-groups';

function expense(
  id: string,
  occurredAt: Date,
  amountCents: number,
  transactionType: Expense['transactionType'] = 'expense',
  currency = 'EUR',
): Expense {
  const timestamp = Timestamp.fromDate(occurredAt);

  return {
    id,
    description: id,
    amountCents,
    category: 'Food',
    transactionType,
    paymentMethod: 'card',
    currency,
    occurredAt: timestamp,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

describe('groupExpensesByDay', () => {
  const lateEvening = expense('late', new Date(2026, 5, 13, 23, 30), 1250);
  const earlyMorning = expense('early', new Date(2026, 5, 13, 0, 5), 4000, 'income');
  const previousDay = expense('previous', new Date(2026, 5, 12, 12), 999);

  it('keeps the incoming order and groups by local calendar day', () => {
    const groups = groupExpensesByDay([lateEvening, earlyMorning, previousDay]);

    expect(groups.map((group) => group.dateKey)).toEqual(['2026-06-13', '2026-06-12']);
    expect(groups[0].expenses.map(({ id }) => id)).toEqual(['late', 'early']);
    expect(groups[0].date.getHours()).toBe(12);
  });

  it('reports income minus expenses for each day', () => {
    const groups = groupExpensesByDay([lateEvening, earlyMorning, previousDay]);

    expect(groups[0].netCents).toBe(2750);
    expect(groups[1].netCents).toBe(-999);
  });

  it('uses the full list for day totals when a day is split across pages', () => {
    const groups = groupExpensesByDay(
      [lateEvening],
      [lateEvening, earlyMorning, previousDay],
    );

    expect(groups.length).toBe(1);
    expect(groups[0].expenses.length).toBe(1);
    expect(groups[0].netCents).toBe(2750);
  });

  it('converts foreign currencies to the base currency before summing', () => {
    const dollars = expense('usd', new Date(2026, 5, 13, 9), 1080, 'expense', 'USD');
    const groups = groupExpensesByDay([dollars], [dollars], 'EUR', {
      EUR: 1,
      USD: 1.08,
    });

    expect(groups[0].netCents).toBe(-1000);
  });
});

describe('calendarDayDifference', () => {
  it('counts calendar days instead of elapsed 24-hour periods', () => {
    expect(
      calendarDayDifference(new Date(2026, 5, 13, 23, 59), new Date(2026, 5, 14, 0, 1)),
    ).toBe(1);
    expect(
      calendarDayDifference(new Date(2026, 5, 13, 0, 1), new Date(2026, 5, 13, 23, 59)),
    ).toBe(0);
  });

  it('is negative for earlier dates and survives daylight-saving changes', () => {
    expect(calendarDayDifference(new Date(2026, 5, 13), new Date(2026, 5, 10))).toBe(-3);
    expect(calendarDayDifference(new Date(2026, 2, 28), new Date(2026, 2, 30))).toBe(2);
  });
});

describe('localDateKey', () => {
  it('pads month and day', () => {
    expect(localDateKey(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
  });
});
