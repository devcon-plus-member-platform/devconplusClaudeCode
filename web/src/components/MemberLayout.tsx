import { useEffect, useRef } from 'react'
import { Outlet, NavLink, useNavigate, useLocation } from 'react-router-dom'
import { HomeOutline, GiftOutline, CalendarOutline, CaseOutline, UserOutline, BoltOutline } from 'solar-icon-set'
import { motion } from 'framer-motion'
import { useAuthStore } from '../stores/useAuthStore'
import { useEventsStore } from '../stores/useEventsStore'
import { useRewardsStore } from '../stores/useRewardsStore'
import { useNotificationsStore } from '../stores/useNotificationsStore'
import { usePointsStore } from '../stores/usePointsStore'
import { useJobsStore } from '../stores/useJobsStore'
import { useNewsStore } from '../stores/useNewsStore'
import { useVolunteerStore } from '../stores/useVolunteerStore'
import { useReferralsStore } from '../stores/useReferralsStore'
import { useMissionsStore } from '../stores/useMissionsStore'
import { supabase } from '../lib/supabase'
import { toast } from 'sonner'

import DesktopGuard from './DesktopGuard'
import ScrollToTop from './ScrollToTop'
import logoHorizontal from '../assets/logos/logo-horizontal.svg'

let hasShownDesktopToast = false

// Routes inside MemberLayout that guests (unauthenticated users) may view.
// Keep this list minimal — only routes whose components handle !user gracefully.
// '/events' is exact-only: its sub-routes (/events/:slug/register, /pending,
// /ticket, /volunteer) all require an authenticated user and must NOT be
// treated as guest-accessible, or they render blank instead of redirecting
// to sign-in (they assume `user` is non-null and bail out with `return null`).
const GUEST_EXACT_PATHS = ['/events']
// Matched as an exact path or a prefix (so '/jobs' also covers '/jobs/:id').
const GUEST_PREFIX_PATHS = ['/jobs', '/rewards', '/missions']
const isGuestPath = (pathname: string) =>
  GUEST_EXACT_PATHS.includes(pathname) ||
  GUEST_PREFIX_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))

