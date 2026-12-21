// Rules for the Revoke Approval action on the registrants screen.
//
// The server is the real gate (POST /api/registrations/:id/revoke is limited to
// HQ Admins and Super Admins, and refuses checked-in registrations). These
// helpers only decide what the screen offers, so nobody sees a button that the
// server would refuse.

/** Roles that may revoke an approval. Keep in sync with `@Roles('hq_admin')` on the server route. */
export const REVOKE_APPROVAL_ROLES: readonly string[] = ['hq_admin', 'super_admin']

export function isRevokeApprovalRole(role: string | null | undefined): boolean {
  return !!role && REVOKE_APPROVAL_ROLES.includes(role)
}

/** True when `role` may revoke this registration's approval right now. */
export function canRevokeApproval(
  role: string | null | undefined,
  registration: { status: string; checked_in?: boolean | null },
): boolean {
  return (
    isRevokeApprovalRole(role) &&
    registration.status === 'approved' &&
    !registration.checked_in
  )
}

/**
 * Toast shown after a successful revoke. `warning` means the member was told
 * nothing (no in-app notice and no email), so the admin should reach out.
 */
export function revokeToast(
  memberName: string,
  result: { notifiedInApp: boolean; emailed: boolean },
): { kind: 'success' | 'warning'; message: string } {
  if (result.notifiedInApp && result.emailed) {
    return { kind: 'success', message: `Approval revoked. ${memberName} was notified in the app and by email.` }
  }
  if (result.notifiedInApp) {
    return { kind: 'success', message: `Approval revoked. ${memberName} was notified in the app, but the email couldn't be sent.` }
  }
  if (result.emailed) {
    return { kind: 'success', message: `Approval revoked. ${memberName} was emailed about it.` }
  }
  return {
    kind: 'warning',
    message: `Approval revoked, but we couldn't notify ${memberName}. Please let them know directly.`,
  }
}
