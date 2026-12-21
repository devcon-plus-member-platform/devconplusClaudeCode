import { create } from 'zustand'
import { supabase } from '../lib/supabase'
import { apiFetch } from '../lib/api'

let _chanSeq = 0
const nextChan = (base: string) => `${base}-${++_chanSeq}`
import { toast } from 'sonner'

// The inbox has two sources, fetched over HTTP on every poll:
//   • announcement          — organizer broadcasts for the member's approved events
//   • registration_revoked  — personal notices from GET /api/notifications/mine
//                             (e.g. an HQ Admin revoked an approval given by mistake)

/** Personal notice kinds. Mirrors `MemberNotificationKind` on the server. */
export type PersonalNotificationKind = 'registration_revoked'
export type NotificationKind = 'announcement' | PersonalNotificationKind

export interface Notification {
  id: string
  kind: NotificationKind
  event_id: string | null
  event_title: string
  /** Set for personal notices so the inbox can link to the event page. */
  event_slug: string | null
  message: string
  created_at: string
  read: boolean
}

type Source = 'announcement' | 'personal'
const sourceOf = (n: Notification): Source => (n.kind === 'announcement' ? 'announcement' : 'personal')

// Whether each source has been populated at least once this session. Gates the
// poll-path toast so the first load of a source doesn't fire a burst for its backlog.
// Announcements only count as populated once they were actually fetched (the member
// had approved events), so a member whose registrations load a moment later isn't
// toasted their whole announcement history.
const seeded: Record<Source, boolean> = { announcement: false, personal: false }

// Ids the member dismissed (or cleared) this session. Read/dismiss state is
// client-only, so without this the next poll would bring them back and re-toast them.
let dismissedIds = new Set<string>()

// Profile id the cached notifications belong to. When another account signs in
// (or the member signs out) everything is cleared, so notices never leak across accounts.
let ownerId: string | null = null

// Personal notice ids are prefixed so they can never collide with announcement ids.
const personalId = (id: string) => `notice:${id}`

interface NotificationsState {
  notifications: Notification[]
  unreadCount: number
  isLoading: boolean
  fetchRecent: (approvedIds: string[], eventTitles: Record<string, string>) => Promise<void>
  subscribe: (approvedIds: string[], eventTitles: Record<string, string>) => () => void
  markAllRead: () => void
  dismiss: (id: string) => void
  clearAll: () => void
  /** Forget everything cached for the current account. */
  reset: () => void
  /** Bind the cache to the signed-in profile; clears it when the account changes or signs out. */
  setOwner: (profileId: string | null) => void
}

interface AnnouncementRow {
  id: string
  event_id: string
  message: string
  created_at: string | null
}

/** Row from GET /api/notifications/mine. Mirrors `MemberNotification` on the server. */
interface PersonalNotificationRow {
  id: string
  kind: PersonalNotificationKind
  event_id: string | null
  event_title: string | null
  event_slug: string | null
  message: string
  created_at: string
}

const newestFirst = (a: Notification, b: Notification) =>
  new Date(b.created_at).getTime() - new Date(a.created_at).getTime()

const toastPreview = (n: Notification) => {
  const preview = n.message.length > 60 ? `${n.message.slice(0, 60)}…` : n.message
  toast.info(`${n.event_title}: ${preview}`)
}

