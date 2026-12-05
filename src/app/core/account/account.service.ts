import { Injectable, inject } from '@angular/core';
import {
  collection,
  doc,
  getDocs,
  writeBatch,
} from 'firebase/firestore';

import { CurrencyService } from '../currency/currency.service';
import { firestore } from '../firebase/firebase.client';
import { ExpensePhotoService } from '../expenses/expense-photo';
import { LocalDataService } from '../local/local-data.service';
import { isLocalUserId } from '../local/local-user';

const DELETE_BATCH_SIZE = 450;

/** Every settings document a user can own, under `users/{uid}/settings`. */
const SETTINGS_DOCUMENTS = [
  'spending-limits',
  'analytics-preferences',
  'custom-categories',
  'balance-baseline',
  'exchange-rates',
  'transaction-templates',
] as const;

@Injectable({ providedIn: 'root' })
export class AccountService {
  private readonly expensePhotoService = inject(ExpensePhotoService);
  private readonly currencyService = inject(CurrencyService);
  private readonly localData = inject(LocalDataService);

  /** Deletes everything the user owns: an account's Firestore data, or the local data. */
  async deleteUserData(userId: string): Promise<void> {
    if (isLocalUserId(userId)) {
      await this.localData.clear();
      this.currencyService.clearLocalRates();
      return;
    }

    // The saved exchange rates go with the rest, and must not be fetched and saved again.
    this.currencyService.pauseRatesSync(userId);

    try {
      await this.deleteAccountData(userId);
    } catch (error) {
      // The account is still there, so its rates keep refreshing.
      this.currencyService.resumeRatesSync(userId);
      throw error;
    }
  }

  private async deleteAccountData(userId: string): Promise<void> {
    await this.expensePhotoService.deleteUserPhotos(userId);

    const [expenses, recurringExpenses, piggyBanks] = await Promise.all([
      getDocs(collection(firestore, `users/${userId}/expenses`)),
      getDocs(collection(firestore, `users/${userId}/recurring-expenses`)),
      getDocs(collection(firestore, `users/${userId}/piggy-banks`)),
    ]);
    const references = [
      ...expenses.docs.map((expense) => expense.ref),
      ...recurringExpenses.docs.map((schedule) => schedule.ref),
      ...piggyBanks.docs.map((piggyBank) => piggyBank.ref),
    ];

    for (let index = 0; index < references.length; index += DELETE_BATCH_SIZE) {
      const batch = writeBatch(firestore);

      references
        .slice(index, index + DELETE_BATCH_SIZE)
        .forEach((reference) => batch.delete(reference));

      await batch.commit();
    }

    const finalBatch = writeBatch(firestore);

    for (const name of SETTINGS_DOCUMENTS) {
      finalBatch.delete(doc(firestore, `users/${userId}/settings/${name}`));
    }

    finalBatch.delete(doc(firestore, `users/${userId}`));
    await finalBatch.commit();
  }

  async resetUserExpenses(userId: string): Promise<void> {
    if (isLocalUserId(userId)) {
      await this.localData.write((data) =>
        data.expenses.length ? { ...data, expenses: [] } : data,
      );
      return;
    }

    await this.expensePhotoService.deleteUserPhotos(userId);

    const expenses = await getDocs(collection(firestore, `users/${userId}/expenses`));
    const references = expenses.docs.map((expense) => expense.ref);

    for (let index = 0; index < references.length; index += DELETE_BATCH_SIZE) {
      const batch = writeBatch(firestore);

      references
        .slice(index, index + DELETE_BATCH_SIZE)
        .forEach((reference) => batch.delete(reference));

      await batch.commit();
    }
  }
}
