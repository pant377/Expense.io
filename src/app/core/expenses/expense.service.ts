import { Injectable, NgZone, inject } from '@angular/core';
import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { Observable, map } from 'rxjs';

import { backupToExpense, newBackupExpense } from '../backup/backup.model';
import { firestore } from '../firebase/firebase.client';
import { LocalDataService } from '../local/local-data.service';
import { isLocalUserId, newLocalId } from '../local/local-user';
import { Expense, ExpenseDraft, normalizeExpense } from './expense.model';

/**
 * Transactions of an account in Firestore, or of a guest in local storage.
 */
@Injectable({ providedIn: 'root' })
export class ExpenseService {
  private readonly zone = inject(NgZone);
  private readonly localData = inject(LocalDataService);

  watchExpenses(userId: string): Observable<Expense[]> {
    if (isLocalUserId(userId)) {
      return this.localData
        .select((data) => data.expenses)
        .pipe(map((expenses) => expenses.map(backupToExpense)));
    }

    const expenses = collection(firestore, `users/${userId}/expenses`);

    return new Observable<Expense[]>((subscriber) =>
      onSnapshot(
        expenses,
        (snapshot) =>
          this.zone.run(() =>
            subscriber.next(
              snapshot.docs.map((expenseDocument) =>
                normalizeExpense(
                  expenseDocument.id,
                  expenseDocument.data({ serverTimestamps: 'estimate' }),
                ),
              ),
            ),
          ),
        (error) => this.zone.run(() => subscriber.error(error)),
        () => this.zone.run(() => subscriber.complete()),
      ),
    );
  }

  async addExpense(userId: string, expense: ExpenseDraft): Promise<void> {
    if (isLocalUserId(userId)) {
      await this.localData.write((data) => ({
        ...data,
        expenses: [...data.expenses, newBackupExpense(newLocalId(), expense)],
      }));
      return;
    }

    const expenses = collection(firestore, `users/${userId}/expenses`);
    const expenseReference = doc(expenses);
    await setDoc(expenseReference, {
      ...expense,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  async deleteExpense(userId: string, expenseId: string): Promise<void> {
    if (isLocalUserId(userId)) {
      await this.deleteLocalExpenses(new Set([expenseId]));
      return;
    }

    await deleteDoc(doc(firestore, `users/${userId}/expenses/${expenseId}`));
  }

  async deleteExpenses(
    userId: string,
    expenses: readonly Expense[],
  ): Promise<void> {
    if (isLocalUserId(userId)) {
      await this.deleteLocalExpenses(new Set(expenses.map((expense) => expense.id)));
      return;
    }

    const batchSize = 450;

    for (let index = 0; index < expenses.length; index += batchSize) {
      const batch = writeBatch(firestore);

      for (const expense of expenses.slice(index, index + batchSize)) {
        batch.delete(doc(firestore, `users/${userId}/expenses/${expense.id}`));
      }

      await batch.commit();
    }

  }

  async updateExpense(
    userId: string,
    expenseId: string,
    expense: ExpenseDraft,
  ): Promise<void> {
    if (isLocalUserId(userId)) {
      await this.localData.write((data) => ({
        ...data,
        expenses: data.expenses.map((record) =>
          record.id === expenseId
            ? {
                ...newBackupExpense(expenseId, expense),
                createdAt: record.createdAt,
              }
            : record,
        ),
      }));
      return;
    }

    await updateDoc(doc(firestore, `users/${userId}/expenses/${expenseId}`), {
      ...expense,
      updatedAt: serverTimestamp(),
    });
  }

  dateToTimestamp(date: string): Timestamp {
    return Timestamp.fromDate(new Date(`${date}T12:00:00`));
  }

  private deleteLocalExpenses(expenseIds: ReadonlySet<string>): Promise<void> {
    return this.localData.write((data) => ({
      ...data,
      expenses: data.expenses.filter((expense) => !expenseIds.has(expense.id)),
    }));
  }
}
