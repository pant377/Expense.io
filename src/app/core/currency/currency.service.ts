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
import { LOCAL_USER_ID, isLocalUserId } from '../local/local-user';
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

interface LocalExchangeRates {
  rates: Record<string, number>;
  updatedAtMillis: number;
}

const REQUEST_TIMEOUT_MS = 15_000;
const LOCAL_RATES_STORAGE_KEY = 'expense-io-local-exchange-rates';

@Injectable({ providedIn: 'root' })
export class CurrencyService {
  private readonly zone = inject(NgZone);
  private readonly rates$ = new BehaviorSubject<Record<string, number>>({
    ...DEFAULT_EXCHANGE_RATES,
  });
  /** When this session last tried to refresh each account's rates. */
  private readonly lastRefreshAttempts = new Map<string, number>();
  /** Accounts whose rates are not refreshed or saved for now. */
  private readonly pausedAccounts = new Set<string>();

  /**
   * Watches the user's saved exchange rates and refreshes them when they are missing or more
   * than a day old.
   */
  watchAndSyncRates(userId: string): Observable<Record<string, number>> {
    if (isLocalUserId(userId)) {
      return this.watchAndSyncLocalRates();
    }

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
              !this.pausedAccounts.has(userId) &&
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
   * Stops refreshing and saving an account's rates. Deleting the account's data removes the
   * saved rates, which would otherwise look like rates that were never fetched and be saved
   * again under the account that is going away.
   */
  pauseRatesSync(userId: string): void {
    this.pausedAccounts.add(userId);
  }

  resumeRatesSync(userId: string): void {
    this.pausedAccounts.delete(userId);
  }

  /** Forgets the rates kept in this browser for use without an account. */
  clearLocalRates(): void {
    try {
      window.localStorage.removeItem(LOCAL_RATES_STORAGE_KEY);
    } catch {
      // Nothing was stored.
    }
  }

  /**
   * The same watch-and-refresh cycle for someone without an account: the rates are kept in
   * local storage, and the same guard limits how often they are fetched.
   */
  private watchAndSyncLocalRates(): Observable<Record<string, number>> {
    return new Observable<Record<string, number>>((subscriber) => {
      const saved = readLocalRates();

      if (saved) {
        this.rates$.next(saved.rates);
      }

      subscriber.next(saved?.rates ?? { ...DEFAULT_EXCHANGE_RATES });

      if (
        shouldRefreshExchangeRates(
          saved?.updatedAtMillis ?? null,
          this.lastRefreshAttempts.get(LOCAL_USER_ID) ?? null,
        )
      ) {
        // Recorded before the request, as for an account, so a failure is not retried at once.
        this.lastRefreshAttempts.set(LOCAL_USER_ID, Date.now());

        void this.fetchRates()
          .then((rates) => {
            writeLocalRates({ rates, updatedAtMillis: Date.now() });
            this.zone.run(() => {
              this.rates$.next(rates);

              if (!subscriber.closed) {
                subscriber.next(rates);
              }
            });
          })
          .catch((error: unknown) => warnRefreshFailed(error));
      }
    });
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
      const rates = await this.fetchRates();

      if (this.pausedAccounts.has(userId)) {
        // The sync was paused while the request was on its way.
        return;
      }

      await setDoc(doc(firestore, `users/${userId}/settings/exchange-rates`), {
        rates,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      warnRefreshFailed(error);
    }
  }

  private async fetchRates(): Promise<Record<string, number>> {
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

    return rates;
  }
}

function warnRefreshFailed(error: unknown): void {
  console.warn(
    'Could not refresh exchange rates; keeping the saved or default values.',
    error,
  );
}

function readLocalRates(): LocalExchangeRates | null {
  try {
    const stored: unknown = JSON.parse(
      window.localStorage.getItem(LOCAL_RATES_STORAGE_KEY) ?? 'null',
    );

    if (typeof stored !== 'object' || stored === null) {
      return null;
    }

    const { rates, updatedAtMillis } = stored as Record<string, unknown>;

    if (
      typeof rates !== 'object' ||
      rates === null ||
      typeof updatedAtMillis !== 'number'
    ) {
      return null;
    }

    const usableRates: Record<string, number> = { ...DEFAULT_EXCHANGE_RATES };

    for (const [currency, rate] of Object.entries(rates)) {
      if (
        currency in DEFAULT_EXCHANGE_RATES &&
        typeof rate === 'number' &&
        Number.isFinite(rate) &&
        rate > 0
      ) {
        usableRates[currency] = rate;
      }
    }

    return { rates: usableRates, updatedAtMillis };
  } catch {
    return null;
  }
}

function writeLocalRates(rates: LocalExchangeRates): void {
  try {
    window.localStorage.setItem(LOCAL_RATES_STORAGE_KEY, JSON.stringify(rates));
  } catch {
    // The rates stay in memory for this session and are fetched again next time.
  }
}
