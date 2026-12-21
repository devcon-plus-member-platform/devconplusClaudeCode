import { describe, expect, it } from 'vitest'
import { canRevokeApproval, isRevokeApprovalRole, revokeToast } from './registrantActions'

const approved = { status: 'approved', checked_in: false }

describe('canRevokeApproval', () => {
  it.each(['hq_admin', 'super_admin'])('lets a %s revoke an approved, not-checked-in registration', (role) => {
    expect(canRevokeApproval(role, approved)).toBe(true)
  })

  it.each(['member', 'chapter_officer', '', null, undefined])('hides the action from role %s', (role) => {
    expect(canRevokeApproval(role, approved)).toBe(false)
  })

  it('hides the action once the member has checked in', () => {
    expect(canRevokeApproval('hq_admin', { status: 'approved', checked_in: true })).toBe(false)
  })

  it.each(['pending', 'rejected', 'cancelled'])('hides the action for a %s registration', (status) => {
    expect(canRevokeApproval('hq_admin', { status, checked_in: false })).toBe(false)
  })

  it('treats a missing checked_in flag as not checked in', () => {
    expect(canRevokeApproval('super_admin', { status: 'approved' })).toBe(true)
  })
})

describe('isRevokeApprovalRole', () => {
  it('matches only HQ Admins and Super Admins', () => {
    expect(isRevokeApprovalRole('hq_admin')).toBe(true)
    expect(isRevokeApprovalRole('super_admin')).toBe(true)
    expect(isRevokeApprovalRole('chapter_officer')).toBe(false)
  })
})

describe('revokeToast', () => {
  it('confirms both channels when the member was notified in the app and by email', () => {
    expect(revokeToast('Juan', { notifiedInApp: true, emailed: true })).toEqual({
      kind: 'success',
      message: 'Approval revoked. Juan was notified in the app and by email.',
    })
  })

  it('still succeeds when only the in-app notice went through', () => {
    const t = revokeToast('Juan', { notifiedInApp: true, emailed: false })
    expect(t.kind).toBe('success')
    expect(t.message).toContain('notified in the app')
    expect(t.message).toContain("email couldn't be sent")
  })

  it('still succeeds when only the email went through', () => {
    expect(revokeToast('Juan', { notifiedInApp: false, emailed: true })).toEqual({
      kind: 'success',
      message: 'Approval revoked. Juan was emailed about it.',
    })
  })

  it('warns the admin to reach out when the member was told nothing', () => {
    const t = revokeToast('Juan', { notifiedInApp: false, emailed: false })
    expect(t.kind).toBe('warning')
    expect(t.message).toContain('let them know directly')
  })
})
