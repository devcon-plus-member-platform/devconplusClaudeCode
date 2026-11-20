import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import {
  ATTENDANCE_PTS,
  AttendanceXpGuide,
  CATEGORY_OPTIONS,
  DEFAULT_VOLUNTEER_POINTS,
  MAX_XP_OFFICER,
  categoryOptionsFor,
} from './eventFormConstants'

afterEach(cleanup)

/** Rows of the guide as [labels, points] pairs, in display order. */
function rows() {
  return screen.getAllByRole('term').map((dt) => [dt.textContent, dt.nextElementSibling?.textContent])
}

describe('ATTENDANCE_PTS', () => {
  it('has the agreed defaults', () => {
    expect(ATTENDANCE_PTS.meetup).toBe(50)
    expect(ATTENDANCE_PTS.workshop).toBe(50)
    expect(ATTENDANCE_PTS.code_camp).toBe(100)
    expect(ATTENDANCE_PTS.hackathon).toBe(150)
    expect(ATTENDANCE_PTS.summit).toBe(200)
    expect(ATTENDANCE_PTS.volunteer_training).toBe(50)
    expect(ATTENDANCE_PTS.hq_training).toBe(100)
    expect(ATTENDANCE_PTS.meeting).toBe(50)
    expect(ATTENDANCE_PTS.other).toBe(100)
    expect(DEFAULT_VOLUNTEER_POINTS).toBe(50)
  })

  it('gives legacy categories the points of the category that replaced them', () => {
    expect(ATTENDANCE_PTS.tech_talk).toBe(ATTENDANCE_PTS.workshop)
    expect(ATTENDANCE_PTS.brown_bag).toBe(ATTENDANCE_PTS.workshop)
    expect(ATTENDANCE_PTS.social).toBe(ATTENDANCE_PTS.meetup)
    expect(ATTENDANCE_PTS.networking).toBe(ATTENDANCE_PTS.meetup)
  })
})

describe('CATEGORY_OPTIONS', () => {
  it('is ordered lowest to highest points', () => {
    const points = CATEGORY_OPTIONS.map((o) => ATTENDANCE_PTS[o.value])
    expect(points).toEqual([...points].sort((a, b) => a - b))
  })
})

describe('categoryOptionsFor', () => {
  it('offers only the current categories for new events', () => {
    expect(categoryOptionsFor(undefined)).toEqual(CATEGORY_OPTIONS)
    expect(categoryOptionsFor('summit')).toEqual(CATEGORY_OPTIONS)
  })

  it("keeps an older event's legacy category visible", () => {
    const options = categoryOptionsFor('tech_talk')
    expect(options).toHaveLength(CATEGORY_OPTIONS.length + 1)
    expect(options.at(-1)).toEqual({ value: 'tech_talk', label: 'Tech Talk (old)' })
  })
})

describe('AttendanceXpGuide', () => {
  it('lists each category on its own row, lowest to highest points', () => {
    render(<AttendanceXpGuide category={undefined} xpCap={MAX_XP_OFFICER} />)
    expect(rows()).toEqual([
      ['Meetup / Geek Up', '50 pts'],
      ['Workshop / Talks', '50 pts'],
      ['Chapter Volunteer Training', '50 pts'],
      ['Meeting', '50 pts'],
      ['Code Camp', '100 pts'],
      ['Internal HQ Training', '100 pts'],
      ['Others', '100 pts'],
      ['Hackathon', '150 pts'],
      ['Summit', '200 pts'],
    ])
    expect(rows().map(([label]) => label)).toEqual(CATEGORY_OPTIONS.map((o) => o.label))
  })

  it('highlights the selected category row', () => {
    render(<AttendanceXpGuide category="summit" xpCap={MAX_XP_OFFICER} />)
    expect(screen.getByText('Summit').className).toContain('text-blue')
    expect(screen.getByText('Hackathon').className).not.toContain('text-blue')
  })

  it('highlights nothing before a category is picked', () => {
    const { container } = render(<AttendanceXpGuide category={undefined} xpCap={MAX_XP_OFFICER} />)
    expect(container.querySelector('.bg-blue\\/10')).toBeNull()
  })

  it('caps the shown points at the role limit, matching the pre-fill', () => {
    render(<AttendanceXpGuide category={undefined} xpCap={100} />)
    expect(rows().map(([, pts]) => pts)).toEqual([
      '50 pts', '50 pts', '50 pts', '50 pts', '100 pts', '100 pts', '100 pts', '100 pts', '100 pts',
    ])
  })

  it('shows the volunteer bonus', () => {
    render(<AttendanceXpGuide category={undefined} xpCap={MAX_XP_OFFICER} />)
    expect(screen.getByText(`Volunteers get +${DEFAULT_VOLUNTEER_POINTS} pts on top of the event's points.`)).toBeTruthy()
  })
})
