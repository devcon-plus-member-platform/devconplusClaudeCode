/** The Firebase Admin SDK error code (e.g. 'auth/user-not-found'), if the error has one. */
export function firebaseErrorCode(err: unknown): string | undefined {
  if (typeof err !== 'object' || err === null) return undefined;
  const code = (err as { code?: unknown }).code;
  return typeof code === 'string' ? code : undefined;
}

/** True when Firebase reports that the user does not exist (already deleted, or never created). */
export function isFirebaseUserNotFound(err: unknown): boolean {
  return firebaseErrorCode(err) === 'auth/user-not-found';
}
