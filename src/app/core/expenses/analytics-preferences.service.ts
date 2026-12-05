import { Injectable, NgZone, inject } from '@angular/core';
import {
  doc,
  onSnapshot,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import { Observable, map } from 'rxjs';

import { firestore } from '../firebase/firebase.client';
import { LocalDataService } from '../local/local-data.service';
import { isLocalUserId } from '../local/local-user';
import { AnalyticsFilters, normalizeAnalyticsFilters } from './expense-analytics';

@Injectable({ providedIn: 'root' })
export class AnalyticsPreferencesService {
  private readonly zone = inject(NgZone);
  private readonly localData = inject(LocalDataService);

  watchPreferences(
    userId: string,
    defaults: AnalyticsFilters,
  ): Observable<AnalyticsFilters> {
    if (isLocalUserId(userId)) {
      return this.localData
        .select((data) => data.settings.analyticsPreferences)
        .pipe(map((filters) => filters ?? defaults));
    }

    const preferencesReference = doc(
      firestore,
      `users/${userId}/settings/analytics-preferences`,
    );

    return new Observable<AnalyticsFilters>((subscriber) =>
      onSnapshot(
        preferencesReference,
        (snapshot) =>
          this.zone.run(() =>
            subscriber.next(
              snapshot.exists()
                ? normalizeAnalyticsFilters(snapshot.data(), defaults)
                : defaults,
            ),
          ),
        (error) => this.zone.run(() => subscriber.error(error)),
        () => this.zone.run(() => subscriber.complete()),
      ),
    );
  }

  async savePreferences(
    userId: string,
    filters: AnalyticsFilters,
  ): Promise<void> {
    const preferences: AnalyticsFilters = {
      mode: filters.mode,
      year: filters.year,
      month: filters.month,
      category: filters.category,
      transactionType: filters.transactionType,
    };

    if (isLocalUserId(userId)) {
      await this.localData.write((data) => ({
        ...data,
        settings: { ...data.settings, analyticsPreferences: preferences },
      }));
      return;
    }

    const preferencesReference = doc(
      firestore,
      `users/${userId}/settings/analytics-preferences`,
    );

    await setDoc(
      preferencesReference,
      { ...preferences, updatedAt: serverTimestamp() },
      { merge: true },
    );
  }
}
