import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import {
  ATTENDANCE_PTS,
  AttendanceXpGuide,
  CATEGORY_OPTIONS,
  MAX_XP_OFFICER,
} from './eventFormConstants'

afterEach(cleanup)

/** Rows of the guide as [labels, points] pairs, in display order. */
function rows() {
  return screen.getAllByRole('term').map((dt) => [dt.textContent, dt.nextElementSibling?.textContent])
}

describe('ATTENDANCE_PTS', () => {
  it('has the agreed defaults', () => {
    expect(ATTENDANCE_PTS.tech_talk).toBe(10)
    expect(ATTENDANCE_PTS.social).toBe(10)
    expect(ATTENDANCE_PTS.networking).toBe(10)
    expect(ATTENDANCE_PTS.code_camp).toBe(50)
    expect(ATTENDANCE_PTS.workshop).toBe(150)
    expect(ATTENDANCE_PTS.summit).toBe(300)
  })
})

describe('AttendanceXpGuide', () => {
  it('groups same-value categories into one row, lowest to highest', () => {
    render(<AttendanceXpGuide category={undefined} xpCap={MAX_XP_OFFICER} />)
    expect(rows()).toEqual([
      ['Tech Talk, Social, Networking', '10 pts'],
      ['Code Camp', '50 pts'],
      ['Hackathon, Workshop, Brown Bag', '150 pts'],
      ['Summit', '300 pts'],
    ])
  })

  it('lists every category exactly once', () => {
    render(<AttendanceXpGuide category={undefined} xpCap={MAX_XP_OFFICER} />)
    const listed = screen.getAllByRole('term').flatMap((dt) => (dt.textContent ?? '').split(', '))
    expect(listed.sort()).toEqual(CATEGORY_OPTIONS.map((o) => o.label).sort())
  })

  it('highlights the selected category row', () => {
    render(<AttendanceXpGuide category="summit" xpCap={MAX_XP_OFFICER} />)
    expect(screen.getByText('Summit').className).toContain('text-blue')
    expect(screen.getByText('Tech Talk, Social, Networking').className).not.toContain('text-blue')
  })

  it('highlights nothing before a category is picked', () => {
    const { container } = render(<AttendanceXpGuide category={undefined} xpCap={MAX_XP_OFFICER} />)
    expect(container.querySelector('.bg-blue\\/10')).toBeNull()
  })

  it('caps the shown points at the role limit, matching the pre-fill', () => {
    render(<AttendanceXpGuide category={undefined} xpCap={100} />)
    expect(rows().map(([, pts]) => pts)).toEqual(['10 pts', '50 pts', '100 pts', '100 pts'])
  })
})