export const useNotificationsStore = create<NotificationsState>((set, get) => ({
  notifications: [],
  unreadCount: 0,
  isLoading: false,

  fetchRecent: async (approvedIds, eventTitles) => {
    // Show a loading state only on the first load (no cached notifications yet),
    // mirroring the other data stores — avoids a skeleton flash on recovery refetches.
    set((s) => ({ isLoading: s.notifications.length === 0 }))

    const fetchAnnouncements = approvedIds.length > 0
    // Each source is fetched independently: one failing never hides the other.
    const [annRes, mineRes] = await Promise.allSettled([
      fetchAnnouncements
        ? apiFetch<AnnouncementRow[]>(
            `/api/announcements?event_ids=${encodeURIComponent(approvedIds.join(','))}`
          )
        : Promise.resolve<AnnouncementRow[]>([]),
      apiFetch<PersonalNotificationRow[]>('/api/notifications/mine'),
    ])

    if (annRes.status === 'rejected') {
      console.warn('[fetchRecent] announcements failed:', annRes.reason instanceof Error ? annRes.reason.message : String(annRes.reason))
    }
    if (mineRes.status === 'rejected') {
      console.warn('[fetchRecent] personal notices failed:', mineRes.reason instanceof Error ? mineRes.reason.message : String(mineRes.reason))
    }
    if (annRes.status === 'rejected' && mineRes.status === 'rejected') {
      set({ isLoading: false })
      return
    }

    // Merge by id so repeated polls don't reset read-state or re-toast the backlog.
    // This is what lets polling stand in for the realtime push for overflow users
    // (those past the 200-connection cap whose announcements channel gave up).
    const prev = get().notifications
    const prevById = new Map(prev.map((n) => [n.id, n]))

    // A source whose fetch failed keeps what it last showed, so a transient error
    // doesn't empty the inbox (and then re-toast everything when it recovers).
    const announcements: Notification[] = annRes.status === 'fulfilled'
      ? (annRes.value ?? []).map((row) => {
          const old = prevById.get(row.id)
          return {
            id: row.id,
            kind: 'announcement' as const,
            event_id: row.event_id,
            event_title: eventTitles[row.event_id] ?? old?.event_title ?? 'Event',
            event_slug: null,
            message: row.message,
            created_at: row.created_at ?? old?.created_at ?? new Date().toISOString(),
            read: old?.read ?? false,
          }
        })
      : prev.filter((n) => sourceOf(n) === 'announcement')

    const personal: Notification[] = mineRes.status === 'fulfilled'
      ? (mineRes.value ?? []).map((row) => {
          const id = personalId(row.id)
          const old = prevById.get(id)
          return {
            id,
            kind: row.kind,
            event_id: row.event_id,
            event_title: row.event_title
              ?? (row.event_id ? eventTitles[row.event_id] : undefined)
              ?? 'Event',
            event_slug: row.event_slug,
            message: row.message,
            created_at: row.created_at,
            read: old?.read ?? false,
          }
        })
      : prev.filter((n) => sourceOf(n) === 'personal')

    const notifications = [...announcements, ...personal]
      .filter((n) => !dismissedIds.has(n.id))
      .sort(newestFirst)

    // Toast only genuinely-new items, and never on a source's first population
    // (avoids a burst for the whole history when the app opens). The realtime
    // path toasts connected users; this covers the polling fallback.
    for (const n of notifications) {
      if (!prevById.has(n.id) && seeded[sourceOf(n)]) toastPreview(n)
    }
    if (annRes.status === 'fulfilled' && fetchAnnouncements) seeded.announcement = true
    if (mineRes.status === 'fulfilled') seeded.personal = true

    set({ notifications, unreadCount: notifications.filter((n) => !n.read).length, isLoading: false })
  },

  subscribe: (approvedIds, eventTitles) => {
    if (approvedIds.length === 0) return () => {}
    const approvedSet = new Set(approvedIds)
    const channel = supabase
      .channel(nextChan('member-announcements'))
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'event_announcements',
          // No filter — Supabase Realtime postgres_changes does not reliably
          // support the `in` operator. Filter in the handler instead.
        },
        (payload) => {
          const row = payload.new as {
            id: string
            event_id: string
            message: string
            created_at: string | null
          }
          // Drop announcements for events the user is not registered to
          if (!approvedSet.has(row.event_id)) return
          // Already delivered by a poll (or dismissed) → don't duplicate or re-toast.
          if (dismissedIds.has(row.id) || get().notifications.some((n) => n.id === row.id)) return
          const notification: Notification = {
            id: row.id,
            kind: 'announcement',
            event_id: row.event_id,
            event_title: eventTitles[row.event_id] ?? 'Event',
            event_slug: null,
            message: row.message,
            created_at: row.created_at ?? new Date().toISOString(),
            read: false,
          }
          set((state) => ({
            notifications: [notification, ...state.notifications],
            unreadCount: state.unreadCount + 1,
          }))
          toastPreview(notification)
        }
      )
      .subscribe((status, err) => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          // Best-effort: give up (don't retry) so the 201st+ client doesn't storm
          // Supabase past the 200-connection cap. The fetchRecent poll delivers
          // announcements (with toast) instead — see the polling recovery model.
          console.warn('[member-announcements] channel unavailable, falling back to polling:', status, err)
          void supabase.removeChannel(channel)
        }
      })

    return () => { void supabase.removeChannel(channel) }
  },

  markAllRead: () => {
    set((state) => ({
      notifications: state.notifications.map((n) => ({ ...n, read: true })),
      unreadCount: 0,
    }))
  },

  dismiss: (id) => {
    dismissedIds.add(id)
    set((state) => {
      const target = state.notifications.find((n) => n.id === id)
      return {
        notifications: state.notifications.filter((n) => n.id !== id),
        unreadCount: target && !target.read
          ? Math.max(0, state.unreadCount - 1)
          : state.unreadCount,
      }
    })
  },

  clearAll: () => {
    for (const n of get().notifications) dismissedIds.add(n.id)
    set({ notifications: [], unreadCount: 0 })
  },

  reset: () => {
    dismissedIds = new Set<string>()
    seeded.announcement = false
    seeded.personal = false
    set({ notifications: [], unreadCount: 0, isLoading: false })
  },

  setOwner: (profileId) => {
    if (profileId === ownerId) return
    ownerId = profileId
    get().reset()
  },
}))
