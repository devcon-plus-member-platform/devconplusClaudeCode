import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../lib/api', () => ({ apiFetch: vi.fn() }))
vi.mock('../lib/supabase', () => ({ supabase: { channel: vi.fn(), removeChannel: vi.fn() } }))
vi.mock('sonner', () => ({ toast: { info: vi.fn() } }))

import { apiFetch } from '../lib/api'
import { toast } from 'sonner'
import { useNotificationsStore } from './useNotificationsStore'

type Served = unknown[] | Error

/** Answers apiFetch by path: announcements vs. personal notices. */
function serve({ ann = [], mine = [] }: { ann?: Served; mine?: Served }) {
  vi.mocked(apiFetch).mockImplementation((async (path: string) => {
    const value = path.startsWith('/api/announcements') ? ann : mine
    if (value instanceof Error) throw value
    return value
  }) as typeof apiFetch)
}

const announcement = (id: string, created_at: string) => ({
  id, event_id: 'event-a', message: `Announcement ${id}`, created_at,
})

const revokeNotice = (id: string, created_at: string) => ({
  id,
  kind: 'registration_revoked',
  event_id: 'event-r',
  event_title: 'DEVCON Summit',
  event_slug: 'devcon-summit',
  message: 'Your approval for this event was withdrawn.',
  created_at,
})

const TITLES = { 'event-a': 'Code Camp' }
const store = () => useNotificationsStore.getState()

beforeEach(() => {
  vi.mocked(apiFetch).mockReset()
  vi.mocked(toast.info).mockReset()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  store().reset()
})

describe('useNotificationsStore.fetchRecent', () => {
  it('shows a revoke notice even when the member has no approved events', async () => {
    serve({ mine: [revokeNotice('n1', '2026-12-08T02:00:00Z')] })

    await store().fetchRecent([], {})

    expect(apiFetch).toHaveBeenCalledTimes(1)
    expect(apiFetch).toHaveBeenCalledWith('/api/notifications/mine')
    expect(store().notifications).toEqual([
      expect.objectContaining({
        id: 'notice:n1',
        kind: 'registration_revoked',
        event_title: 'DEVCON Summit',
        event_slug: 'devcon-summit',
        read: false,
      }),
    ])
    expect(store().unreadCount).toBe(1)
    expect(store().isLoading).toBe(false)
  })

  it('merges announcements and personal notices, newest first', async () => {
    serve({
      ann: [announcement('a1', '2026-12-08T01:00:00Z'), announcement('a2', '2026-12-08T03:00:00Z')],
      mine: [revokeNotice('n1', '2026-12-08T02:00:00Z')],
    })

    await store().fetchRecent(['event-a'], TITLES)

    expect(store().notifications.map((n) => n.id)).toEqual(['a2', 'notice:n1', 'a1'])
    expect(store().notifications[0]).toMatchObject({ kind: 'announcement', event_title: 'Code Camp', event_slug: null })
  })

  it('keeps showing one source when the other fails', async () => {
    serve({ ann: [announcement('a1', '2026-12-08T01:00:00Z')], mine: [revokeNotice('n1', '2026-12-08T02:00:00Z')] })
    await store().fetchRecent(['event-a'], TITLES)

    // Personal notices endpoint down: announcements refresh, the last notices stay.
    serve({ ann: [announcement('a1', '2026-12-08T01:00:00Z'), announcement('a2', '2026-12-08T03:00:00Z')], mine: new Error('502') })
    await store().fetchRecent(['event-a'], TITLES)
    expect(store().notifications.map((n) => n.id)).toEqual(['a2', 'notice:n1', 'a1'])

    // Both down: nothing changes.
    serve({ ann: new Error('502'), mine: new Error('502') })
    await store().fetchRecent(['event-a'], TITLES)
    expect(store().notifications.map((n) => n.id)).toEqual(['a2', 'notice:n1', 'a1'])
  })

  it('toasts only items that arrive after the first load', async () => {
    serve({ mine: [revokeNotice('n1', '2026-12-08T01:00:00Z')] })
    await store().fetchRecent([], {})
    expect(toast.info).not.toHaveBeenCalled()

    serve({ mine: [revokeNotice('n2', '2026-12-08T02:00:00Z'), revokeNotice('n1', '2026-12-08T01:00:00Z')] })
    await store().fetchRecent([], {})
    expect(toast.info).toHaveBeenCalledTimes(1)
    expect(vi.mocked(toast.info).mock.calls[0][0]).toContain('DEVCON Summit')
  })

  it('does not toast the announcement backlog the first time announcements load', async () => {
    // Registrations not loaded yet → only personal notices are fetched.
    serve({ mine: [] })
    await store().fetchRecent([], {})

    serve({ ann: [announcement('a1', '2026-12-08T01:00:00Z')], mine: [] })
    await store().fetchRecent(['event-a'], TITLES)

    expect(store().notifications).toHaveLength(1)
    expect(toast.info).not.toHaveBeenCalled()
  })

  it('keeps read state across polls', async () => {
    serve({ mine: [revokeNotice('n1', '2026-12-08T01:00:00Z')] })
    await store().fetchRecent([], {})
    store().markAllRead()

    await store().fetchRecent([], {})
    expect(store().notifications[0].read).toBe(true)
    expect(store().unreadCount).toBe(0)
  })

  it('does not bring back dismissed or cleared items on the next poll', async () => {
    serve({
      ann: [announcement('a1', '2026-12-08T01:00:00Z')],
      mine: [revokeNotice('n1', '2026-12-08T02:00:00Z')],
    })
    await store().fetchRecent(['event-a'], TITLES)

    store().dismiss('notice:n1')
    await store().fetchRecent(['event-a'], TITLES)
    expect(store().notifications.map((n) => n.id)).toEqual(['a1'])

    store().clearAll()
    await store().fetchRecent(['event-a'], TITLES)
    expect(store().notifications).toEqual([])
    expect(toast.info).not.toHaveBeenCalled()
  })
})

describe('useNotificationsStore.setOwner', () => {
  it('clears cached notices when another account signs in, and keeps them for the same account', async () => {
    store().setOwner('member-1')
    serve({ mine: [revokeNotice('n1', '2026-12-08T01:00:00Z')] })
    await store().fetchRecent([], {})

    store().setOwner('member-1')
    expect(store().notifications).toHaveLength(1)

    store().setOwner('member-2')
    expect(store().notifications).toEqual([])
    expect(store().unreadCount).toBe(0)

    store().setOwner(null)
    expect(store().notifications).toEqual([])
  })
})
