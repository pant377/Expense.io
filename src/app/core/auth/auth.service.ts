import { Injectable, NgZone, inject } from '@angular/core';
import { FirebaseAuthentication } from '@capacitor-firebase/authentication';
import { Capacitor } from '@capacitor/core';
import {
  AuthCredential,
  EmailAuthProvider,
  GoogleAuthProvider,
  User,
  createUserWithEmailAndPassword,
  deleteUser,
  onAuthStateChanged,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithCredential,
  signInWithPopup,
  signOut,
  updateProfile,
} from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import {
  BehaviorSubject,
  Observable,
  combineLatest,
  distinctUntilChanged,
  map,
  shareReplay,
} from 'rxjs';

import { firebaseAuth, firestore } from '../firebase/firebase.client';
import { LOCAL_USER_ID } from '../local/local-user';

/**
 * Who is using the app: a signed-in Firebase account, or a guest whose data stays in this
 * browser. A guest has the fixed local user id, which the data services recognize.
 */
export interface AppUser {
  readonly uid: string;
  readonly displayName: string | null;
  readonly email: string | null;
  readonly isGuest: boolean;
}

const GUEST_USER: AppUser = {
  uid: LOCAL_USER_ID,
  displayName: null,
  email: null,
  isGuest: true,
};
const GUEST_SESSION_STORAGE_KEY = 'expense-io-guest-session';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly zone = inject(NgZone);

  private readonly guestSession$ = new BehaviorSubject<boolean>(readGuestSession());
  private readonly accountUsers = new WeakMap<User, AppUser>();

  private readonly firebaseUser$ = new Observable<User | null>((subscriber) =>
    onAuthStateChanged(
      firebaseAuth,
      (user) => this.zone.run(() => subscriber.next(user)),
      (error) => this.zone.run(() => subscriber.error(error)),
      () => this.zone.run(() => subscriber.complete()),
    ),
  );

  /** The signed-in account, or the guest while the app is used without one. */
  readonly user$: Observable<AppUser | null> = combineLatest([
    this.firebaseUser$,
    this.guestSession$,
  ]).pipe(
    map(([user, guestSession]) => this.resolveUser(user, guestSession)),
    distinctUntilChanged(),
    shareReplay({ bufferSize: 1, refCount: false }),
  );

  get currentUser(): AppUser | null {
    return this.resolveUser(firebaseAuth.currentUser, this.guestSession$.getValue());
  }

  /** Starts using the app without an account. Its data is kept in this browser only. */
  startGuestSession(): void {
    this.setGuestSession(true);
  }

  /** Leaves guest mode. Whatever was saved in this browser stays there. */
  endGuestSession(): void {
    this.setGuestSession(false);
  }

  async register(displayName: string, email: string, password: string): Promise<void> {
    const credential = await createUserWithEmailAndPassword(firebaseAuth, email, password);
    const normalizedName = displayName.trim();

    await updateProfile(credential.user, { displayName: normalizedName });
    await setDoc(doc(firestore, `users/${credential.user.uid}`), {
      displayName: normalizedName,
      email: credential.user.email ?? email,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    this.endGuestSession();
  }

  async login(email: string, password: string): Promise<void> {
    await signInWithEmailAndPassword(firebaseAuth, email, password);
    this.endGuestSession();
  }

  async requestPasswordReset(email: string): Promise<void> {
    await sendPasswordResetEmail(firebaseAuth, email);
  }

  async loginWithGoogle(): Promise<void> {
    const credential = this.usesNativeGoogleSignIn()
      ? await signInWithCredential(
          firebaseAuth,
          await this.createNativeGoogleCredential(),
        )
      : await signInWithPopup(firebaseAuth, new GoogleAuthProvider());

    await credential.user.getIdToken();
    this.endGuestSession();

    void this.syncGoogleProfile(credential.user);
  }

  async logout(): Promise<void> {
    this.endGuestSession();

    if (!firebaseAuth.currentUser) {
      return;
    }

    if (this.usesNativeGoogleSignIn()) {
      try {
        await FirebaseAuthentication.signOut();
      } catch {
        // The web Firebase session still needs to be cleared if native sign-out fails.
      }
    }

    await signOut(firebaseAuth);
  }

  usesPasswordProvider(): boolean {
    const providers = firebaseAuth.currentUser?.providerData ?? [];
    const usesGoogle = providers.some(
      (provider) => provider.providerId === GoogleAuthProvider.PROVIDER_ID,
    );

    return (
      !usesGoogle &&
      providers.some(
        (provider) => provider.providerId === EmailAuthProvider.PROVIDER_ID,
      )
    );
  }

  async reauthenticateCurrentUser(password = ''): Promise<void> {
    const user = firebaseAuth.currentUser;

    if (!user) {
      throw { code: 'auth/user-not-found' };
    }

    const usesGoogle = user.providerData.some(
      (provider) => provider.providerId === GoogleAuthProvider.PROVIDER_ID,
    );

    if (usesGoogle) {
      if (this.usesNativeGoogleSignIn()) {
        await reauthenticateWithCredential(
          user,
          await this.createNativeGoogleCredential(),
        );
      } else {
        await reauthenticateWithPopup(user, new GoogleAuthProvider());
      }
      return;
    }

    if (user.email && this.usesPasswordProvider()) {
      await reauthenticateWithCredential(
        user,
        EmailAuthProvider.credential(user.email, password),
      );
      return;
    }

    throw { code: 'auth/requires-recent-login' };
  }

  async deleteCurrentUser(): Promise<void> {
    const user = firebaseAuth.currentUser;

    if (!user) {
      return;
    }

    await deleteUser(user);
  }

  private resolveUser(user: User | null, guestSession: boolean): AppUser | null {
    if (!user) {
      return guestSession ? GUEST_USER : null;
    }

    let accountUser = this.accountUsers.get(user);

    if (!accountUser) {
      // Reads through to the Firebase user, whose name is filled in after registration.
      accountUser = {
        uid: user.uid,
        get displayName() {
          return user.displayName;
        },
        get email() {
          return user.email;
        },
        isGuest: false,
      };
      this.accountUsers.set(user, accountUser);
    }

    return accountUser;
  }

  private setGuestSession(active: boolean): void {
    try {
      if (active) {
        window.localStorage.setItem(GUEST_SESSION_STORAGE_KEY, '1');
      } else {
        window.localStorage.removeItem(GUEST_SESSION_STORAGE_KEY);
      }
    } catch {
      // Without storage the choice lasts until the page is reloaded.
    }

    if (this.guestSession$.getValue() !== active) {
      this.guestSession$.next(active);
    }
  }

  private async syncGoogleProfile(user: User): Promise<void> {
    try {
      const profileReference = doc(firestore, `users/${user.uid}`);
      const profile = await getDoc(profileReference);

      await setDoc(
        profileReference,
        {
          displayName: user.displayName ?? 'Expense.io user',
          email: user.email ?? '',
          ...(profile.exists() ? {} : { createdAt: serverTimestamp() }),
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );
    } catch {
      // Profile synchronization is secondary and must not block a successful sign-in.
    }
  }

  private usesNativeGoogleSignIn(): boolean {
    return Capacitor.getPlatform() === 'android';
  }

  private async createNativeGoogleCredential(): Promise<AuthCredential> {
    const result = await FirebaseAuthentication.signInWithGoogle();
    const idToken = result.credential?.idToken;

    if (!idToken) {
      throw { code: 'auth/invalid-credential' };
    }

    return GoogleAuthProvider.credential(
      idToken,
      result.credential?.accessToken,
    );
  }
}

function readGuestSession(): boolean {
  try {
    return window.localStorage.getItem(GUEST_SESSION_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}
