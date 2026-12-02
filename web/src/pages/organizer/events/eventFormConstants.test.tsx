import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import {
  ATTENDANCE_PTS,
  AttendanceXpGuide,
  CATEGORY_OPTIONS,
  CategoryPicker,
  DEFAULT_VOLUNTEER_POINTS,
  MAX_XP_OFFICER,
  ProgramPicker,
  categoryLabel,
  categoryOptionsFor,
} from './eventFormConstants'

afterEach(cleanup)

/** Category pills as [label, points] pairs, in display order. */
function pills() {
  return screen.getAllByRole('radio').map((pill) => {
    const pts = pill.lastElementChild?.textContent ?? ''
    return [(pill.textContent ?? '').replace(pts, ''), pts]
  })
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
    const points = CATEGORY_OPTIONS.filter((o) => o.value !== 'other').map((o) => ATTENDANCE_PTS[o.value])
    expect(points).toEqual([...points].sort((a, b) => a - b))
  })

  it('puts Others last', () => {
    expect(CATEGORY_OPTIONS.at(-1)?.value).toBe('other')
  })

  it('offers every category exactly once', () => {
    const values = CATEGORY_OPTIONS.map((o) => o.value)
    expect(new Set(values).size).toBe(values.length)
    expect(values).toHaveLength(9)
  })
})

describe('categoryOptionsFor', () => {
  it('offers only the current categories for new events', () => {
    expect(categoryOptionsFor(undefined)).toEqual(CATEGORY_OPTIONS)
    expect(categoryOptionsFor('summit')).toEqual(CATEGORY_OPTIONS)
  })

  it("keeps an older event's legacy category visible, marked (old)", () => {
    const options = categoryOptionsFor('tech_talk')
    expect(options).toHaveLength(CATEGORY_OPTIONS.length + 1)
    expect(options.at(-1)).toEqual({ value: 'tech_talk', label: 'Tech Talk (old)' })
  })
})

describe('categoryLabel', () => {
  it('names current and legacy categories', () => {
    expect(categoryLabel('volunteer_training')).toBe('Chapter Volunteer Training')
    expect(categoryLabel('brown_bag')).toBe('Brown Bag')
  })
})

describe('CategoryPicker', () => {
  it('shows every category with its points, lowest to highest, Others last', () => {
    render(<CategoryPicker value={undefined} onChange={() => {}} xpCap={MAX_XP_OFFICER} />)
    expect(pills()).toEqual([
      ['Meetup / Geek Up', '50 pts'],
      ['Workshop / Talks', '50 pts'],
      ['Chapter Volunteer Training', '50 pts'],
      ['Meeting', '50 pts'],
      ['Code Camp', '100 pts'],
      ['Internal HQ Training', '100 pts'],
      ['Hackathon', '150 pts'],
      ['Summit', '200 pts'],
      ['Others', '100 pts'],
    ])
  })

  it('marks only the selected category as checked', () => {
    render(<CategoryPicker value="summit" onChange={() => {}} xpCap={MAX_XP_OFFICER} />)
    const checked = screen.getAllByRole('radio').filter((pill) => pill.getAttribute('aria-checked') === 'true')
    expect(checked).toHaveLength(1)
    expect(checked[0].textContent).toContain('Summit')
  })

  it('reports the picked category', () => {
    const onChange = vi.fn()
    render(<CategoryPicker value={undefined} onChange={onChange} xpCap={MAX_XP_OFFICER} />)
    fireEvent.click(screen.getByRole('radio', { name: /Hackathon/ }))
    expect(onChange).toHaveBeenCalledWith('hackathon')
  })

  it('caps the shown points at the role limit, matching the pre-fill', () => {
    render(<CategoryPicker value={undefined} onChange={() => {}} xpCap={100} />)
    expect(pills().find(([label]) => label === 'Summit')?.[1]).toBe('100 pts')
  })

  it("keeps an older event's legacy category visible and selected", () => {
    render(<CategoryPicker value="networking" onChange={() => {}} xpCap={MAX_XP_OFFICER} />)
    expect(screen.getByRole('radio', { name: /Networking \(old\)/ }).getAttribute('aria-checked')).toBe('true')
  })
})

describe('ProgramPicker', () => {
  it('marks only the selected program as checked and reports picks', () => {
    const onChange = vi.fn()
    render(<ProgramPicker value="kids" onChange={onChange} />)
    const checked = screen.getAllByRole('radio').filter((pill) => pill.getAttribute('aria-checked') === 'true')
    expect(checked.map((pill) => pill.textContent)).toEqual(['DEVCON Kids'])
    fireEvent.click(screen.getByRole('radio', { name: '#SheIsDEVCON' }))
    expect(onChange).toHaveBeenCalledWith('she')
  })
})

describe('AttendanceXpGuide', () => {
  it('confirms the suggested points for the selected category', () => {
    const { container } = render(<AttendanceXpGuide category="summit" xpCap={MAX_XP_OFFICER} />)
    expect(container.textContent).toBe(
      `Suggested for Summit: 200 pts. Volunteers get +${DEFAULT_VOLUNTEER_POINTS} pts on top.`,
    )
  })

  it('prompts for a category before one is picked', () => {
    const { container } = render(<AttendanceXpGuide category={undefined} xpCap={MAX_XP_OFFICER} />)
    expect(container.textContent).toBe(
      `Pick a category to fill in its suggested points. Volunteers get +${DEFAULT_VOLUNTEER_POINTS} pts on top.`,
    )
  })

  it('caps the suggestion at the role limit, matching the pre-fill', () => {
    const { container } = render(<AttendanceXpGuide category="summit" xpCap={100} />)
    expect(container.textContent).toContain('Suggested for Summit: 100 pts.')
  })
})
