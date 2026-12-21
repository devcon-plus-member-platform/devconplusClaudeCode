// ── DATABASE TYPES ──────────────────────────────────────────────────────────
// Typed to match the Supabase schema defined in CLAUDE.md §4.
// Generated types will replace this file once `supabase gen types typescript` is run.

export type Region = 'Luzon' | 'Visayas' | 'Mindanao'

export type UserRole = 'member' | 'chapter_officer' | 'hq_admin' | 'super_admin'

export type EventStatus = 'upcoming' | 'ongoing' | 'past'

export type EventCategory =
  | 'meetup'
  | 'workshop'
  | 'code_camp'
  | 'hackathon'
  | 'summit'
  | 'volunteer_training'
  | 'hq_training'
  | 'meeting'
  | 'other'
  // Legacy — still stored on older events, no longer offered for new ones.
  | 'tech_talk'
  | 'brown_bag'
  | 'social'
  | 'networking'

export type DevconCategory = 'devcon' | 'she' | 'kids' | 'campus'

export type EventVisibility = 'public' | 'unlisted' | 'draft'

export type RegistrationStatus = 'pending' | 'approved' | 'rejected' | 'cancelled'

export type PointSource =
  | 'signup'
  | 'event_attendance'
  | 'brown_bag'
  | 'speaking'
  | 'content_like'
  | 'content_share'
  | 'volunteering'
  | 'redemption'
  | 'bonus'
  | 'referral'

export type WorkType = 'remote' | 'onsite' | 'hybrid' | 'full_time' | 'part_time'

export type RewardType = 'digital' | 'physical'

export type ClaimMethod = 'onsite' | 'digital_delivery'

export type NewsCategory = 'devcon' | 'tech_community'

export type RedemptionStatus = 'pending' | 'claimed' | 'cancelled'

// ── TABLE INTERFACES ─────────────────────────────────────────────────────────

export interface Chapter {
  id: string
  name: string
  region: Region
  is_active: boolean
  created_at: string
}

export interface Profile {
  id: string
  full_name: string
  username: string | null
  email: string
  school_or_company: string | null
  chapter_id: string
  role: UserRole
  avatar_url: string | null
  spendable_points: number | null
  lifetime_points: number | null
  referral_code: string | null
  pending_role: string | null
  pending_chapter_id: string | null
  linkedin_url: string | null
  github_url: string | null
  portfolio_url: string | null
  interests: number[] | null
  tech_stack: number[] | null
  community_roles: number[] | null
  is_email_verified: boolean
  auth_uid: string | null
  created_at: string
}

export type UpgradeRequestStatus = 'pending' | 'approved' | 'rejected'

export interface OrganizerUpgradeRequest {
  id: string
  user_id: string
  organizer_code: string
  chapter_id: string | null
  requested_role: 'chapter_officer' | 'hq_admin'
  status: UpgradeRequestStatus
  reviewed_by: string | null
  created_at: string
  reviewed_at: string | null
}

export interface OrganizerCode {
  id: string
  code: string
  chapter_id: string | null
  program_id: string | null
  scope_type: 'chapter' | 'program'
  assigned_role: 'chapter_officer' | 'hq_admin'
  is_active: boolean
  usage_limit: number | null
  usage_count: number
  expires_at: string | null
  created_at: string
}

export interface Event {
  id: string
  chapter_id: string
  title: string
  description: string | null
  location: string | null
  event_date: string | null
  end_date: string | null
  category: EventCategory | null
  devcon_category: DevconCategory | null
  tags: string[]
  visibility: EventVisibility
  is_free: boolean
  ticket_price_php: number
  capacity: number | null
  no_show_buffer: number
  registration_closed: boolean
  points_value: number
  volunteer_points: number
  requires_approval: boolean
  status: EventStatus
  is_featured: boolean
  is_promoted: boolean
  slug: string
  is_chapter_locked: boolean | null
  is_external: boolean | null
  external_registration_url: string | null
  cover_image_url: string | null
  poster_image_url: string | null
  created_by: string
  created_at: string
  /** JSONB: array of CustomFormField objects defined by the officer/admin */
  custom_form_schema: unknown
}

/**
 * The event columns the list endpoints return (GET /api/events and the event
 * attached to each GET /api/registrations/mine row). Screens that need anything
 * else (description, custom questions, pricing, capacity…) load the full event
 * from GET /api/events/slug/:slug, /api/events/:id or /api/events/manage.
 *
 * Hand-mirrored from EVENT_LIST_FIELDS in server/src/events/event-list.fields.ts.
 */
export const EVENT_LIST_FIELDS = [
  'id',
  'slug',
  'title',
  'event_date',
  'end_date',
  'location',
  'category',
  'devcon_category',
  'status',
  'visibility',
  'chapter_id',
  'is_chapter_locked',
  'is_featured',
  'is_promoted',
  'is_external',
  'external_registration_url',
  'registration_closed',
  'requires_approval',
  'points_value',
  'cover_image_url',
] as const satisfies readonly (keyof Event)[]

export type EventListItem = Pick<Event, (typeof EVENT_LIST_FIELDS)[number]>

/** One page of a list plus the full match count. */
export interface Paginated<T> {
  rows: T[]
  total: number
}

export interface EventCapacitySummary {
  capacity: number | null
  no_show_buffer: number
  approved_count: number
  pending_count: number
  effective_cap: number | null
  is_full: boolean
}

/**
 * Outcome of a bulk approve/reject on the organizer registrants screen.
 *
 * Hand-mirrored from `BulkRegistrationResult` in
 * `server/src/registrations/registrations.service.ts` — `@devcon-plus/supabase`
 * is a path alias to this folder, not a package shared with the server, so the
 * two must be kept in sync manually.
 */
