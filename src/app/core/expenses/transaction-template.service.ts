import { Injectable, NgZone, inject } from '@angular/core';
import { doc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore';
import { Observable } from 'rxjs';

import { firestore } from '../firebase/firebase.client';
import { LocalDataService } from '../local/local-data.service';
import { isLocalUserId } from '../local/local-user';
import {
  TransactionTemplate,
  normalizeTransactionTemplates,
} from './transaction-template.model';

/**
 * The transactions a user pinned for quick entry. They are few and always read together, so
 * they live in one settings document, or in local storage for a guest.
 */
@Injectable({ providedIn: 'root' })
export class TransactionTemplateService {
  private readonly zone = inject(NgZone);
  private readonly localData = inject(LocalDataService);

  watchTemplates(userId: string): Observable<TransactionTemplate[]> {
    if (isLocalUserId(userId)) {
      return this.localData.select((data) => data.templates);
    }

    const templatesReference = doc(
      firestore,
      `users/${userId}/settings/transaction-templates`,
    );

    return new Observable<TransactionTemplate[]>((subscriber) =>
      onSnapshot(
        templatesReference,
        (snapshot) =>
          this.zone.run(() =>
            subscriber.next(
              normalizeTransactionTemplates(snapshot.data()?.['templates']),
            ),
          ),
        (error) => this.zone.run(() => subscriber.error(error)),
        () => this.zone.run(() => subscriber.complete()),
      ),
    );
  }

  async saveTemplates(
    userId: string,
    templates: readonly TransactionTemplate[],
  ): Promise<void> {
    const normalized = normalizeTransactionTemplates(templates);

    if (isLocalUserId(userId)) {
      await this.localData.write((data) => ({ ...data, templates: normalized }));
      return;
    }

    await setDoc(doc(firestore, `users/${userId}/settings/transaction-templates`), {
      templates: normalized,
      updatedAt: serverTimestamp(),
    });
  }
}
