import { Injectable, NgZone, inject } from '@angular/core';
import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  runTransaction,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import { Observable } from 'rxjs';

import { firestore } from '../firebase/firebase.client';
import {
  RecurringExpenseDraft,
  RecurringExpenseSchedule,
  buildDueRecurringExpenses,
  nextOccurrenceOnOrAfter,
  normalizeRecurringExpenseSchedule,
} from './recurring-expense.model';

@Injectable({ providedIn: 'root' })
export class RecurringExpenseService {
  private readonly zone = inject(NgZone);

  watchSchedules(userId: string): Observable<RecurringExpenseSchedule[]> {
    const schedules = collection(
      firestore,
      `users/${userId}/recurring-expenses`,
    );

    return new Observable<RecurringExpenseSchedule[]>((subscriber) =>
      onSnapshot(
        schedules,
        (snapshot) =>
          this.zone.run(() =>
            subscriber.next(
              snapshot.docs
                .map((scheduleDocument) =>
                  normalizeRecurringExpenseSchedule(
                    scheduleDocument.id,
                    scheduleDocument.data({ serverTimestamps: 'estimate' }),
                  ),
                )
                .sort(
                  (left, right) =>
                    (right.createdAt?.toMillis?.() ?? 0) -
                    (left.createdAt?.toMillis?.() ?? 0),
                ),
            ),
          ),
        (error) => this.zone.run(() => subscriber.error(error)),
        () => this.zone.run(() => subscriber.complete()),
      ),
    );
  }

  async addSchedule(
    userId: string,
    draft: RecurringExpenseDraft,
  ): Promise<void> {
    const scheduleReference = doc(
      collection(firestore, `users/${userId}/recurring-expenses`),
    );
    const batch = writeBatch(firestore);

    const { expenses, nextOccurrenceAt } = buildDueRecurringExpenses(
      {
        id: scheduleReference.id,
        ...draft,
        nextOccurrenceAt: draft.startDate,
        active: true,
        createdAt: draft.startDate,
        updatedAt: draft.startDate,
      },
      endOfLocalDay(new Date()),
    );

    for (const { date, draft: expense } of expenses) {
      batch.set(this.expenseReference(userId, scheduleReference.id, date), {
        ...expense,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    batch.set(scheduleReference, {
      ...draft,
      nextOccurrenceAt,
      active: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
  }

  async syncDueExpenses(
    userId: string,
    schedules: RecurringExpenseSchedule[],
  ): Promise<void> {
    const today = endOfLocalDay(new Date());

    for (const schedule of schedules) {
      if (!schedule.active || schedule.nextOccurrenceAt.toDate() > today) {
        continue;
      }

      const scheduleReference = doc(
        firestore,
        `users/${userId}/recurring-expenses/${schedule.id}`,
      );

      await runTransaction(firestore, async (transaction) => {
        const snapshot = await transaction.get(scheduleReference);
        if (!snapshot.exists()) {
          return;
        }

        const current = normalizeRecurringExpenseSchedule(snapshot.id, snapshot.data());
        if (!current.active || current.nextOccurrenceAt.toDate() > today) {
          return;
        }

        const { expenses, nextOccurrenceAt } = buildDueRecurringExpenses(current, today);
        // A schedule saved by an older client can point at an expense it already generated.
        const occurrences = await Promise.all(
          expenses.map(async ({ date, draft }) => ({
            draft,
            snapshot: await transaction.get(this.expenseReference(userId, current.id, date)),
          })),
        );

        for (const { draft, snapshot } of occurrences) {
          if (!snapshot.exists()) {
            transaction.set(snapshot.ref, {
              ...draft,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        }
        transaction.update(scheduleReference, {
          currency: current.currency,
          transactionType: current.transactionType,
          paymentMethod: current.paymentMethod,
          nextOccurrenceAt,
          updatedAt: serverTimestamp(),
        });
      });
    }
  }

  async setActive(
    userId: string,
    schedule: RecurringExpenseSchedule,
    active: boolean,
  ): Promise<void> {
    const scheduleReference = doc(
      firestore,
      `users/${userId}/recurring-expenses/${schedule.id}`,
    );
    await runTransaction(firestore, async (transaction) => {
      const snapshot = await transaction.get(scheduleReference);
      if (!snapshot.exists()) {
        return;
      }

      const current = normalizeRecurringExpenseSchedule(snapshot.id, snapshot.data());
      if (current.active === active) {
        return;
      }

      let nextOccurrenceAt = current.nextOccurrenceAt;
      if (active) {
        const resumeDate = nextOccurrenceOnOrAfter(
          current.startDate.toDate(),
          new Date(),
          current.frequency,
        );
        if (resumeDate > nextOccurrenceAt.toDate()) {
          nextOccurrenceAt = Timestamp.fromDate(resumeDate);
        }
      }

      transaction.update(scheduleReference, {
        active,
        currency: current.currency,
        transactionType: current.transactionType,
        paymentMethod: current.paymentMethod,
        nextOccurrenceAt,
        updatedAt: serverTimestamp(),
      });
    });
  }

  async deleteSchedule(userId: string, scheduleId: string): Promise<void> {
    await deleteDoc(
      doc(firestore, `users/${userId}/recurring-expenses/${scheduleId}`),
    );
  }

  private expenseReference(userId: string, scheduleId: string, date: string) {
    return doc(firestore, `users/${userId}/expenses/recurring_${scheduleId}_${date}`);
  }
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
