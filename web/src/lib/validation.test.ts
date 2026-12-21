import { describe, expect, it } from 'vitest'
import { isValidUUID, matchesConfirmation, UUID_RE } from './validation'

describe('isValidUUID', () => {
  it('accepts valid v4 UUIDs', () => {
    expect(isValidUUID('550e8400-e29b-41d4-a716-446655440000')).toBe(true)
    expect(isValidUUID('6ba7b810-9dad-41d2-80b4-00c04fd430c8')).toBe(true)
  })

  it('rejects invalid formats', () => {
    expect(isValidUUID('not-a-uuid')).toBe(false)
    expect(isValidUUID('550e8400-e29b-31d4-a716-446655440000')).toBe(false)
    expect(isValidUUID('')).toBe(false)
  })

  it('rejects null and undefined', () => {
    expect(isValidUUID(null)).toBe(false)
    expect(isValidUUID(undefined)).toBe(false)
  })
})

describe('UUID_RE', () => {
  it('is case insensitive', () => {
    expect(UUID_RE.test('550E8400-E29B-41D4-A716-446655440000')).toBe(true)
  })
})

describe('matchesConfirmation', () => {
  it('matches the exact value', () => {
    expect(matchesConfirmation('juan_dc', 'juan_dc')).toBe(true)
  })

  it('ignores case, surrounding spaces and a leading @', () => {
    expect(matchesConfirmation('  Juan_DC ', 'juan_dc')).toBe(true)
    expect(matchesConfirmation('@juan_dc', 'juan_dc')).toBe(true)
  })

  it('rejects partial or different values', () => {
    expect(matchesConfirmation('', 'juan_dc')).toBe(false)
    expect(matchesConfirmation('juan', 'juan_dc')).toBe(false)
    expect(matchesConfirmation('juan_dc2', 'juan_dc')).toBe(false)
  })

  it('never matches an empty expected value', () => {
    expect(matchesConfirmation('', '')).toBe(false)
    expect(matchesConfirmation('@', '  ')).toBe(false)
  })
})
