import { Injectable, NgZone, inject } from '@angular/core';
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { Observable, map } from 'rxjs';

import { backupToPiggyBank, newBackupExpense } from '../backup/backup.model';
import { ExpenseDraft } from '../expenses/expense.model';
import { firestore } from '../firebase/firebase.client';
import { LocalDataService } from '../local/local-data.service';
import { isLocalUserId, newLocalId } from '../local/local-user';
import {
  addLocalPiggyBank,
  deleteLocalPiggyBank,
  moveLocalPiggyBank,
  updateLocalPiggyBank,
} from './piggy-bank.local';
import {
  PiggyBank,
  PiggyBankDraft,
  PiggyBankError,
  PiggyBankMovement,
  applyPiggyBankMovement,
  normalizePiggyBank,
  sortPiggyBanks,
} from './piggy-bank.model';

/** Piggy banks of an account in Firestore, or of a guest in local storage. */
@Injectable({ providedIn: 'root' })
export class PiggyBankService {
  private readonly zone = inject(NgZone);
  private readonly localData = inject(LocalDataService);

  watchPiggyBanks(userId: string): Observable<PiggyBank[]> {
    if (isLocalUserId(userId)) {
      return this.localData
        .select((data) => data.piggyBanks)
        .pipe(map((banks) => sortPiggyBanks(banks.map(backupToPiggyBank))));
    }

    const piggyBanks = collection(firestore, `users/${userId}/piggy-banks`);

    return new Observable<PiggyBank[]>((subscriber) =>
      onSnapshot(
        piggyBanks,
        (snapshot) =>
          this.zone.run(() =>
            subscriber.next(
              sortPiggyBanks(
                snapshot.docs.map((bankDocument) =>
                  normalizePiggyBank(
                    bankDocument.id,
                    bankDocument.data({ serverTimestamps: 'estimate' }),
                  ),
                ),
              ),
            ),
          ),
        (error) => this.zone.run(() => subscriber.error(error)),
        () => this.zone.run(() => subscriber.complete()),
      ),
    );
  }

  async addPiggyBank(userId: string, draft: PiggyBankDraft): Promise<void> {
    if (isLocalUserId(userId)) {
      const bankId = newLocalId();

      await this.localData.write((data) => addLocalPiggyBank(data, bankId, draft));
      return;
    }

    await setDoc(doc(collection(firestore, `users/${userId}/piggy-banks`)), {
      name: draft.name,
      targetCents: draft.targetCents,
      savedCents: 0,
      currency: draft.currency,
      movements: [],
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  /** Renames a piggy bank or changes its goal. */
  async updatePiggyBank(
    userId: string,
    bankId: string,
    changes: Pick<PiggyBankDraft, 'name' | 'targetCents'>,
  ): Promise<void> {
    if (isLocalUserId(userId)) {
      await this.localData.write((data) =>
        updateLocalPiggyBank(data, bankId, changes),
      );
      return;
    }

    await updateDoc(doc(firestore, `users/${userId}/piggy-banks/${bankId}`), {
      name: changes.name,
      targetCents: changes.targetCents,
      updatedAt: serverTimestamp(),
    });
  }

  async deletePiggyBank(userId: string, bankId: string): Promise<void> {
    if (isLocalUserId(userId)) {
      await this.localData.write((data) => deleteLocalPiggyBank(data, bankId));
      return;
    }

    await deleteDoc(doc(firestore, `users/${userId}/piggy-banks/${bankId}`));
  }

  /**
   * Records a deposit or a withdrawal. When `expense` is given it is saved as a transaction
   * in the same write, so the piggy bank and the transaction list cannot drift apart.
   */
  async recordMovement(
    userId: string,
    bankId: string,
    movement: PiggyBankMovement,
    expense: ExpenseDraft | null,
  ): Promise<void> {
    // The prefix marks the transaction as created by the app, like a recurring one.
    const expenseId = `piggy_${newLocalId()}`;

    if (isLocalUserId(userId)) {
      await this.localData.write((data) =>
        moveLocalPiggyBank(
          data,
          bankId,
          movement,
          expense ? newBackupExpense(expenseId, expense) : null,
        ),
      );
      return;
    }

    const bankReference = doc(firestore, `users/${userId}/piggy-banks/${bankId}`);
    const expenseReference = expense
      ? doc(firestore, `users/${userId}/expenses/${expenseId}`)
      : null;

    await runTransaction(firestore, async (transaction) => {
      const snapshot = await transaction.get(bankReference);

      if (!snapshot.exists()) {
        throw new PiggyBankError('piggy-bank/not-found');
      }

      transaction.update(bankReference, {
        ...applyPiggyBankMovement(
          normalizePiggyBank(snapshot.id, snapshot.data()),
          movement,
        ),
        updatedAt: serverTimestamp(),
      });

      if (expense && expenseReference) {
        transaction.set(expenseReference, {
          ...expense,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    });
  }
}