export default function MemberLayout() {
  const { user } = useAuthStore()
  const navigate = useNavigate()
  const location = useLocation()
  // Missions has no bottom-nav slot on phones; it's opened from Rewards, so the
  // Rewards tab stays lit there. (The desktop sidebar has its own Missions item.)
  const onMissionsPage = location.pathname === '/missions' || location.pathname.startsWith('/missions/')
  const scrollRef = useRef<HTMLDivElement>(null)
  const fetchEvents = useEventsStore((s) => s.fetchEvents)
  const fetchRegistrations = useEventsStore((s) => s.fetchRegistrations)
  const registrations = useEventsStore((s) => s.registrations)
  const events = useEventsStore((s) => s.events)
  const loadTotalPoints = usePointsStore((s) => s.loadTotalPoints)
  const loadTransactions = usePointsStore((s) => s.loadTransactions)
  const fetchJobs = useJobsStore((s) => s.fetchJobs)
  const fetchNews = useNewsStore((s) => s.fetchNews)
  const fetchRewards = useRewardsStore((s) => s.fetchRewards)
  const loadVolunteerApplications = useVolunteerStore((s) => s.loadApplications)
  const loadReferralData = useReferralsStore((s) => s.loadReferralData)
  const fetchMissions = useMissionsStore((s) => s.fetchAll)
  const { fetchRecent, subscribe: subscribeNotifications } = useNotificationsStore()


  useEffect(() => {
    if (!user && !isGuestPath(location.pathname)) {
      const returnTo = encodeURIComponent(location.pathname + location.search)
      navigate(`/sign-in?returnTo=${returnTo}`, { replace: true })
      return
    }
    // DB gate: profiles.is_email_verified is the source of truth.
    // Catches edge cases where a session exists but email was never verified.
    if (user && !user.is_email_verified) {
      // Mirror SignUp.tsx's own stash so EmailConfirm can still recover the
      // destination if the user lands here directly instead of via SignUp's submit path.
      localStorage.setItem('devcon_returnTo', location.pathname + location.search)
      navigate('/email-sent', { replace: true, state: { email: user.email, type: 'signup' } })
      return
    }
    // Incomplete profile (e.g. a fresh Google sign-in has no username yet) must
    // finish onboarding before using the app. This is the single enforcement point
    // for OAuth completion — it catches sign-in, sign-up, OAuth callback, refresh,
    // and direct-URL entry alike.
    if (user && (!user.username || !user.chapter_id)) {
      const returnTo = encodeURIComponent(location.pathname + location.search)
      navigate(`/complete-profile?returnTo=${returnTo}`, { replace: true })
    }
  }, [user, navigate, location.pathname, location.search])

  // Interest quiz redirect disabled — users can set interests from Profile instead.
  // useEffect(() => {
  //   if (user && user.interests === null) {
  //     navigate('/interests', { replace: true, state: { returnTo: location.pathname } })
  //   }
  // }, [user, navigate, location.pathname])

  useEffect(() => {
    if (hasShownDesktopToast) return
    if (window.matchMedia('(min-width: 768px)').matches) {
      hasShownDesktopToast = true
      toast.info('DEVCON+ is best used on mobile devices.', {
        id: 'desktop-warning',
        duration: 5000,
      })
    }
  }, [])

  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') {
        // Refetch data after sign-in / token refresh. The best-effort announcements
        // channel re-auths itself or falls back to polling, so no channel rebuild here.
        recoverRef.current?.()
      }
    })
    return () => { subscription.unsubscribe() }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Data management for the member session. The only realtime channel is the
  // best-effort announcements subscription (owned by the effect below); events
  // and points are polling-only now, so there is no events/points channel ref.
  const unsubNotifsRef = useRef<(() => void) | null>(null)
  const lastAnnounceKeyRef = useRef<string>('')

  // Stable ref so async handlers/event listeners (empty deps) always call the
  // current store-aware recover logic.
  const recoverRef = useRef<(() => void) | null>(null)
  // Debounce guard: prevents concurrent recovery runs when visibilitychange and
  // online fire within the same "wake-up" burst.
  const lastRecoveryRef = useRef(0)
  // Scheduled follow-up recovery attempts (cleared on next runRecovery or unmount).
  const retryTimersRef = useRef<number[]>([])

  useEffect(() => {
    // Notices are personal: clear the cache whenever the signed-in account changes
    // (including sign-out), before anything is fetched for the new account.
    useNotificationsStore.getState().setOwner(user?.id ?? null)
    if (!user) return

    const recover = () => {
      // Probe session to trigger auto-refresh if the access token expired while
      // the tab was backgrounded and intensive timer throttling delayed the refresh.
      void supabase.auth.getSession()
      // Primary HTTP fetches — critical for dashboard/events
      void fetchEvents()
      void loadTotalPoints()
      void fetchRegistrations(user.id)
      void fetchNews()
      
      // Secondary fetches — deferred to yield to browser frame
      setTimeout(() => {
        void loadTransactions()
        void fetchJobs()
        void fetchRewards()
        void loadVolunteerApplications()
        void loadReferralData()
        void fetchMissions()
        
        // Fetch recent notifications using the latest store state
        const regs = useEventsStore.getState().registrations
        const evs = useEventsStore.getState().events
        const approvedIds = regs.filter(r => r.status === 'approved').map(r => r.event_id)
        const eventTitles: Record<string, string> = Object.fromEntries(evs.map(e => [e.id, e.title]))
        for (const r of regs) if (r.event) eventTitles[r.event_id] = r.event.title
        // Always poll: personal notices (e.g. a revoked approval) arrive even when the
        // member has no approved events left. Announcements are skipped inside
        // fetchRecent when approvedIds is empty.
        void fetchRecent(approvedIds, eventTitles)
      }, 0)
    }
    recoverRef.current = recover

    // Initial load on mount
    recover()

    const runRecovery = () => {
      const now = Date.now()
      if (now - lastRecoveryRef.current < 3000) return
      lastRecoveryRef.current = now
      recover()
      // Follow-up attempts in case the first round hits a stale TCP connection.
      // Stores preserve stale data so these retries are invisible to the user.
      retryTimersRef.current.forEach(clearTimeout)
      retryTimersRef.current = [
        window.setTimeout(() => { recover() }, 5_000),
        window.setTimeout(() => { recover() }, 15_000),
      ]
    }

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') runRecovery()
    }

    const handleOnline = () => runRecovery()

    document.addEventListener('visibilitychange', handleVisibility)
    window.addEventListener('online', handleOnline)

    // Polling keepalive every 60 s — the primary freshness mechanism now that the
    // events/points realtime channels are gone. recover() is cheap (backend reads
    // are Upstash-cached). Fast recovery still comes from visibilitychange + online.
    const pollInterval = setInterval(() => { recover() }, 60_000)

    return () => {
      document.removeEventListener('visibilitychange', handleVisibility)
      window.removeEventListener('online', handleOnline)
      clearInterval(pollInterval)
      retryTimersRef.current.forEach(clearTimeout)
      retryTimersRef.current = []
      unsubNotifsRef.current?.()
      unsubNotifsRef.current = null
      lastAnnounceKeyRef.current = ''
    }
  }, [user?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  // Best-effort announcements channel — the only realtime subscription left in the
  // layout. Rebuilt ONLY when the SET of approved event ids changes (keyed below),
  // never on every poll-driven registrations refetch — otherwise it would churn the
  // realtime subscription manager every 60 s. fetchRecent (here + in recover()) is
  // the polling fallback; the channel gives up on error past the 200-connection cap.
  useEffect(() => {
    if (!user) return
    const approvedIds = registrations.filter(r => r.status === 'approved').map(r => r.event_id)
    const key = [...approvedIds].sort().join(',')
    if (key === lastAnnounceKeyRef.current) return // approved set unchanged → keep existing channel
    lastAnnounceKeyRef.current = key

    unsubNotifsRef.current?.()
    unsubNotifsRef.current = null

    // Titles also come with each registration (/api/registrations/mine), so
    // announcements for events outside the upcoming list still show their name.
    const eventTitles: Record<string, string> = Object.fromEntries(events.map(e => [e.id, e.title]))
    for (const r of registrations) if (r.event) eventTitles[r.event_id] = r.event.title
    // Refetch on every change of the approved set — including when it becomes empty
    // (e.g. the member's only approval was just revoked), so stale announcements drop.
    void fetchRecent(approvedIds, eventTitles)
    if (approvedIds.length === 0) return
    unsubNotifsRef.current = subscribeNotifications(approvedIds, eventTitles)
  }, [registrations, events, user]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!user && !isGuestPath(location.pathname)) return null

  const isGuest = !user

  return (
    <DesktopGuard>
      <ScrollToTop />
      {/* ── MOBILE layout (< md) ── */}
      <div className="flex flex-col h-dvh bg-slate-50 overflow-hidden md:hidden">
        <div ref={scrollRef} data-scroll-container className={`flex-1 overflow-y-auto no-scrollbar ${isGuest ? '' : 'pb-24'}`}>
          <Outlet />
        </div>

        {/* Floating pill bottom nav — mobile only, hidden for guests */}
        {!isGuest && <div
          className="fixed bottom-4 left-4 right-4 z-50"
          style={{ paddingBottom: 'var(--safe-bottom)' }}
        >
          <div className="flex items-center justify-around bg-white/95 backdrop-blur rounded-2xl shadow-primary border border-slate-100 px-2 py-2">

            <NavLink
              to="/home"
              end
              className={({ isActive }) =>
                `px-3 py-1.5 transition-colors ${isActive ? 'text-primary' : 'text-slate-400'}`
              }
            >
              {({ isActive }) => (
                <motion.div
                  className={`flex flex-col items-center gap-0.5 ${isActive ? 'text-primary' : 'text-slate-400'}`}
                  whileTap={{ scale: 0.88 }}
                  transition={{ type: 'spring', stiffness: 400, damping: 20 }}
                >
                  <HomeOutline className="w-5 h-5" />
                  <span className="text-[10px] font-medium">Home</span>
                </motion.div>
              )}
            </NavLink>

            <NavLink
              to="/rewards"
              className={({ isActive }) =>
                `px-3 py-1.5 transition-colors ${isActive || onMissionsPage ? 'text-primary' : 'text-slate-400'}`
              }
            >
              {({ isActive }) => (
                <motion.div
                  className={`flex flex-col items-center gap-0.5 ${isActive || onMissionsPage ? 'text-primary' : 'text-slate-400'}`}
                  whileTap={{ scale: 0.88 }}
                  transition={{ type: 'spring', stiffness: 400, damping: 20 }}
                >
                  <GiftOutline className="w-5 h-5" />
                  <span className="text-[10px] font-medium">Rewards</span>
                </motion.div>
              )}
            </NavLink>

            {/* Center: Events — elevated hero circle */}
            <NavLink to="/events" className="-mt-6" title="Events">
              {({ isActive }) => (
                <motion.div
                  className={`w-14 h-14 rounded-full flex items-center justify-center shadow-primary ${
                    isActive ? 'bg-primary-dark' : 'bg-primary'
                  }`}
                  style={{ border: '3px solid white' }}
                  whileTap={{ scale: 0.92 }}
                  transition={{ type: 'spring', stiffness: 400, damping: 20 }}
                >
                  <CalendarOutline className="w-6 h-6" color="white" />
                </motion.div>
              )}
            </NavLink>

            <NavLink
              to="/jobs"
              className={({ isActive }) =>
                `px-3 py-1.5 transition-colors ${isActive ? 'text-primary' : 'text-slate-400'}`
              }
            >
              {({ isActive }) => (
                <motion.div
                  className={`flex flex-col items-center gap-0.5 ${isActive ? 'text-primary' : 'text-slate-400'}`}
                  whileTap={{ scale: 0.88 }}
                  transition={{ type: 'spring', stiffness: 400, damping: 20 }}
                >
                  <CaseOutline color={isActive ? 'rgb(var(--color-primary))' : '#94A3B8'} size={20} />
                  <span className="text-[10px] font-medium">Jobs</span>
                </motion.div>
              )}
            </NavLink>

            <NavLink
              to="/profile"
              className={({ isActive }) =>
                `px-3 py-1.5 transition-colors ${isActive ? 'text-primary' : 'text-slate-400'}`
              }
            >
              {({ isActive }) => (
                <motion.div
                  className={`flex flex-col items-center gap-0.5 ${isActive ? 'text-primary' : 'text-slate-400'}`}
                  whileTap={{ scale: 0.88 }}
                  transition={{ type: 'spring', stiffness: 400, damping: 20 }}
                >
                  <UserOutline color={isActive ? 'rgb(var(--color-primary))' : '#94A3B8'} size={20} />
                  <span className="text-[10px] font-medium">Profile</span>
                </motion.div>
              )}
            </NavLink>

          </div>
        </div>}
      </div>

      {/* ── TABLET / DESKTOP layout (md+) ── */}
      <div className="hidden md:flex h-screen bg-slate-100 p-4 gap-4 overflow-hidden">

        {/* Floating sidebar — hidden for guests */}
        {!isGuest && <aside className="w-48 lg:w-56 shrink-0 bg-primary rounded-2xl shadow-card flex flex-col overflow-hidden">
          {/* Logo — links home */}
          <NavLink
            to="/home"
            className="block px-4 py-5 border-b border-white/10 transition-opacity hover:opacity-80"
            aria-label="Go to home"
          >
            <img src={logoHorizontal} alt="DEVCON+" className="h-5 w-auto" />
            <span className="mt-1 block text-[10px] font-bold uppercase tracking-widest text-white/50">
              Member
            </span>
          </NavLink>

          {/* Nav items */}
          <nav className="flex-1 py-3 px-2 space-y-0.5 overflow-y-auto">

            <NavLink
              to="/home"
              end
              className={({ isActive }) =>
                `flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-md3-body-md font-medium transition-colors ${
                  isActive ? 'bg-white/20 text-white' : 'text-white/70 hover:bg-white/10 hover:text-white'
                }`
              }
            >
              <HomeOutline className="w-4 h-4 shrink-0" />
              Home
            </NavLink>

            <NavLink
              to="/rewards"
              className={({ isActive }) =>
                `flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-md3-body-md font-medium transition-colors ${
                  isActive ? 'bg-white/20 text-white' : 'text-white/70 hover:bg-white/10 hover:text-white'
                }`
              }
            >
              <GiftOutline className="w-4 h-4 shrink-0" />
              Rewards
            </NavLink>

            <NavLink
              to="/missions"
              className={({ isActive }) =>
                `flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-md3-body-md font-medium transition-colors ${
                  isActive ? 'bg-white/20 text-white' : 'text-white/70 hover:bg-white/10 hover:text-white'
                }`
              }
            >
              <BoltOutline color="white" size={16} className="shrink-0" />
              Missions
            </NavLink>

            <NavLink
              to="/events"
              className={({ isActive }) =>
                `flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-md3-body-md font-medium transition-colors ${
                  isActive ? 'bg-white/20 text-white' : 'text-white/70 hover:bg-white/10 hover:text-white'
                }`
              }
            >
              <CalendarOutline color="white" size={16} className="shrink-0" />
              Events
            </NavLink>

            <NavLink
              to="/jobs"
              className={({ isActive }) =>
                `flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-md3-body-md font-medium transition-colors ${
                  isActive ? 'bg-white/20 text-white' : 'text-white/70 hover:bg-white/10 hover:text-white'
                }`
              }
            >
              <CaseOutline color="white" size={16} className="shrink-0" />
              Jobs
            </NavLink>

            <NavLink
              to="/profile"
              className={({ isActive }) =>
                `flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-md3-body-md font-medium transition-colors ${
                  isActive ? 'bg-white/20 text-white' : 'text-white/70 hover:bg-white/10 hover:text-white'
                }`
              }
            >
              <UserOutline color="white" size={16} className="shrink-0" />
              Profile
            </NavLink>

          </nav>
        </aside>}

        {/* Main content card */}
        <main className="flex-1 bg-white rounded-2xl shadow-card border border-slate-100 overflow-hidden flex flex-col">
          <div ref={scrollRef} data-scroll-container className="flex-1 overflow-y-auto no-scrollbar">
            <Outlet />
          </div>
        </main>
      </div>

    </DesktopGuard>
  )
}
