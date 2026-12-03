/** Up to two initials for an avatar, taken from the display name or the email address. */
export function userInitials(
  displayName: string | null | undefined,
  email: string | null | undefined,
): string {
  const words = (displayName ?? '').trim().split(/\s+/u).filter(Boolean);
  const letters = words.length
    ? [words[0], words.length > 1 ? words[words.length - 1] : '']
    : [(email ?? '').trim()];

  return letters
    .map((word) => [...word][0] ?? '')
    .join('')
    .toLocaleUpperCase();
}
