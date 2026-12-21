/** Validates that a string is a valid UUID v4 format */
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
export function isValidUUID(value: string | undefined | null): value is string {
  return typeof value === 'string' && UUID_RE.test(value)
}

/**
 * Type-to-confirm check for critical actions (e.g. deleting an account). Ignores
 * surrounding spaces, letter case and a leading "@", so a phone keyboard's
 * auto-capitalisation or typing "@username" doesn't block a correct answer.
 * An empty expected value never matches, so a missing value can't unlock the action.
 */
export function matchesConfirmation(input: string, expected: string): boolean {
  const normalize = (value: string) => value.trim().replace(/^@/, '').toLowerCase()
  const want = normalize(expected)
  return want.length > 0 && normalize(input) === want
}
