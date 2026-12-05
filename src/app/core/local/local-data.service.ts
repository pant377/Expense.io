import { Injectable, NgZone, inject } from '@angular/core';
import { BehaviorSubject, Observable, distinctUntilChanged, map } from 'rxjs';

import {
  BackupData,
  emptyBackupData,
  isBackupDataEmpty,
  parseBackupData,
} from '../backup/backup.model';

const STORAGE_KEY = 'expense-io-local-data';
const UNREADABLE_COPY_KEY = 'expense-io-local-data-unreadable';

/**
 * Holds everything a user without an account owns, in this browser's local storage. The data
 * services delegate to it when they are given the local user id, so the rest of the app works
 * the same with or without an account.
 *
 * The stored value is the backup format, which makes exporting it, importing into it and
 * moving it into an account the same operation as for an account's data.
 */
@Injectable({ providedIn: 'root' })
export class LocalDataService {
  private readonly zone = inject(NgZone);
  private readonly state$ = new BehaviorSubject<BackupData>(this.load());

  constructor() {
    // Another tab of the app changed the data.
    window.addEventListener('storage', (event) => {
      if (event.key === STORAGE_KEY || event.key === null) {
        this.zone.run(() => this.state$.next(this.load()));
      }
    });
  }

  /** Emits one part of the data, and again only when that part is replaced. */
  select<T>(project: (data: BackupData) => T): Observable<T> {
    return this.state$.pipe(map(project), distinctUntilChanged());
  }

  snapshot(): BackupData {
    return this.state$.getValue();
  }

  hasData(): boolean {
    return !isBackupDataEmpty(this.snapshot());
  }

  /**
   * Applies a change and saves it. Return the same object to change nothing.
   *
   * The change runs in a later microtask, never while the previous value is still being
   * delivered, so a subscriber that reacts to the data by writing again cannot interleave
   * the two emissions.
   */
  async write(change: (data: BackupData) => BackupData): Promise<void> {
    await Promise.resolve();

    const current = this.snapshot();
    const next = change(current);

    if (next !== current) {
      this.save(next);
    }
  }

  async clear(): Promise<void> {
    await Promise.resolve();

    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Storage is unavailable, so nothing was kept in the first place.
    }

    this.state$.next(emptyBackupData());
  }

  private save(data: BackupData): void {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch {
      // Storage is full or blocked. The shared error messages explain it to the user.
      throw { code: 'local/storage-failed' };
    }

    this.state$.next(data);
  }

  private load(): BackupData {
    let stored: string | null;

    try {
      stored = window.localStorage.getItem(STORAGE_KEY);
    } catch {
      return emptyBackupData();
    }

    if (!stored) {
      return emptyBackupData();
    }

    try {
      return parseBackupData(JSON.parse(stored)).data;
    } catch {
      // Keep what could not be read, so the next save does not silently destroy it.
      try {
        window.localStorage.setItem(UNREADABLE_COPY_KEY, stored);
      } catch {
        // Nothing more can be done without storage space.
      }

      return emptyBackupData();
    }
  }
}
