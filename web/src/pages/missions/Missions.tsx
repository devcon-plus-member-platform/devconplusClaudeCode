import { useState, useEffect, useRef, useMemo } from 'react'
import { toast } from 'sonner'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  StarOutline, BoltOutline, AltArrowDownOutline, AltArrowRightOutline,
  UsersGroupRoundedOutline, FileTextOutline, CodeSquareOutline, ShareOutline,
  CheckCircleOutline, MedalStarCircleBoldDuotone,
} from 'solar-icon-set'
import { motion, AnimatePresence } from 'framer-motion'
import type { MissionDifficulty, SubmissionType } from '@devcon-plus/supabase'
import { useAuthStore } from '../../stores/useAuthStore'
import { usePointsStore } from '../../stores/usePointsStore'
import { useMissionsStore } from '../../stores/useMissionsStore'
import { SkeletonJobCard } from '../../components/Skeleton'
import { staggerContainer, cardItem } from '../../lib/animation'

// Flower-of-life pattern matching Rewards/Dashboard
const TILE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="60" height="60"><circle cx="0" cy="0" r="30" stroke="white" stroke-width="0.8" stroke-opacity="0.10" fill="none"/><circle cx="60" cy="0" r="30" stroke="white" stroke-width="0.8" stroke-opacity="0.10" fill="none"/><circle cx="0" cy="60" r="30" stroke="white" stroke-width="0.8" stroke-opacity="0.10" fill="none"/><circle cx="60" cy="60" r="30" stroke="white" stroke-width="0.8" stroke-opacity="0.10" fill="none"/><circle cx="30" cy="30" r="30" stroke="white" stroke-width="0.8" stroke-opacity="0.10" fill="none"/></svg>`
const PATTERN_BG = `url("data:image/svg+xml,${encodeURIComponent(TILE_SVG)}")`

// ── Difficulty config (for mission cards) ─────────────────────────────────────

const DIFF_CONFIG: Record<MissionDifficulty, { cls: string }> = {
  easy:   { cls: 'bg-emerald-100 text-emerald-700' },
  medium: { cls: 'bg-orange-100 text-amber-600'    },
  hard:   { cls: 'bg-purple-100 text-purple-600'   },
}

// ── Missions Feed ─────────────────────────────────────────────────────────────

type MissionFilterId = 'all' | 'in_progress' | 'pending' | 'rejected' | 'completed'

const MISSION_FILTERS: { id: MissionFilterId; label: string }[] = [
  { id: 'all',         label: 'All' },
  { id: 'in_progress', label: 'In Progress' },
  { id: 'pending',     label: 'Pending' },
  { id: 'rejected',    label: 'Rejected' },
  { id: 'completed',   label: 'Completed' },
]

const MISSION_EMPTY: Record<MissionFilterId, { headline: string; body: string }> = {
  all:         { headline: 'No active missions right now',      body: 'Check back soon for new bounties.' },
  in_progress: { headline: "You haven't started any missions yet", body: 'Tap a mission card to get started.' },
  pending:     { headline: 'Nothing awaiting review',           body: 'Submit a mission to queue it for review.' },
  rejected:    { headline: 'Nothing needs revision',            body: 'Rejected submissions show here to fix and resubmit.' },
  completed:   { headline: 'No completed missions yet',         body: 'Finish a mission to see it here.' },
}

interface MissionsFeedProps {
  missionFilter: MissionFilterId
  userId: string | undefined
  initialExpandId?: string
  onGuestAction: () => void
}

function MissionsFeed({ missionFilter, userId, initialExpandId, onGuestAction }: MissionsFeedProps) {
  const {
    missions, participants, submissions,
    isLoading, error, fetchAll, startMission, submitMission,
  } = useMissionsStore()
  const { loadTotalPoints } = usePointsStore()

  const [expandedId, setExpandedId] = useState<string | null>(initialExpandId ?? null)
  const [linkDrafts, setLinkDrafts] = useState<Record<string, string>>({})
  const [submitting, setSubmitting] = useState<Record<string, boolean>>({})
  const [submitErrors, setSubmitErrors] = useState<Record<string, string>>({})
  const [attesting, setAttesting] = useState<Record<string, boolean>>({})
  const [attestErrors, setAttestErrors] = useState<Record<string, string>>({})

  // Keep a ref to the latest handlers to avoid stale-closure issues in async callbacks
  const startMissionRef = useRef(startMission)
  const submitMissionRef = useRef(submitMission)
  useEffect(() => { startMissionRef.current = startMission }, [startMission])
  useEffect(() => { submitMissionRef.current = submitMission }, [submitMission])

  useEffect(() => {
    void fetchAll()
  }, [fetchAll])

  const handleStart = async (missionId: string) => {
    if (!userId) {
      onGuestAction()
      return
    }
    try {
      await startMissionRef.current(missionId, userId)
      toast.success('Mission Started!')
    } catch {
      // Already joined or network error — silently ignore, UI will reflect store state
    }
  }

  const handleSubmit = async (missionId: string) => {
    if (!userId) {
      onGuestAction()
      return
    }
    const link = (linkDrafts[missionId] ?? '').trim()
    if (!link) {
      setSubmitErrors((p) => ({ ...p, [missionId]: 'Please enter a valid link.' }))
      return
    }
    if (!link.startsWith('https://') && !link.startsWith('http://')) {
      setSubmitErrors((p) => ({ ...p, [missionId]: 'Please enter a valid link starting with https://.' }))
      return
    }
    setSubmitting((p) => ({ ...p, [missionId]: true }))
    setSubmitErrors((p) => ({ ...p, [missionId]: '' }))
    try {
      await submitMissionRef.current(missionId, userId, link)
      // Clear the draft so a later rejection re-opens the input on a clean slate.
      setLinkDrafts((p) => ({ ...p, [missionId]: '' }))
    } catch (err) {
      setSubmitErrors((p) => ({ ...p, [missionId]: err instanceof Error ? err.message : 'Submit failed.' }))
    } finally {
      setSubmitting((p) => ({ ...p, [missionId]: false }))
    }
  }

  const handleAttest = async (missionId: string) => {
    if (!userId) {
      onGuestAction()
      return
    }
    setAttesting((p) => ({ ...p, [missionId]: true }))
    setAttestErrors((p) => ({ ...p, [missionId]: '' }))
    try {
      await submitMissionRef.current(missionId, userId, 'submitted-for-approval')
    } catch (err) {
      setAttestErrors((p) => ({ ...p, [missionId]: err instanceof Error ? err.message : 'Could not confirm. Try again.' }))
    } finally {
      setAttesting((p) => ({ ...p, [missionId]: false }))
    }
  }

  const filteredMissions = useMemo(() => {
    // "All" is the discovery view — only show active missions.
    // Inactive missions the user started still appear in In Progress / Pending / Completed.
    if (missionFilter === 'all') return missions.filter((m) => m.is_active)
    return missions.filter((mission) => {
      const isJoined = userId
        ? participants.some((p) => p.mission_id === mission.id && p.user_id === userId)
        : false
      const mySubmission = userId
        ? submissions.find((s) => s.mission_id === mission.id && s.user_id === userId)
        : undefined
      // Distinct buckets: in_progress = started but not yet submitted; rejected has
      // its own tab (member must revise and resubmit).
      if (missionFilter === 'in_progress') return isJoined && !mySubmission
      if (missionFilter === 'pending') return mySubmission?.status === 'pending'
      if (missionFilter === 'rejected') return mySubmission?.status === 'rejected'
      if (missionFilter === 'completed') return mySubmission?.status === 'approved'
      return true
    })
  }, [missions, participants, submissions, missionFilter, userId])

  if (isLoading) {
    return (
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 md:items-start pt-2">
        {Array.from({ length: 4 }).map((_, i) => <SkeletonJobCard key={i} />)}
      </div>
    )
  }

  if (error) {
    return (
      <div className="flex flex-col items-center justify-center py-16 text-center">
        <p className="text-md3-body-md text-red mb-4">{error}</p>
        <button
          onClick={() => void fetchAll(true)}
          className="text-md3-body-md font-semibold"
          style={{ color: 'rgb(var(--color-primary))' }}
        >
          Try again
        </button>
      </div>
    )
  }

  if (missions.length === 0 || filteredMissions.length === 0) {
    const emptyKey: MissionFilterId = missions.length === 0 ? 'all' : missionFilter
    const emptyMsg = MISSION_EMPTY[emptyKey]
    return (
      <div className="flex flex-col items-center justify-center py-16 text-center">
        <div className="w-16 h-16 rounded-full bg-primary/10 flex items-center justify-center mb-4">
          <BoltOutline className="w-8 h-8" color="rgb(var(--color-primary))" />
        </div>
        <h2 className="text-md3-body-lg font-bold text-slate-900 mb-1">{emptyMsg.headline}</h2>
        <p className="text-md3-body-md text-slate-500">{emptyMsg.body}</p>
      </div>
    )
  }

  return (
    <motion.div
      key={missionFilter}
      variants={staggerContainer}
      initial="hidden"
      animate="visible"
      className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 md:items-start pt-2 pb-4"
    >
      {filteredMissions.map((mission) => {
        const diff = DIFF_CONFIG[mission.difficulty] ?? DIFF_CONFIG.easy
        // Only single-winner (bounty) missions lock globally on claim. Multi-participant
        // missions never show the global "Claimed" state — they rely on per-user badges.
        const isClaimed = mission.status === 'claimed' && mission.completion_mode === 'single_winner'
        const isExpanded = expandedId === mission.id

        // The generated DB type for submission_type is `string | null` — the hand-written
        // Mission interface narrows it to SubmissionType, but live rows can still be null
        // or an unexpected value. Normalize to the schema default so a null never falls
        // through all three render branches (which would leave the card with no button).
        const submissionType: SubmissionType =
          mission.submission_type === 'link' || mission.submission_type === 'proof_upload'
            ? mission.submission_type
            : 'self_attest'

        // Global tallies come from the server (service-role aggregate). Fall back to the
        // caller's own rows only if the backend hasn't supplied counts yet (caps at 1).
        const participantCount = mission.participant_count ?? participants.filter((p) => p.mission_id === mission.id).length
        const submissionCount  = mission.submission_count ?? submissions.filter((s) => s.mission_id === mission.id).length

        const isJoined     = userId ? participants.some((p) => p.mission_id === mission.id && p.user_id === userId) : false
        const mySubmission = userId ? submissions.find((s) => s.mission_id === mission.id && s.user_id === userId) : undefined
        const hasWon       = mySubmission?.status === 'approved'

        return (
          <motion.div
            key={mission.id}
            variants={cardItem}
            className={`bg-white border border-slate-200 rounded-2xl shadow-[0px_0px_8px_0px_rgba(0,0,0,0.1)] overflow-hidden transition-opacity ${isClaimed && !hasWon ? 'opacity-60' : ''}`}
          >
            {/* Card header — tap to expand */}
            <motion.button
              onClick={() => setExpandedId(prev => prev === mission.id ? null : mission.id)}
              className="w-full px-[18px] py-4 text-left"
              whileTap={{ scale: 0.98 }}
            >
              <div className="flex items-start gap-3">
                <div className="flex-1 min-w-0">
                  {/* Difficulty · EXP · Status pill row */}
                  <div className="flex items-center gap-2 mb-2 flex-wrap">
                    <span className={`text-[9px] font-semibold tracking-[0.9px] uppercase px-2 py-0.5 rounded-full ${diff.cls}`}>
                      {mission.difficulty?.toUpperCase() ?? 'EASY'}
                    </span>
                    <span className="bg-amber-100 text-amber-700 text-[9px] font-semibold tracking-[0.9px] uppercase px-2 py-0.5 rounded-full flex items-center gap-1">
                      <StarOutline className="w-[10px] h-[10px]" color="#F8C630" />
                      {mission.xp_reward} EXP
                    </span>
                    {/* Status pill — reflects the member's state in both collapsed and expanded views */}
                    {hasWon && (
                      <span className="text-[9px] font-bold tracking-[0.9px] uppercase px-2 py-0.5 rounded-full bg-green/10 text-green">
                        Completed
                      </span>
                    )}
                    {!hasWon && mySubmission?.status === 'pending' && (
                      <span className="text-[9px] font-bold tracking-[0.9px] uppercase px-2 py-0.5 rounded-full bg-amber-100 text-amber-700">
                        Pending Review
                      </span>
                    )}
                    {!hasWon && mySubmission?.status === 'rejected' && (
                      <span className="text-[9px] font-bold tracking-[0.9px] uppercase px-2 py-0.5 rounded-full bg-red/10 text-red">
                        Needs Revision
                      </span>
                    )}
                    {!hasWon && !mySubmission && isJoined && (
                      <span className="text-[9px] font-bold tracking-[0.9px] uppercase px-2 py-0.5 rounded-full bg-blue/10 text-blue">
                        In Progress
                      </span>
                    )}
                    {isClaimed && !hasWon && !isJoined && (
                      <span className="text-[9px] font-bold tracking-[0.9px] uppercase px-2 py-0.5 rounded-full bg-slate-100 text-slate-400">
                        Claimed
                      </span>
                    )}
                  </div>

                  {/* Title */}
                  <p className="font-proxima font-bold text-[16px] text-black w-full leading-snug">
                    {mission.title}
                  </p>

                  {/* Short description (collapsed preview only — full text shows in expanded body) */}
                  {!isExpanded && mission.description && (
                    <p className="text-[12px] text-slate-500 font-proxima leading-snug mt-1 line-clamp-1">
                      {mission.description}
                    </p>
                  )}

                  {/* Live stats */}
                  <div className="flex items-center gap-3 py-1 mt-1">
                    <div className="flex items-center gap-1">
                      <UsersGroupRoundedOutline className="w-[10px] h-[10px]" color="#94A3B8" />
                      <span className="font-proxima text-slate-500 text-[12px]">{participantCount} joined</span>
                    </div>
                    <div className="flex items-center gap-1">
                      <FileTextOutline className="w-[10px] h-[10px]" color="#94A3B8" />
                      <span className="font-proxima text-slate-500 text-[12px]">{submissionCount} submitted</span>
                    </div>
                  </div>
                </div>

                <motion.div
                  animate={{ rotate: isExpanded ? 180 : 0 }}
                  transition={{ type: 'spring', stiffness: 300, damping: 25 }}
                  className="shrink-0 mt-8"
                >
                  <AltArrowDownOutline className="w-4 h-4" color="#94A3B8" />
                </motion.div>
              </div>
            </motion.button>

            {/* Expanded body */}
            <AnimatePresence initial={false}>
              {isExpanded && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }} transition={{ type: 'spring', stiffness: 300, damping: 30 }}
                  className="overflow-hidden"
                >
                  <div className="px-[18px] pb-5 pt-3 border-t border-slate-100 space-y-4">
                    {/* Needs Revision banner */}
                    {mySubmission?.status === 'rejected' && (
                      <div className="bg-red/5 border border-red/20 rounded-xl p-3 flex items-start gap-2.5">
                        <div className="w-2 h-2 rounded-full bg-red shrink-0 mt-1.5" />
                        <div>
                          <p className="text-md3-label-md font-semibold text-red leading-snug">Needs Revision</p>
                          <p className="text-[12px] text-red/80 mt-0.5 leading-snug">
                            {mySubmission.admin_remarks ?? "Your submission wasn't approved. Please revise and try again."}
                          </p>
                        </div>
                      </div>
                    )}

                    {mission.description && (
                      <p className="text-md3-body-md text-slate-600 leading-relaxed whitespace-pre-line">
                        {mission.description}
                      </p>
                    )}

                    {hasWon && (
                      <div className="flex items-center justify-center gap-2 py-2">
                        <CheckCircleOutline className="w-5 h-5 shrink-0" color="#21C45D" />
                        <p className="text-md3-body-md font-bold text-green">+{mission.xp_reward} EXP earned</p>
                      </div>
                    )}

                    {/* Single-winner bounty already claimed by someone else — no action available */}
                    {isClaimed && !hasWon && (
                      <div className="w-full h-11 rounded-full bg-slate-100 border border-slate-200 flex items-center justify-center">
                        <p className="text-md3-label-lg font-bold text-slate-400">Already claimed</p>
                      </div>
                    )}

                    {/* Type: link */}
                    {!isClaimed && !hasWon && submissionType === 'link' && (
                      <>
                        {mission.github_url && (mission.github_url.startsWith('https://') || mission.github_url.startsWith('http://')) ? (
                          <motion.a
                            href={mission.github_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            whileTap={{ scale: 0.97 }}
                            onClick={() => {
                              if (!userId) return
                              void (async () => {
                                try {
                                  if (!isJoined) await startMissionRef.current(mission.id, userId)
                                } catch { /* already joined */ }
                                try {
                                  await submitMissionRef.current(mission.id, userId, mission.github_url ?? '')
                                  toast.success(`+${mission.xp_reward} EXP earned!`)
                                  void loadTotalPoints()
                                } catch { /* submission failed silently */ }
                              })()
                            }}
                            className="w-full bg-primary text-white font-bold text-md3-body-md py-3 rounded-full shadow-sm flex items-center justify-center gap-2"
                          >
                            <ShareOutline color="#fff" />
                            Go to Link
                          </motion.a>
                        ) : (
                          <div className="w-full h-11 rounded-full bg-slate-100 border border-slate-200 flex items-center justify-center">
                            <p className="text-md3-label-lg font-bold text-slate-400">Link not available yet</p>
                          </div>
                        )}
                      </>
                    )}

                    {/* Type: self_attest */}
                    {!isClaimed && submissionType === 'self_attest' && !hasWon && (
                      <div className="space-y-2">
                        {mission.github_url && (mission.github_url.startsWith('https://') || mission.github_url.startsWith('http://')) && (
                          <a href={mission.github_url} target="_blank" rel="noopener noreferrer"
                            className="flex items-center gap-2 text-md3-body-md text-slate-500 hover:text-slate-800 transition-colors">
                            <CodeSquareOutline className="w-4 h-4 shrink-0" color="#64748B" />
                            <span className="truncate text-md3-label-md">{mission.github_url}</span>
                            <ShareOutline className="w-3 h-3 shrink-0 ml-auto" color="#94A3B8" />
                          </a>
                        )}
                        {mySubmission && mySubmission.status === 'pending' && (
                          <div className="bg-slate-50 rounded-xl p-3">
                            <p className="text-md3-body-md font-bold text-slate-700">Pending Admin Review</p>
                            <p className="text-[12px] text-slate-400 mt-0.5">
                              Submitted {new Date(mySubmission.submitted_at).toLocaleString()}
                            </p>
                          </div>
                        )}
                        {!isJoined && (
                          <motion.button
                            whileTap={{ scale: 0.97 }}
                            onClick={() => void handleStart(mission.id)}
                            className="w-full bg-primary text-white font-bold text-md3-body-md py-3 rounded-full shadow-sm"
                          >
                            Start Mission
                          </motion.button>
                        )}
                        {isJoined && (!mySubmission || mySubmission.status === 'rejected') && (
                          <>
                            {attestErrors[mission.id] && (
                              <p className="text-md3-label-md text-red">{attestErrors[mission.id]}</p>
                            )}
                            <motion.button
                              whileTap={{ scale: 0.97 }}
                              onClick={() => void handleAttest(mission.id)}
                              disabled={attesting[mission.id]}
                              className="w-full bg-primary text-white font-bold text-md3-body-md py-3 rounded-full shadow-sm disabled:opacity-50"
                            >
                              {attesting[mission.id] ? 'Submitting…' : mySubmission?.status === 'rejected' ? 'Try Again' : 'Mark as Done'}
                            </motion.button>
                          </>
                        )}
                      </div>
                    )}

                    {/* Type: proof_upload */}
                    {!isClaimed && !hasWon && submissionType === 'proof_upload' && (
                      <div className="space-y-2">
                        {mission.github_url && (mission.github_url.startsWith('https://') || mission.github_url.startsWith('http://')) && (
                          <a href={mission.github_url} target="_blank" rel="noopener noreferrer"
                            className="flex items-center gap-2 text-md3-body-md text-slate-500 hover:text-slate-800 transition-colors">
                            <CodeSquareOutline className="w-4 h-4 shrink-0" color="#64748B" />
                            <span className="truncate text-md3-label-md">{mission.github_url}</span>
                            <ShareOutline className="w-3 h-3 shrink-0 ml-auto" color="#94A3B8" />
                          </a>
                        )}
                        {!isJoined && (
                          <motion.button
                            whileTap={{ scale: 0.97 }}
                            onClick={() => void handleStart(mission.id)}
                            className="w-full bg-primary text-white font-bold text-md3-body-md py-3 rounded-full shadow-sm"
                          >
                            Start Mission
                          </motion.button>
                        )}
                        {/* Pending — read-only submission */}
                        {isJoined && mySubmission && mySubmission.status === 'pending' && (
                          <div className="bg-slate-50 rounded-xl p-3 space-y-1">
                            <p className="text-md3-body-md font-bold text-slate-700">Pending Admin Review</p>
                            <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Your Submission</p>
                            <a href={mySubmission.pr_link ?? '#'} target="_blank" rel="noopener noreferrer"
                              className="text-md3-label-md text-blue hover:underline break-all block">{mySubmission.pr_link}</a>
                            <p className="text-[10px] text-slate-400">
                              Submitted {new Date(mySubmission.submitted_at).toLocaleString()}
                            </p>
                          </div>
                        )}
                        {/* In progress or needs revision — URL input + submit, shown immediately on a clean slate */}
                        {isJoined && (!mySubmission || mySubmission.status === 'rejected') && (
                          <div className="space-y-2">
                            <input
                              type="text"
                              inputMode="url"
                              maxLength={2048}
                              value={linkDrafts[mission.id] ?? ''}
                              onChange={(e) => setLinkDrafts((p) => ({ ...p, [mission.id]: e.target.value }))}
                              placeholder="Paste your proof URL here"
                              className={`w-full border rounded-xl px-4 py-3 text-md3-body-md bg-white text-slate-900 focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary/20 ${
                                submitErrors[mission.id] ? 'border-red' : 'border-slate-200'
                              }`}
                            />
                            {submitErrors[mission.id] && (
                              <p className="text-md3-label-md text-red">{submitErrors[mission.id]}</p>
                            )}
                            <motion.button
                              whileTap={{ scale: 0.97 }}
                              onClick={() => void handleSubmit(mission.id)}
                              disabled={submitting[mission.id]}
                              className="w-full bg-primary text-white font-bold text-md3-body-md py-3 rounded-full shadow-sm disabled:opacity-50"
                            >
                              {submitting[mission.id] ? 'Submitting…' : mySubmission?.status === 'rejected' ? 'Try Again' : 'Submit Proof'}
                            </motion.button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        )
      })}
    </motion.div>
  )
}

// ── Main page ─────────────────────────────────────────────────────────────────

export default function Missions() {
  const location = useLocation()
  const navigate = useNavigate()
  // Dashboard mission cards pass the mission to open: navigate('/missions', { state: { expandMissionId } })
  const initialExpandId = (location.state as { expandMissionId?: string } | null)?.expandMissionId
  // Also served at /organizer/missions; keep organizers inside their own layout.
  const rewardsPath = location.pathname.startsWith('/organizer') ? '/organizer/rewards' : '/rewards'
  const { user } = useAuthStore()
  const { spendablePoints, loadTotalPoints } = usePointsStore()
  const [missionFilter, setMissionFilter] = useState<MissionFilterId>('all')
  const returnTo = encodeURIComponent(location.pathname)

  // Refresh the balance when the page opens, so approvals made by an admin show up
  // without a full reload. Missions themselves are refreshed by MemberLayout's poll.
  useEffect(() => {
    if (user?.id) void loadTotalPoints()
  }, [user?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="sticky top-0 z-50 flex flex-col pointer-events-none">
        {/* ── Glassmorphism Background ── */}
        <div className="absolute inset-0 backdrop-blur-md bg-slate-50/80 pointer-events-auto -z-10" />

        {/* ── Blue Background Container ── */}
        <div
          className="bg-primary relative overflow-hidden z-0 pointer-events-auto pb-[64px]"
          style={{
            clipPath: 'ellipse(100% 100% at 50% 0%)',
            backgroundImage: PATTERN_BG,
            backgroundSize: '60px 60px',
            backgroundPosition: 'top center',
            backgroundRepeat: 'repeat'
          }}
        >
          {/* Header Row: Title */}
          <div className="relative z-10 flex items-center justify-between px-4 pt-6">
            <div>
              <h1 className="text-white text-[24px] font-semibold font-proxima leading-none tracking-tight">
                Missions
              </h1>
              <p className="text-white/80 text-[13px] font-proxima mt-1.5">
                Complete missions to earn bonus points
              </p>
            </div>
            {!user && (
              <button
                onClick={() => navigate('/sign-up')}
                className="bg-white text-primary font-proxima font-semibold text-[13px] px-4 h-[38px] rounded-full shadow-lg active:opacity-80 transition-opacity"
              >
                Sign Up
              </button>
            )}
          </div>
        </div>

        {/* ── Points Card Overlay — guests have no balance to show ── */}
        {user && (
          <div className="relative z-10 flex flex-col px-4 -mt-[40px] pointer-events-none">
            <div className="bg-white rounded-2xl shadow-[0px_0px_8px_0px_rgba(0,0,0,0.1)] border border-slate-400/30 px-[21px] py-6 flex items-center justify-between gap-3 pointer-events-auto">
              <div className="flex items-center gap-[8px]">
                <div className="shrink-0 size-[48px] flex items-center justify-center">
                  <MedalStarCircleBoldDuotone color="#F8C630" size={48} />
                </div>
                <div className="flex flex-col justify-center translate-y-px">
                  <p className="font-proxima text-slate-500 text-[14px] leading-none mb-[6px]">
                    Spendable Points
                  </p>
                  <div className="flex items-baseline gap-1.5">
                    <p className="font-proxima font-extrabold text-[40.867px] text-slate-900 leading-none tracking-[-1.226px]">
                      {spendablePoints.toLocaleString()}
                    </p>
                    <p className="font-proxima font-semibold text-[24px] text-slate-900 leading-none">
                      XP
                    </p>
                  </div>
                </div>
              </div>
              <motion.button
                onClick={() => navigate(rewardsPath)}
                whileTap={{ scale: 0.95 }}
                transition={{ type: 'spring', stiffness: 400, damping: 25 }}
                className="shrink-0 flex items-center gap-1 h-[34px] px-3 rounded-full border border-slate-200 bg-white text-[13px] font-proxima font-semibold text-slate-700"
              >
                Redeem
                <AltArrowRightOutline color="#64748B" size={14} />
              </motion.button>
            </div>
          </div>
        )}

        {/* ── Filter Chips — they filter your own progress, so members only ── */}
        {user && (
          <div className="pt-4 pb-2 px-4 pointer-events-auto">
            <div className="flex gap-2 overflow-x-auto no-scrollbar">
              {MISSION_FILTERS.map((f) => (
                <button
                  key={f.id}
                  onClick={() => setMissionFilter(f.id)}
                  className={`whitespace-nowrap px-4 h-[30px] flex items-center justify-center rounded-full text-[12px] font-proxima transition-all shrink-0 border ${
                    missionFilter === f.id
                      ? 'bg-white text-primary font-semibold border-primary'
                      : 'bg-white text-slate-500 font-medium border-slate-200'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </header>

      {/* ── Content ── */}
      <div className="px-4 pt-4 pb-28">
        {user ? (
          <MissionsFeed
            missionFilter={missionFilter}
            userId={user.id}
            initialExpandId={initialExpandId}
            onGuestAction={() => navigate(`/sign-up?returnTo=${returnTo}`)}
          />
        ) : (
          // Missions are only served to signed-in users, so guests get an
          // invitation instead of an empty "no missions" list.
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <div className="w-16 h-16 rounded-full bg-primary/10 flex items-center justify-center mb-4">
              <BoltOutline className="w-8 h-8" color="rgb(var(--color-primary))" />
            </div>
            <h2 className="text-md3-body-lg font-bold text-slate-900 mb-1">Sign up to see missions</h2>
            <p className="text-md3-body-md text-slate-500 mb-5 max-w-xs">
              Missions are challenges you complete to earn bonus Points+.
            </p>
            <motion.button
              onClick={() => navigate(`/sign-up?returnTo=${returnTo}`)}
              whileTap={{ scale: 0.95 }}
              transition={{ type: 'spring', stiffness: 400, damping: 25 }}
              className="px-5 h-[40px] rounded-full bg-primary text-white font-proxima font-semibold text-[14px] shadow-sm"
            >
              Create a free account
            </motion.button>
            <button
              onClick={() => navigate(`/sign-in?returnTo=${returnTo}`)}
              className="mt-3 font-proxima font-semibold text-[13px] text-primary"
            >
              I already have an account
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
