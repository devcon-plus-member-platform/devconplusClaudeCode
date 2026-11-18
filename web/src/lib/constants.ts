export const VOLUNTEER_APPROVAL_POINTS = 35

export const EVENT_XP: Record<string, number> = {
  tech_talk:  10,
  social:     10,
  networking: 10,
  code_camp:  50,
  workshop:   150,
  brown_bag:  150,
  hackathon:  150,
  summit:     300,
}

export const DEFAULT_EVENT_XP = 10
export const VOLUNTEER_BONUS_XP = 100

export const ROLE_DISPLAY_NAMES: Record<string, string> = {
  member:          'Member',
  chapter_officer: 'Chapter Officer',
  hq_admin:        'HQ Admin',
  super_admin:     'Super Admin',
}

export const WORK_TYPE_LABELS: Record<string, string> = {
  remote:    'Remote',
  onsite:    'Onsite',
  hybrid:    'Hybrid',
  full_time: 'Full-time',
  part_time: 'Part-time',
}

export const CATEGORY_LABELS: Record<string, string> = {
  devcon:          'DEVCON',
  tech_community:  'Tech Community',
}

/** DEVCON Philippines' main website, linked from empty states when DEVCON+ has nothing to show. */
export const DEVCON_SITE_URL = 'https://devcon.ph'
export const DEVCON_EVENTS_URL = 'https://devcon.ph/events/'

/** Message shown when an organizer has manually closed registration (events.registration_closed). */
export const REGISTRATION_CLOSED_MESSAGE = 'Registration Closed — this event is already full'
