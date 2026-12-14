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
  private readonly legacyAlertCleanupStarted = new Set<string>();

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
        (snapshot) => {
          const data = snapshot.exists() ? snapshot.data() : null;

          if (data && hasLegacyAlertSettings(data)) {
            this.clearLegacyAlertSettings(userId, limitsReference);
          }

          this.zone.run(() =>
            subscriber.next(
              data
                ? normalizeSpendingLimits(data)
                : { ...EMPTY_SPENDING_LIMITS },
            ),
          );
        },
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

  private clearLegacyAlertSettings(
    userId: string,
    limitsReference: ReturnType<typeof doc>,
  ): void {
    if (this.legacyAlertCleanupStarted.has(userId)) {
      return;
    }

    this.legacyAlertCleanupStarted.add(userId);
    void setDoc(
      limitsReference,
      {
        emailAlertsEnabled: deleteField(),
        alertThresholds: deleteField(),
        alertState: deleteField(),
        updatedAt: serverTimestamp(),
      },
      { merge: true },
    ).catch(() => this.legacyAlertCleanupStarted.delete(userId));
  }
}

function hasLegacyAlertSettings(data: Record<string, unknown>): boolean {
  return ['emailAlertsEnabled', 'alertThresholds', 'alertState'].some((key) =>
    Object.prototype.hasOwnProperty.call(data, key),
  );
}
