import { Timestamp } from 'firebase/firestore';

import {
  BackupData,
  BackupExpense,
  BackupExpenseDraft,
  backupToRecurringExpense,
  newBackupExpense,
  recurringExpenseToBackup,
} from '../backup/backup.model';
import {
  RecurringExpenseDraft,
  buildDueRecurringExpenses,
  nextOccurrenceOnOrAfter,
} from './recurring-expense.model';

/**
 * Recurring transactions for data kept in local storage. These mirror what the Firestore
 * service does in a batch or a transaction, as pure changes to the stored data.
 */

/** Saves a schedule together with every transaction it is already due to create. */
export function addLocalRecurringExpense(
  data: BackupData,
  scheduleId: string,
  draft: RecurringExpenseDraft,
  now = new Date(),
): BackupData {
  const createdAt = Timestamp.fromDate(now);
  const { expenses, nextOccurrenceAt } = buildDueRecurringExpenses(
    {
      id: scheduleId,
      ...draft,
      nextOccurrenceAt: draft.startDate,
      active: true,
      createdAt,
      updatedAt: createdAt,
    },
    endOfLocalDay(now),
  );

  return {
    ...data,
    expenses: appendRecurringExpenses(data.expenses, scheduleId, expenses, now),
    recurringExpenses: [
      ...data.recurringExpenses,
      recurringExpenseToBackup({
        id: scheduleId,
        ...draft,
        nextOccurrenceAt,
        active: true,
        createdAt,
        updatedAt: createdAt,
      }),
    ],
  };
}

/**
 * Creates the transactions of every active schedule that is due. Returns the same object
 * when nothing is due, so callers can tell that nothing changed.
 */
export function syncLocalRecurringExpenses(
  data: BackupData,
  now = new Date(),
): BackupData {
  const today = endOfLocalDay(now);
  let expenses = data.expenses;
  let changed = false;

  const recurringExpenses = data.recurringExpenses.map((record) => {
    const schedule = backupToRecurringExpense(record);

    if (!schedule.active || schedule.nextOccurrenceAt.toDate() > today) {
      return record;
    }

    const due = buildDueRecurringExpenses(schedule, today);

    expenses = appendRecurringExpenses(expenses, schedule.id, due.expenses, now);
    changed = true;

    return {
      ...record,
      nextOccurrenceAt: due.nextOccurrenceAt.toDate().toISOString(),
      updatedAt: now.toISOString(),
    };
  });

  return changed ? { ...data, expenses, recurringExpenses } : data;
}

/** Pauses or resumes a schedule. A resumed schedule skips the occurrences it missed. */
export function setLocalRecurringExpenseActive(
  data: BackupData,
  scheduleId: string,
  active: boolean,
  now = new Date(),
): BackupData {
  const record = data.recurringExpenses.find((item) => item.id === scheduleId);

  if (!record || record.active === active) {
    return data;
  }

  const schedule = backupToRecurringExpense(record);
  let nextOccurrenceAt = schedule.nextOccurrenceAt.toDate();

  if (active) {
    const resumeDate = nextOccurrenceOnOrAfter(
      schedule.startDate.toDate(),
      now,
      schedule.frequency,
    );

    if (resumeDate > nextOccurrenceAt) {
      nextOccurrenceAt = resumeDate;
    }
  }

  return {
    ...data,
    recurringExpenses: data.recurringExpenses.map((item) =>
      item === record
        ? {
            ...item,
            active,
            nextOccurrenceAt: nextOccurrenceAt.toISOString(),
            updatedAt: now.toISOString(),
          }
        : item,
    ),
  };
}

/** The id ties a generated transaction to its schedule and day, so it is created once. */
export function recurringExpenseId(scheduleId: string, date: string): string {
  return `recurring_${scheduleId}_${date}`;
}

function appendRecurringExpenses(
  expenses: BackupExpense[],
  scheduleId: string,
  due: readonly { date: string; draft: BackupExpenseDraft }[],
  now: Date,
): BackupExpense[] {
  const existingIds = new Set(expenses.map((expense) => expense.id));
  const added = due
    .map(({ date, draft }) =>
      newBackupExpense(recurringExpenseId(scheduleId, date), draft, now),
    )
    .filter((expense) => !existingIds.has(expense.id));

  return added.length ? [...expenses, ...added] : expenses;
}

function endOfLocalDay(date: Date): Date {
  return new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate(),
    23,
    59,
    59,
    999,
  );
}
