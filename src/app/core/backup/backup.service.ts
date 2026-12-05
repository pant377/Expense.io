import { Injectable, inject } from '@angular/core';
import {
  DocumentData,
  DocumentReference,
  WriteBatch,
  collection,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';

import {
  isCompleteBalanceBaseline,
  normalizeBalanceBaseline,
} from '../balance/balance-baseline.model';
import { parseAnalyticsFilters } from '../expenses/expense-analytics';
import { ExpensePhotoService } from '../expenses/expense-photo';
import { normalizeExpense } from '../expenses/expense.model';
import { normalizeRecurringExpenseSchedule } from '../expenses/recurring-expense.model';
import { normalizeTransactionTemplates } from '../expenses/transaction-template.model';
import { firestore } from '../firebase/firebase.client';
import { normalizeSpendingLimits } from '../limits/spending-limit.model';
import { LocalDataService } from '../local/local-data.service';
import { isLocalUserId } from '../local/local-user';
import { normalizePiggyBank } from '../piggy-banks/piggy-bank.model';
import {
  BackupCounts,
  BackupData,
  BackupExpense,
  BackupImportMode,
  BackupPiggyBank,
  BackupRecurringExpense,
  countBackupRecords,
  expenseToBackup,
  isoToTimestamp,
  mergeBackupData,
  piggyBankToBackup,
  recurringExpenseToBackup,
} from './backup.model';

/** Firestore allows 500 writes in a batch; this leaves room to spare. */
const WRITE_BATCH_SIZE = 450;

type BatchWrite = (batch: WriteBatch) => void;

interface AccountData {
  data: BackupData;
  /** Storage paths of the receipt photos, by transaction id. */
  photoPaths: Map<string, string>;
}

/**
 * Exports everything a user owns to the backup format and imports a backup again, for an
 * account in Firestore as well as for the data a guest keeps in local storage.
 */
@Injectable({ providedIn: 'root' })
export class BackupService {
  private readonly expensePhotoService = inject(ExpensePhotoService);
  private readonly localData = inject(LocalDataService);

  async exportData(userId: string): Promise<BackupData> {
    return isLocalUserId(userId)
      ? this.localData.snapshot()
      : (await this.readAccount(userId)).data;
  }

  /**
   * Imports a backup and returns how many records it brought in. `merge` only adds what is
   * missing; `replace` leaves the user's data identical to the backup.
   */
  async importData(
    userId: string,
    incoming: BackupData,
    mode: BackupImportMode,
  ): Promise<BackupCounts> {
    if (isLocalUserId(userId)) {
      const before = this.localData.snapshot();

      await this.localData.write((data) => mergeBackupData(data, incoming, mode));

      return importedCounts(before, this.localData.snapshot(), mode);
    }

    const account = await this.readAccount(userId);
    const target = mergeBackupData(account.data, incoming, mode);

    await this.writeAccount(userId, account, target);

    return importedCounts(account.data, target, mode);
  }

  private async readAccount(userId: string): Promise<AccountData> {
    const root = `users/${userId}`;
    const [
      expenses,
      recurringExpenses,
      piggyBanks,
      spendingLimits,
      balanceBaseline,
      customCategories,
      analyticsPreferences,
      templates,
    ] = await Promise.all([
      getDocs(collection(firestore, `${root}/expenses`)),
      getDocs(collection(firestore, `${root}/recurring-expenses`)),
      getDocs(collection(firestore, `${root}/piggy-banks`)),
      getDoc(doc(firestore, `${root}/settings/spending-limits`)),
      getDoc(doc(firestore, `${root}/settings/balance-baseline`)),
      getDoc(doc(firestore, `${root}/settings/custom-categories`)),
      getDoc(doc(firestore, `${root}/settings/analytics-preferences`)),
      getDoc(doc(firestore, `${root}/settings/transaction-templates`)),
    ]);
    const photoPaths = new Map<string, string>();
    const baseline = balanceBaseline.exists()
      ? normalizeBalanceBaseline(balanceBaseline.data())
      : null;
    const savedCategories: unknown = customCategories.data()?.['categories'];

    return {
      data: {
        expenses: expenses.docs.map((expenseDocument) => {
          const expense = normalizeExpense(
            expenseDocument.id,
            expenseDocument.data({ serverTimestamps: 'estimate' }),
          );

          if (expense.photoStoragePath) {
            photoPaths.set(expense.id, expense.photoStoragePath);
          }

          return expenseToBackup(expense);
        }),
        recurringExpenses: recurringExpenses.docs.map((scheduleDocument) =>
          recurringExpenseToBackup(
            normalizeRecurringExpenseSchedule(
              scheduleDocument.id,
              scheduleDocument.data({ serverTimestamps: 'estimate' }),
            ),
          ),
        ),
        piggyBanks: piggyBanks.docs.map((bankDocument) =>
          piggyBankToBackup(
            normalizePiggyBank(
              bankDocument.id,
              bankDocument.data({ serverTimestamps: 'estimate' }),
            ),
          ),
        ),
        templates: normalizeTransactionTemplates(templates.data()?.['templates']),
        settings: {
          spendingLimits: spendingLimits.exists()
            ? normalizeSpendingLimits(spendingLimits.data())
            : null,
          balanceBaseline:
            baseline && isCompleteBalanceBaseline(baseline) ? baseline : null,
          customCategories: Array.isArray(savedCategories)
            ? savedCategories.filter(
                (category): category is string => typeof category === 'string',
              )
            : [],
          analyticsPreferences: parseAnalyticsFilters(analyticsPreferences.data()),
        },
      },
      photoPaths,
    };
  }

  /** Brings the account from `current` to `target` with as few writes as possible. */
  private async writeAccount(
    userId: string,
    current: AccountData,
    target: BackupData,
  ): Promise<void> {
    const root = `users/${userId}`;
    const writes: BatchWrite[] = [];
    const removals: BatchWrite[] = [];
    const removedPhotoPaths: string[] = [];

    const expenses = diffRecords(current.data.expenses, target.expenses);
    const recurringExpenses = diffRecords(
      current.data.recurringExpenses,
      target.recurringExpenses,
    );
    const piggyBanks = diffRecords(current.data.piggyBanks, target.piggyBanks);

    for (const record of expenses.added) {
      const reference = doc(firestore, `${root}/expenses/${record.id}`);

      writes.push((batch) => batch.set(reference, newExpenseDocument(record)));
    }

    for (const record of expenses.changed) {
      const reference = doc(firestore, `${root}/expenses/${record.id}`);

      // An update keeps `createdAt`, which the rules do not allow to change, and the photo.
      writes.push((batch) => batch.update(reference, changedExpenseDocument(record)));
    }

    for (const id of expenses.removedIds) {
      const reference = doc(firestore, `${root}/expenses/${id}`);
      const photoPath = current.photoPaths.get(id);

      removals.push((batch) => batch.delete(reference));

      if (photoPath) {
        removedPhotoPaths.push(photoPath);
      }
    }

    for (const record of recurringExpenses.added) {
      const reference = doc(firestore, `${root}/recurring-expenses/${record.id}`);

      writes.push((batch) => batch.set(reference, newRecurringDocument(record)));
    }

    for (const record of recurringExpenses.changed) {
      const reference = doc(firestore, `${root}/recurring-expenses/${record.id}`);

      writes.push((batch) => batch.update(reference, changedRecurringDocument(record)));
    }

    for (const id of recurringExpenses.removedIds) {
      const reference = doc(firestore, `${root}/recurring-expenses/${id}`);

      removals.push((batch) => batch.delete(reference));
    }

    for (const record of piggyBanks.added) {
      const reference = doc(firestore, `${root}/piggy-banks/${record.id}`);

      writes.push((batch) => batch.set(reference, newPiggyBankDocument(record)));
    }

    for (const record of piggyBanks.changed) {
      const reference = doc(firestore, `${root}/piggy-banks/${record.id}`);

      writes.push((batch) => batch.update(reference, changedPiggyBankDocument(record)));
    }

    for (const id of piggyBanks.removedIds) {
      const reference = doc(firestore, `${root}/piggy-banks/${id}`);

      removals.push((batch) => batch.delete(reference));
    }

    this.addSettingsWrites(root, current.data, target, writes, removals);

    // Deleting comes last, so an import that fails halfway leaves more data, not less.
    await commitInBatches([...writes, ...removals]);

    await Promise.all(
      removedPhotoPaths.map((path) =>
        this.expensePhotoService.delete(path).catch(() => undefined),
      ),
    );
  }

  private addSettingsWrites(
    root: string,
    current: BackupData,
    target: BackupData,
    writes: BatchWrite[],
    removals: BatchWrite[],
  ): void {
    const settings = (name: string): DocumentReference<DocumentData> =>
      doc(firestore, `${root}/settings/${name}`);
    const { spendingLimits, balanceBaseline, customCategories, analyticsPreferences } =
      target.settings;

    if (!sameValue(current.settings.spendingLimits, spendingLimits)) {
      const reference = settings('spending-limits');

      if (spendingLimits) {
        // Merged, so the alert state the Cloud Function keeps in this document survives.
        writes.push((batch) =>
          batch.set(
            reference,
            { ...spendingLimits, updatedAt: serverTimestamp() },
            { merge: true },
          ),
        );
      } else {
        removals.push((batch) => batch.delete(reference));
      }
    }

    if (!sameValue(current.settings.balanceBaseline, balanceBaseline)) {
      const reference = settings('balance-baseline');

      if (balanceBaseline) {
        writes.push((batch) =>
          batch.set(reference, { ...balanceBaseline, updatedAt: serverTimestamp() }),
        );
      } else {
        removals.push((batch) => batch.delete(reference));
      }
    }

    if (!sameValue(current.settings.customCategories, customCategories)) {
      const reference = settings('custom-categories');

      writes.push((batch) =>
        batch.set(reference, {
          categories: customCategories,
          updatedAt: serverTimestamp(),
        }),
      );
    }

    if (
      analyticsPreferences &&
      !sameValue(current.settings.analyticsPreferences, analyticsPreferences)
    ) {
      const reference = settings('analytics-preferences');

      writes.push((batch) =>
        batch.set(reference, { ...analyticsPreferences, updatedAt: serverTimestamp() }),
      );
    }

    if (!sameValue(current.templates, target.templates)) {
      const reference = settings('transaction-templates');

      writes.push((batch) =>
        batch.set(reference, {
          templates: target.templates,
          updatedAt: serverTimestamp(),
        }),
      );
    }
  }
}

function importedCounts(
  before: BackupData,
  after: BackupData,
  mode: BackupImportMode,
): BackupCounts {
  const total = countBackupRecords(after);

  if (mode === 'replace') {
    return total;
  }

  const previous = countBackupRecords(before);

  return {
    expenses: total.expenses - previous.expenses,
    recurringExpenses: total.recurringExpenses - previous.recurringExpenses,
    piggyBanks: total.piggyBanks - previous.piggyBanks,
    templates: total.templates - previous.templates,
    customCategories: total.customCategories - previous.customCategories,
  };
}

/** Splits the target records into new ones, changed ones, and ids that are gone. */
function diffRecords<T extends { id: string }>(
  current: readonly T[],
  target: readonly T[],
): { added: T[]; changed: T[]; removedIds: string[] } {
  const currentById = new Map(current.map((record) => [record.id, record]));
  const targetIds = new Set(target.map((record) => record.id));
  const added: T[] = [];
  const changed: T[] = [];

  for (const record of target) {
    const existing = currentById.get(record.id);

    if (!existing) {
      added.push(record);
    } else if (!sameValue(comparable(existing), comparable(record))) {
      changed.push(record);
    }
  }

  return {
    added,
    changed,
    removedIds: current
      .filter((record) => !targetIds.has(record.id))
      .map((record) => record.id),
  };
}

/** A record without the audit dates, which an import never rewrites on their own. */
function comparable(record: { id: string }): Record<string, unknown> {
  const fields: Record<string, unknown> = { ...record };

  delete fields['createdAt'];
  delete fields['updatedAt'];

  return fields;
}

function sameValue(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

async function commitInBatches(writes: readonly BatchWrite[]): Promise<void> {
  for (let index = 0; index < writes.length; index += WRITE_BATCH_SIZE) {
    const batch = writeBatch(firestore);

    writes.slice(index, index + WRITE_BATCH_SIZE).forEach((write) => write(batch));
    await batch.commit();
  }
}

function transactionFields(record: BackupExpense | BackupRecurringExpense) {
  return {
    description: record.description,
    amountCents: record.amountCents,
    category: record.category,
    transactionType: record.transactionType,
    paymentMethod: record.paymentMethod,
    currency: record.currency,
  };
}

function newExpenseDocument(record: BackupExpense): DocumentData {
  return {
    ...transactionFields(record),
    occurredAt: isoToTimestamp(record.occurredAt),
    createdAt: isoToTimestamp(record.createdAt),
    updatedAt: isoToTimestamp(record.updatedAt),
  };
}

function changedExpenseDocument(record: BackupExpense): DocumentData {
  return {
    ...transactionFields(record),
    occurredAt: isoToTimestamp(record.occurredAt),
    updatedAt: serverTimestamp(),
  };
}

function recurringFields(record: BackupRecurringExpense) {
  return {
    ...transactionFields(record),
    frequency: record.frequency,
    startDate: isoToTimestamp(record.startDate),
    nextOccurrenceAt: isoToTimestamp(record.nextOccurrenceAt),
    active: record.active,
  };
}

function newRecurringDocument(record: BackupRecurringExpense): DocumentData {
  return {
    ...recurringFields(record),
    createdAt: isoToTimestamp(record.createdAt),
    updatedAt: isoToTimestamp(record.updatedAt),
  };
}

function changedRecurringDocument(record: BackupRecurringExpense): DocumentData {
  return { ...recurringFields(record), updatedAt: serverTimestamp() };
}

function piggyBankFields(record: BackupPiggyBank) {
  return {
    name: record.name,
    targetCents: record.targetCents,
    savedCents: record.savedCents,
    currency: record.currency,
    movements: record.movements.map((movement) => ({ ...movement })),
  };
}

function newPiggyBankDocument(record: BackupPiggyBank): DocumentData {
  return {
    ...piggyBankFields(record),
    createdAt: isoToTimestamp(record.createdAt),
    updatedAt: isoToTimestamp(record.updatedAt),
  };
}

function changedPiggyBankDocument(record: BackupPiggyBank): DocumentData {
  return { ...piggyBankFields(record), updatedAt: serverTimestamp() };
}