export interface BulkRegistrationResult {
  /** How many ids the client sent, before de-duping. */
  requested: number
  /** Ids whose status actually changed. */
  succeeded: string[]
  /** Ids refused before or at the write: `not_in_event` | `invalid_status` | an RPC error. */
  failed: { id: string; reason: string }[]
  /** Ids never attempted because the batch stopped early. */
  skipped: string[]
  /** Why the batch stopped early, if it did. */
  stoppedReason: 'capacity_full' | null
}

/**
 * Response of `POST /api/registrations/:id/revoke` (Revoke Approval).
 * Mirrors `RevokeApprovalResult` in `server/src/registrations/registrations.service.ts`.
 */
export interface RevokeApprovalResult {
  /** True when the in-app notice was saved (it shows in the member's /notifications inbox). */
  notifiedInApp: boolean
  /** True when the member was emailed; false when the email could not be sent. */
  emailed: boolean
}

export interface EventRegistration {
  id: string
  event_id: string
  user_id: string
  status: RegistrationStatus
  qr_code_token: string | null
  checked_in: boolean | null
  registered_at: string
  approved_at: string | null
  /** JSONB: answers keyed by CustomFormField.id */
  form_responses: unknown
}

/**
 * A member's own registration as returned by GET /api/registrations/mine, with
 * its event attached so tickets render without the event being in the events
 * list. `event` is missing on rows created locally before the next refetch.
 */
export interface MyRegistration extends EventRegistration {
  event?: EventListItem | null
}

export interface PointTransaction {
  id: string
  user_id: string
  amount: number
  description: string
  transaction_ref: string
  source: PointSource
  created_at: string
}

export interface Reward {
  id: string
  name: string
  description: string | null
  points_cost: number
  type: RewardType
  claim_method: ClaimMethod
  image_url: string | null
  is_active: boolean
  is_coming_soon: boolean
  stock_remaining: number | null
  max_per_user: number | null
  financial_cost_php: number | null
  deadline: string | null
  created_at: string
}

export interface RewardRedemption {
  id: string
  user_id: string
  reward_id: string
  status: RedemptionStatus
  redeemed_at: string
  claimed_at: string | null
  claim_pin: string | null
}

export interface Job {
  id: string
  title: string
  company: string
  location: string | null
  work_type: WorkType
  description: string | null
  apply_url: string | null
  logo_url: string | null
  is_promoted: boolean
  is_active: boolean
  posted_at: string
}

export interface NewsPost {
  id: string
  title: string
  body: string | null
  category: NewsCategory
  is_featured: boolean
  is_promoted: boolean
  cover_image_url: string | null
  author_id: string | null
  created_at: string
}

export type FeaturedStoryType = 'article' | 'video'

export interface FeaturedStory {
  id: string
  type: FeaturedStoryType
  youtube_id: string
  title: string
  article_url: string | null
  is_active: boolean
  created_at: string
}

export interface Program {
  id: string
  name: string
  theme_id: string | null
  description: string | null
  is_active: boolean
  created_at: string
}

export interface XpTier {
  id: string
  name: string
  label: string
  min_points: number
  max_points: number | null
  badge_color: string | null
  created_at: string
}

export interface VolunteerApplication {
  id: string
  event_id: string
  user_id: string
  phone_number: string | null
  social_media_handle: string | null
  reason: string
  status: 'pending' | 'approved' | 'rejected'
  applied_at: string
  reviewed_by: string | null
  reviewed_at: string | null
}

export interface Referral {
  id: string
  referrer_id: string
  referred_user_id: string
  status: 'pending' | 'confirmed'
  created_at: string
  confirmed_at: string | null
}

// ── Missions (Bounty System) ─────────────────────────────────────────────────

export type MissionDifficulty  = 'easy' | 'medium' | 'hard'
export type MissionStatus      = 'available' | 'claimed'
/** Who can complete a mission:
 *  multi         — every member who completes it earns XP; approving one does NOT lock it
 *  single_winner — first approved submission wins; the mission locks (legacy bounty) */
export type MissionCompletionMode = 'multi' | 'single_winner'
export type SubmissionStatus   = 'pending' | 'approved' | 'rejected'
/** How a member completes a mission:
 *  proof_upload — submits a link for admin review
 *  link         — opens a URL; participation tracked, no submission queue
 *  self_attest  — member clicks "Mark as Done"; admin reviews */
export type SubmissionType     = 'proof_upload' | 'link' | 'self_attest'

export interface Mission {
  id: string
  title: string
  description: string | null
  xp_reward: number
  difficulty: MissionDifficulty
  status: MissionStatus
  completion_mode: MissionCompletionMode
  submission_type: SubmissionType
  github_url: string | null
  is_active: boolean
  created_at: string
  // Global aggregate counts across all members (from the /api/missions read).
  participant_count?: number
  submission_count?: number
}

export interface MissionParticipant {
  mission_id: string
  user_id: string
  joined_at: string
}

export interface MissionSubmission {
  id: string
  mission_id: string
  user_id: string
  pr_link: string
  status: SubmissionStatus
  admin_remarks: string | null
  submitted_at: string
}

/** Response from DELETE /api/users/me and DELETE /api/admin/users/:id. */
export interface DeleteAccountResult {
  /**
   * true:  the Firebase sign-in was deleted, or there wasn't one.
   * false: the data was deleted but the sign-in couldn't be; it stays disabled.
   */
  signInRemoved: boolean
}
