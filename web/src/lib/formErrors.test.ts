import { afterEach, describe, expect, it, vi } from 'vitest'
import { errorSummary, fieldWrapperProps, formOf, scrollToFirstError } from './formErrors'

// jsdom has no layout engine, so scrollIntoView doesn't exist — stub it per test.
function mountFields(html: string) {
  document.body.innerHTML = html
  const scrolled: string[] = []
  document.querySelectorAll<HTMLElement>('[data-field]').forEach((el) => {
    el.scrollIntoView = vi.fn(() => scrolled.push(el.dataset.field ?? ''))
  })
  return scrolled
}

afterEach(() => {
  document.body.innerHTML = ''
})

describe('fieldWrapperProps', () => {
  it('marks only invalid fields', () => {
    expect(fieldWrapperProps('title', true)).toEqual({ 'data-field': 'title', 'data-invalid': 'true' })
    expect(fieldWrapperProps('title', false)).toEqual({ 'data-field': 'title', 'data-invalid': undefined })
  })
})

describe('scrollToFirstError', () => {
  const form = `
    <div data-field="title"><input id="title" /></div>
    <div data-field="category"><button type="button" id="category">Tech Talk</button></div>
    <div data-field="location"><input id="location" /></div>`

  it('scrolls to the first invalid field in page order, not error order', () => {
    const scrolled = mountFields(form)
    expect(scrollToFirstError(['location', 'category'])).toBe(true)
    expect(scrolled).toEqual(['category'])
    expect(document.activeElement?.id).toBe('category')
  })

  it('focuses the input inside the field', () => {
    mountFields(form)
    scrollToFirstError(['title'])
    expect(document.activeElement?.id).toBe('title')
  })

  it('only searches inside the submitted form (layout mounts the page twice)', () => {
    const scrolled = mountFields(`
      <form id="hidden-copy"><div data-field="title"><input id="hidden-title" /></div></form>
      <form id="visible-copy"><div data-field="title"><input id="visible-title" /></div></form>`)
    const submitted = document.getElementById('visible-copy') as HTMLFormElement
    expect(scrollToFirstError(['title'], formOf({ target: submitted }))).toBe(true)
    expect(scrolled).toEqual(['title'])
    expect(document.activeElement?.id).toBe('visible-title')
  })

  it('falls back to the whole page when there is no event', () => {
    expect(formOf()).toBe(document)
    expect(formOf({ target: null })).toBe(document)
  })

  it('returns false when nothing matches', () => {
    const scrolled = mountFields(form)
    expect(scrollToFirstError([])).toBe(false)
    expect(scrollToFirstError(['volunteer_points'])).toBe(false)
    expect(scrolled).toEqual([])
  })
})

describe('errorSummary', () => {
  it('uses singular and plural wording', () => {
    expect(errorSummary(1)).toBe('Please fix 1 field highlighted above.')
    expect(errorSummary(3)).toBe('Please fix 3 fields highlighted above.')
  })
})
