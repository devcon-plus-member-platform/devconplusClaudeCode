// Helpers for long forms (Create / Edit Event): when Save fails validation, take
// the officer straight to the first problem instead of making them hunt for it.
//
// Usage: wrap each field in an element with `{...fieldWrapperProps(name, hasError)}`.
// Wrappers marked invalid get a red label + red input border (see index.css).

const FOCUSABLE =
  'input:not([type="hidden"]):not(:disabled), select:not(:disabled), textarea:not(:disabled), button:not(:disabled), [contenteditable="true"]'

/** Props for a field's wrapper so it can be found and highlighted on error. */
export function fieldWrapperProps(name: string, invalid: boolean) {
  return {
    'data-field': name,
    'data-invalid': invalid ? 'true' : undefined,
  }
}

/**
 * The form a submit event came from. Pass it to scrollToFirstError: the
 * organizer layout mounts each page twice (a hidden mobile copy and the desktop
 * copy), so searching the whole document can land on the hidden copy.
 */
export function formOf(event?: { target?: EventTarget | null }): ParentNode {
  const el = event?.target
  return el instanceof Element ? (el.closest('form') ?? document) : document
}

/**
 * Scrolls to the first field wrapper (in page order, inside `root`) whose name
 * is in `fields` and focuses its first control. Returns false when no wrapper matched.
 */
export function scrollToFirstError(fields: Iterable<string>, root: ParentNode = document): boolean {
  const wanted = new Set(fields)
  if (wanted.size === 0) return false
  const target = Array.from(root.querySelectorAll<HTMLElement>('[data-field]')).find((el) =>
    wanted.has(el.dataset.field ?? ''),
  )
  if (!target) return false
  target.scrollIntoView({ behavior: 'smooth', block: 'center' })
  target.querySelector<HTMLElement>(FOCUSABLE)?.focus({ preventScroll: true })
  return true
}

/** Short summary shown next to the Save button, e.g. "Please fix 2 fields highlighted above." */
export function errorSummary(count: number): string {
  return count === 1
    ? 'Please fix 1 field highlighted above.'
    : `Please fix ${count} fields highlighted above.`
}
