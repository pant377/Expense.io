import { Injectable, NgZone, inject } from '@angular/core';
import {
  doc,
  deleteField,
  onSnapshot,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import { Observable, map } from 'rxjs';

import { firestore } from '../firebase/firebase.client';
import { LocalDataService } from '../local/local-data.service';
import { isLocalUserId } from '../local/local-user';
import {
  EMPTY_SPENDING_LIMITS,
  SpendingLimits,
  normalizeSpendingLimits,
} from './spending-limit.model';

@Injectable({ providedIn: 'root' })
export class SpendingLimitService {
  private readonly zone = inject(NgZone);
  private readonly localData = inject(LocalDataService);

  watchLimits(userId: string): Observable<SpendingLimits> {
    if (isLocalUserId(userId)) {
      return this.localData
        .select((data) => data.settings.spendingLimits)
        .pipe(map((limits) => limits ?? { ...EMPTY_SPENDING_LIMITS }));
    }

    const limitsReference = doc(
      firestore,
      `users/${userId}/settings/spending-limits`,
    );

    return new Observable<SpendingLimits>((subscriber) =>
      onSnapshot(
        limitsReference,
        (snapshot) =>
          this.zone.run(() =>
            subscriber.next(
              snapshot.exists()
                ? normalizeSpendingLimits(snapshot.data())
                : { ...EMPTY_SPENDING_LIMITS },
            ),
          ),
        (error) => this.zone.run(() => subscriber.error(error)),
        () => this.zone.run(() => subscriber.complete()),
      ),
    );
  }

  async saveLimits(userId: string, limits: SpendingLimits): Promise<void> {
    if (isLocalUserId(userId)) {
      await this.localData.write((data) => ({
        ...data,
        settings: { ...data.settings, spendingLimits: { ...limits } },
      }));
      return;
    }

    const limitsReference = doc(
      firestore,
      `users/${userId}/settings/spending-limits`,
    );

    await setDoc(limitsReference, {
      ...limits,
      emailAlertsEnabled: deleteField(),
      alertThresholds: deleteField(),
      alertState: deleteField(),
      updatedAt: serverTimestamp(),
    }, { merge: true });
  }
}
