/**
 * Stands in for a Firebase uid while the app is used without an account. Every data service
 * checks for it and reads or writes the browser's local storage instead of Firestore.
 */
export const LOCAL_USER_ID = 'local-guest';

export function isLocalUserId(userId: string): boolean {
  return userId === LOCAL_USER_ID;
}

const ID_ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

/** A random 20-character id in the same shape as a Firestore auto-id. */
export function newLocalId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(20));

  return Array.from(bytes, (byte) => ID_ALPHABET[byte % ID_ALPHABET.length]).join('');
}
