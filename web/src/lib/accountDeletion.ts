import type { DeleteAccountResult, UserRole } from '@devcon-plus/supabase'

/**
 * Account deletion rules, mirrored from the gateway so the UI only offers what
 * the server allows. The server enforces them regardless
 * (UsersService.deleteOwnAccount / deleteUserAsAdmin).
 */

interface Person {
  id: string
  role: UserRole
}

/**
 * Everyone except a super admin, who is deleted by another super admin from
 * Admin → Users. Only a known super_admin role is refused, so the Privacy page
 * doesn't flicker while the profile clears after a deletion.
 */
export function canDeleteOwnAccount(role: UserRole | null | undefined): boolean {
  return role !== 'super_admin'
}

/**
 * HQ Admins and super admins can delete users, but not their own account (that's
 * done from Privacy & Security), and only a super admin can delete a super admin.
 */
export function canAdminDeleteUser(actor: Person | null | undefined, target: Person): boolean {
  if (!actor) return false
  if (actor.role !== 'hq_admin' && actor.role !== 'super_admin') return false
  if (actor.id === target.id) return false
  return target.role !== 'super_admin' || actor.role === 'super_admin'
}

export const ACCOUNT_DELETED_MESSAGE = 'Your account has been deleted.'

export interface DeletionNotice {
  kind: 'success' | 'warning'
  message: string
}

/** The toast HQ sees after deleting someone's account. */
export function adminDeleteNotice(name: string, result: DeleteAccountResult): DeletionNotice {
  if (result.signInRemoved) {
    return { kind: 'success', message: `${name}'s account was deleted.` }
  }
  return {
    kind: 'warning',
    message: `${name}'s account was deleted. Their sign-in is disabled but couldn't be removed, so please let the dev team know.`,
  }
}

export interface DeletionConfirmTarget {
  /** The exact text to type. */
  value: string
  /** Which field it came from, so the label can say "username" or "email". */
  field: 'username' | 'email'
}

/**
 * What someone types as the last step before deleting an account: the username,
 * or the email for an older account that never set one.
 */
export function deletionConfirmTarget(profile: { username: string | null; email: string }): DeletionConfirmTarget {
  const username = profile.username?.trim()
  return username ? { value: username, field: 'username' } : { value: profile.email.trim(), field: 'email' }
}
