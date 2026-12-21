import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Profile } from '@devcon-plus/supabase'

// Every module the store touches is mocked, so no Firebase or network is used.
const mocks = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  firebaseSignOut: vi.fn(),
  supabaseSignOut: vi.fn(),
  setBridgeToken: vi.fn(),
}))

vi.mock('firebase/auth', () => ({
  EmailAuthProvider: { credential: vi.fn() },
  GoogleAuthProvider: vi.fn(),
  getIdToken: vi.fn(),
  onAuthStateChanged: vi.fn(),
  onIdTokenChanged: vi.fn(),
  reauthenticateWithCredential: vi.fn(),
  signInWithCustomToken: vi.fn(),
  signInWithPopup: vi.fn(),
  updateEmail: vi.fn(),
  updatePassword: vi.fn(),
}))
vi.mock('../lib/firebase', () => ({ firebaseAuth: { signOut: mocks.firebaseSignOut } }))
vi.mock('../lib/supabase', () => ({
  supabase: { auth: { signOut: mocks.supabaseSignOut } },
  setBridgeToken: mocks.setBridgeToken,
}))
vi.mock('../lib/authBridge', () => ({
  emailSigninViaBridge: vi.fn(),
  exchangeFirebaseToken: vi.fn(),
  refreshViaBridge: vi.fn(),
  setupSupabaseSession: vi.fn(),
}))
vi.mock('../lib/api', () => ({ apiFetch: mocks.apiFetch, publicFetch: vi.fn() }))

import { useAuthStore } from './useAuthStore'

const member = { id: 'profile-1', full_name: 'Juan Dela Cruz', role: 'member' } as Profile

describe('useAuthStore.deleteAccount', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.apiFetch.mockResolvedValue({ signInRemoved: true })
    mocks.firebaseSignOut.mockResolvedValue(undefined)
    mocks.supabaseSignOut.mockResolvedValue({ error: null })
    useAuthStore.setState({ user: member, initials: 'JD' })
  })

  it('deletes the account on the server, then signs out of Firebase and clears the session', async () => {
    await useAuthStore.getState().deleteAccount()

    expect(mocks.apiFetch).toHaveBeenCalledWith('/api/users/me', { method: 'DELETE' })
    expect(mocks.firebaseSignOut).toHaveBeenCalled()
    expect(mocks.setBridgeToken).toHaveBeenCalledWith(null)
    expect(useAuthStore.getState().user).toBeNull()

    const deletedAt = mocks.apiFetch.mock.invocationCallOrder[0]
    const signedOutAt = mocks.firebaseSignOut.mock.invocationCallOrder[0]
    expect(deletedAt).toBeLessThan(signedOutAt)
  })

  it('keeps the member signed in and reports the error when the server refuses', async () => {
    mocks.apiFetch.mockRejectedValue(new Error("Super admin accounts can't be deleted here."))

    await expect(useAuthStore.getState().deleteAccount()).rejects.toThrow("can't be deleted here")
    expect(mocks.firebaseSignOut).not.toHaveBeenCalled()
    expect(useAuthStore.getState().user).toEqual(member)
  })

  it('still reports success when signing out fails after the account was deleted', async () => {
    mocks.firebaseSignOut.mockRejectedValue(new Error('network'))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    await expect(useAuthStore.getState().deleteAccount()).resolves.toBeUndefined()
    expect(useAuthStore.getState().user).toBeNull()
    warn.mockRestore()
  })
})
