import { describe, expect, it } from 'vitest'
import type { UserRole } from '@devcon-plus/supabase'
import { adminDeleteNotice, canAdminDeleteUser, canDeleteOwnAccount, deletionConfirmTarget } from './accountDeletion'

const person = (id: string, role: UserRole) => ({ id, role })

describe('canDeleteOwnAccount', () => {
  it.each(['member', 'chapter_officer', 'hq_admin'] as const)('allows a %s', (role) => {
    expect(canDeleteOwnAccount(role)).toBe(true)
  })

  it('does not allow a super admin', () => {
    expect(canDeleteOwnAccount('super_admin')).toBe(false)
  })

  it('only refuses a known super admin (the server checks the real role)', () => {
    expect(canDeleteOwnAccount(null)).toBe(true)
    expect(canDeleteOwnAccount(undefined)).toBe(true)
  })
})

describe('canAdminDeleteUser', () => {
  const hqAdmin = person('hq-1', 'hq_admin')
  const superAdmin = person('super-1', 'super_admin')

  it.each(['member', 'chapter_officer', 'hq_admin'] as const)('lets an HQ Admin delete a %s', (role) => {
    expect(canAdminDeleteUser(hqAdmin, person('target', role))).toBe(true)
  })

  it('does not let an HQ Admin delete a super admin', () => {
    expect(canAdminDeleteUser(hqAdmin, person('target', 'super_admin'))).toBe(false)
  })

  it('lets a super admin delete another super admin', () => {
    expect(canAdminDeleteUser(superAdmin, person('target', 'super_admin'))).toBe(true)
  })

  it('never offers deleting your own account here', () => {
    expect(canAdminDeleteUser(hqAdmin, hqAdmin)).toBe(false)
    expect(canAdminDeleteUser(superAdmin, superAdmin)).toBe(false)
  })

  it.each(['member', 'chapter_officer'] as const)('does not let a %s delete anyone', (role) => {
    expect(canAdminDeleteUser(person('actor', role), person('target', 'member'))).toBe(false)
  })

  it('does not allow anything without a signed-in admin', () => {
    expect(canAdminDeleteUser(null, person('target', 'member'))).toBe(false)
  })
})

describe('adminDeleteNotice', () => {
  it('confirms the deletion when the sign-in was removed too', () => {
    expect(adminDeleteNotice('Juan Dela Cruz', { signInRemoved: true })).toEqual({
      kind: 'success',
      message: "Juan Dela Cruz's account was deleted.",
    })
  })

  it('warns when the sign-in could not be removed', () => {
    const notice = adminDeleteNotice('Juan Dela Cruz', { signInRemoved: false })
    expect(notice.kind).toBe('warning')
    expect(notice.message).toContain("Juan Dela Cruz's account was deleted.")
    expect(notice.message).toContain('dev team')
  })
})

describe('deletionConfirmTarget', () => {
  it('uses the username when there is one', () => {
    expect(deletionConfirmTarget({ username: 'juan_dc', email: 'juan@example.com' })).toEqual({
      value: 'juan_dc',
      field: 'username',
    })
  })

  it('falls back to the email when the username is missing or blank', () => {
    const expected = { value: 'juan@example.com', field: 'email' }
    expect(deletionConfirmTarget({ username: null, email: 'juan@example.com' })).toEqual(expected)
    expect(deletionConfirmTarget({ username: '  ', email: 'juan@example.com' })).toEqual(expected)
  })
})
