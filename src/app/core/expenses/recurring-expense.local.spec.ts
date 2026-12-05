import { Timestamp } from 'firebase/firestore';

import { BackupData, emptyBackupData } from '../backup/backup.model';
import {
  addLocalRecurringExpense,
  recurringExpenseId,
  setLocalRecurringExpenseActive,
  syncLocalRecurringExpenses,
} from './recurring-expense.local';
import { RecurringExpenseDraft, dateKey } from './recurring-expense.model';

function draft(
  startDate: Date,
  overrides: Partial<RecurringExpenseDraft> = {},
): RecurringExpenseDraft {
  return {
    description: 'Rent',
    amountCents: 65000,
    category: 'Home',
    transactionType: 'expense',
    paymentMethod: 'bankTransfer',
    frequency: 'monthly',
    currency: 'EUR',
    startDate: Timestamp.fromDate(startDate),
    ...overrides,
  };
}

/** The local day of an ISO date, as the schedules count days. */
function day(iso: string): string {
  return dateKey(new Date(iso));
}

describe('recurring transactions kept in local storage', () => {
  it('creates the transactions a new schedule is already due for', () => {
    const now = new Date(2026, 5, 13, 18);
    const data = addLocalRecurringExpense(
      emptyBackupData(),
      'rent',
      draft(new Date(2026, 3, 1, 12)),
      now,
    );

    expect(data.expenses.map((expense) => expense.id)).toEqual([
      'recurring_rent_2026-04-01',
      'recurring_rent_2026-05-01',
      'recurring_rent_2026-06-01',
    ]);
    expect(data.expenses.map((expense) => day(expense.occurredAt))).toEqual([
      '2026-04-01',
      '2026-05-01',
      '2026-06-01',
    ]);
    expect(data.expenses[0]).toEqual(
      jasmine.objectContaining({
        description: 'Rent',
        amountCents: 65000,
        category: 'Home',
        transactionType: 'expense',
        paymentMethod: 'bankTransfer',
        currency: 'EUR',
      }),
    );
    expect(data.recurringExpenses.length).toBe(1);
    expect(data.recurringExpenses[0].active).toBeTrue();
    expect(day(data.recurringExpenses[0].nextOccurrenceAt)).toBe('2026-07-01');
  });

  it('creates nothing yet for a schedule that starts in the future', () => {
    const data = addLocalRecurringExpense(
      emptyBackupData(),
      'gym',
      draft(new Date(2026, 5, 20, 12), { frequency: 'weekly' }),
      new Date(2026, 5, 13, 18),
    );

    expect(data.expenses).toEqual([]);
    expect(day(data.recurringExpenses[0].nextOccurrenceAt)).toBe('2026-06-20');
  });

  it('creates a transaction that is due today', () => {
    const data = addLocalRecurringExpense(
      emptyBackupData(),
      'salary',
      draft(new Date(2026, 5, 13, 12), { transactionType: 'income', currency: 'USD' }),
      new Date(2026, 5, 13, 8),
    );

    expect(data.expenses.length).toBe(1);
    expect(data.expenses[0].transactionType).toBe('income');
    expect(data.expenses[0].currency).toBe('USD');
    expect(day(data.recurringExpenses[0].nextOccurrenceAt)).toBe('2026-07-13');
  });

  describe('when the app is opened again', () => {
    const created = new Date(2026, 5, 13, 18);

    function withWeeklySchedule(): BackupData {
      return addLocalRecurringExpense(
        emptyBackupData(),
        'gym',
        draft(new Date(2026, 5, 13, 12), { description: 'Gym', frequency: 'weekly' }),
        created,
      );
    }

    it('returns the same data when nothing is due', () => {
      const data = withWeeklySchedule();

      expect(syncLocalRecurringExpenses(data, new Date(2026, 5, 19, 23))).toBe(data);
    });

    it('creates every occurrence that came due in the meantime', () => {
      const synced = syncLocalRecurringExpenses(
        withWeeklySchedule(),
        new Date(2026, 6, 1, 9),
      );

      expect(synced.expenses.map((expense) => expense.id)).toEqual([
        'recurring_gym_2026-06-13',
        'recurring_gym_2026-06-20',
        'recurring_gym_2026-06-27',
      ]);
      expect(day(synced.recurringExpenses[0].nextOccurrenceAt)).toBe('2026-07-04');
    });

    it('never creates the same occurrence twice', () => {
      const now = new Date(2026, 6, 1, 9);
      const once = syncLocalRecurringExpenses(withWeeklySchedule(), now);
      // A copy that still has the old next date, as another tab could hold it.
      const stale: BackupData = {
        ...once,
        recurringExpenses: withWeeklySchedule().recurringExpenses,
      };
      const twice = syncLocalRecurringExpenses(stale, now);

      expect(twice.expenses.length).toBe(once.expenses.length);
      expect(new Set(twice.expenses.map((expense) => expense.id)).size).toBe(3);
    });

    it('leaves a paused schedule alone', () => {
      const paused = setLocalRecurringExpenseActive(
        withWeeklySchedule(),
        'gym',
        false,
        created,
      );

      expect(syncLocalRecurringExpenses(paused, new Date(2026, 6, 1, 9))).toBe(paused);
    });
  });

  describe('pausing and resuming', () => {
    const created = new Date(2026, 5, 13, 18);

    function withSchedule(): BackupData {
      return addLocalRecurringExpense(
        emptyBackupData(),
        'gym',
        draft(new Date(2026, 5, 13, 12), { frequency: 'weekly' }),
        created,
      );
    }

    it('skips the occurrences that were missed while paused', () => {
      const paused = setLocalRecurringExpenseActive(withSchedule(), 'gym', false, created);
      const resumed = setLocalRecurringExpenseActive(
        paused,
        'gym',
        true,
        new Date(2026, 6, 15, 10),
      );

      expect(paused.recurringExpenses[0].active).toBeFalse();
      expect(resumed.recurringExpenses[0].active).toBeTrue();
      expect(day(resumed.recurringExpenses[0].nextOccurrenceAt)).toBe('2026-07-18');
      expect(syncLocalRecurringExpenses(resumed, new Date(2026, 6, 15, 10))).toBe(resumed);
    });

    it('changes nothing for a schedule that is already in that state', () => {
      const data = withSchedule();

      expect(setLocalRecurringExpenseActive(data, 'gym', true, created)).toBe(data);
      expect(setLocalRecurringExpenseActive(data, 'missing', false, created)).toBe(data);
    });
  });

  it('names a generated transaction after its schedule and day', () => {
    expect(recurringExpenseId('rent', '2026-06-01')).toBe('recurring_rent_2026-06-01');
  });
});
