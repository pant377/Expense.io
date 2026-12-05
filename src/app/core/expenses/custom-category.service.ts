import { Injectable, NgZone, inject } from '@angular/core';
import { doc, onSnapshot, setDoc, serverTimestamp } from 'firebase/firestore';
import { Observable } from 'rxjs';

import { firestore } from '../firebase/firebase.client';
import { LocalDataService } from '../local/local-data.service';
import { isLocalUserId } from '../local/local-user';

@Injectable({ providedIn: 'root' })
export class CustomCategoryService {
  private readonly zone = inject(NgZone);
  private readonly localData = inject(LocalDataService);

  watchCustomCategories(userId: string): Observable<string[]> {
    if (isLocalUserId(userId)) {
      return this.localData.select((data) => data.settings.customCategories);
    }

    const documentReference = doc(firestore, `users/${userId}/settings/custom-categories`);

    return new Observable<string[]>((subscriber) =>
      onSnapshot(
        documentReference,
        (snapshot) => {
          this.zone.run(() => {
            if (snapshot.exists()) {
              const data = snapshot.data();
              subscriber.next((data['categories'] as string[]) ?? []);
            } else {
              subscriber.next([]);
            }
          });
        },
        (error) => this.zone.run(() => subscriber.error(error)),
        () => this.zone.run(() => subscriber.complete()),
      ),
    );
  }

  async saveCustomCategories(userId: string, categories: string[]): Promise<void> {
    if (isLocalUserId(userId)) {
      await this.localData.write((data) => ({
        ...data,
        settings: { ...data.settings, customCategories: [...categories] },
      }));
      return;
    }

    const documentReference = doc(firestore, `users/${userId}/settings/custom-categories`);
    await setDoc(documentReference, {
      categories,
      updatedAt: serverTimestamp(),
    });
  }
}
