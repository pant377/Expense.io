import { Injectable, NgZone, inject } from '@angular/core';
import {
  Timestamp,
  doc,
  onSnapshot,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import { BehaviorSubject, Observable } from 'rxjs';

import { firestore } from '../firebase/firebase.client';
import {
  DEFAULT_EXCHANGE_RATES,
  EXCHANGE_RATES_URL,
  parseExchangeRates,
  shouldRefreshExchangeRates,
} from './exchange-rates';

export interface ExchangeRatesData {
  rates: Record<string, number>;
  updatedAt: Timestamp | null;
}

const REQUEST_TIMEOUT_MS = 15_000;

@Injectable({ providedIn: 'root' })
export class CurrencyService {
  private readonly zone = inject(NgZone);
  private readonly rates$ = new BehaviorSubject<Record<string, number>>({
    ...DEFAULT_EXCHANGE_RATES,
  });
  /** When this session last tried to refresh each account's rates. */
  private readonly lastRefreshAttempts = new Map<string, number>();

  /**
   * Watches the user's saved exchange rates and refreshes them when they are missing or more
   * than a day old.
   */
  watchAndSyncRates(userId: string): Observable<Record<string, number>> {
    const ratesReference = doc(
      firestore,
      `users/${userId}/settings/exchange-rates`,
    );

    return new Observable<Record<string, number>>((subscriber) =>
      onSnapshot(
        ratesReference,
        (snapshot) =>
          this.zone.run(() => {
            // While a refresh is being saved, `updatedAt` has no server value yet. Estimating
            // it keeps that half-saved document from looking stale and starting another
            // refresh.
            const data = snapshot.data({ serverTimestamps: 'estimate' });
            const savedRates = data?.['rates'] as Record<string, number> | undefined;
            const updatedAt: unknown = data?.['updatedAt'];

            if (savedRates) {
              subscriber.next(savedRates);
              this.rates$.next(savedRates);
            } else {
              subscriber.next({ ...DEFAULT_EXCHANGE_RATES });
            }

            if (
              shouldRefreshExchangeRates(
                updatedAt instanceof Timestamp ? updatedAt.toMillis() : null,
                this.lastRefreshAttempts.get(userId) ?? null,
              )
            ) {
              void this.syncRatesFromApi(userId);
            }
          }),
        (error) => this.zone.run(() => subscriber.error(error)),
        () => this.zone.run(() => subscriber.complete()),
      ),
    );
  }

  /**
   * Retrieve the current cached rates synchronously.
   */
  getCurrentRates(): Record<string, number> {
    return this.rates$.getValue();
  }

  /**
   * Fetches the latest reference rates and saves them for the user. Failures keep the rates
   * that are already saved.
   */
  private async syncRatesFromApi(userId: string): Promise<void> {
    // Recorded before the request so the snapshots caused by the save below, or by a failed
    // attempt, cannot start another refresh straight away.
    this.lastRefreshAttempts.set(userId, Date.now());

    try {
      const response = await fetch(EXCHANGE_RATES_URL, {
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });

      if (!response.ok) {
        throw new Error(`Exchange-rate API returned status ${response.status}`);
      }

      const rates = parseExchangeRates(await response.json(), this.rates$.getValue());

      if (!rates) {
        throw new Error('Exchange-rate API returned no usable rates');
      }

      await setDoc(doc(firestore, `users/${userId}/settings/exchange-rates`), {
        rates,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      console.warn(
        'Could not refresh exchange rates; keeping the saved or default values.',
        error,
      );
    }
  }
}
