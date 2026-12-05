import { Injectable, NgZone, inject } from '@angular/core';
import {
  deleteDoc,
  doc,
  onSnapshot,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import { Observable, map } from 'rxjs';

import { firestore } from '../firebase/firebase.client';
import { LocalDataService } from '../local/local-data.service';
import { isLocalUserId } from '../local/local-user';
import {
  BalanceBaseline,
  EMPTY_BALANCE_BASELINE,
  normalizeBalanceBaseline,
} from './balance-baseline.model';

@Injectable({ providedIn: 'root' })
export class BalanceBaselineService {
  private readonly zone = inject(NgZone);
  private readonly localData = inject(LocalDataService);

  watchBaseline(userId: string): Observable<BalanceBaseline> {
    if (isLocalUserId(userId)) {
      return this.localData
        .select((data) => data.settings.balanceBaseline)
        .pipe(map((baseline) => baseline ?? { ...EMPTY_BALANCE_BASELINE }));
    }

    const baselineReference = doc(
      firestore,
      `users/${userId}/settings/balance-baseline`,
    );

    return new Observable<BalanceBaseline>((subscriber) =>
      onSnapshot(
        baselineReference,
        (snapshot) =>
          this.zone.run(() =>
            subscriber.next(
              snapshot.exists()
                ? normalizeBalanceBaseline(snapshot.data())
                : { ...EMPTY_BALANCE_BASELINE },
            ),
          ),
        (error) => this.zone.run(() => subscriber.error(error)),
        () => this.zone.run(() => subscriber.complete()),
      ),
    );
  }

  async saveBaseline(
    userId: string,
    baseline: BalanceBaseline,
  ): Promise<void> {
    if (isLocalUserId(userId)) {
      await this.saveLocalBaseline({
        ...baseline,
        institution: baseline.institution ?? null,
      });
      return;
    }

    const baselineReference = doc(
      firestore,
      `users/${userId}/settings/balance-baseline`,
    );

    await setDoc(
      baselineReference,
      {
        ...baseline,
        institution: baseline.institution ?? null,
        updatedAt: serverTimestamp(),
      },
      { merge: true },
    );
  }

  async clearBaseline(userId: string): Promise<void> {
    if (isLocalUserId(userId)) {
      await this.saveLocalBaseline(null);
      return;
    }

    await deleteDoc(doc(firestore, `users/${userId}/settings/balance-baseline`));
  }

  private saveLocalBaseline(balanceBaseline: BalanceBaseline | null): Promise<void> {
    return this.localData.write((data) => ({
      ...data,
      settings: { ...data.settings, balanceBaseline },
    }));
  }
}
