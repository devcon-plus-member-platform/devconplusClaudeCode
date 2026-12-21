import { useId, useState } from 'react'
import { createPortal } from 'react-dom'
import { DangerTriangleOutline } from 'solar-icon-set'
import { matchesConfirmation } from '../lib/validation'

interface Props {
  title: string
  /** Optional secondary line. Defaults to the irreversible-action warning when omitted. */
  message?: string
  confirmLabel?: string
  cancelLabel?: string
  /** `danger` → red confirm button (destructive), `primary` → blue confirm button. */
  tone?: 'danger' | 'primary'
  /** Disables both buttons and shows a working label while an async action runs. */
  loading?: boolean
  /** Confirm-button text while `loading`. */
  loadingLabel?: string
  /**
   * When set, renders a required checkbox with this label and keeps the confirm
   * button disabled until it is ticked. For actions whose blast radius warrants
   * a deliberate second beat — e.g. approving 40+ registrants in one tap.
   */
  acknowledgement?: string
  /** Bullet list under the message, e.g. everything the action deletes. */
  details?: string[]
  /**
   * For critical, irreversible actions (e.g. deleting an account). Adds a red
   * warning header and, as the last step, a field the person must fill with this
   * exact value (e.g. the username) before the confirm button enables. Matching
   * ignores case, surrounding spaces and a leading "@". An empty value never
   * matches, so the action stays locked.
   */
  typeToConfirm?: string
  /** Text before the value to type. Defaults to "To confirm, type". */
  typeToConfirmLabel?: string
  /** Shown inside the dialog, e.g. when the action failed and can be retried. */
  error?: string | null
  onConfirm: () => void
  onCancel: () => void
}

/**
 * Reusable confirmation popup (admin, organizer and member). Matches the look of the original
 * inline `ConfirmDelete` (centered card, dimmed backdrop) so confirmations are
 * consistent across the admin panel. Rendered through a portal so it sits above
 * any scroll/overflow container.
 */
export default function ConfirmDialog({
  title,
  message = 'This action cannot be undone.',
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  tone = 'danger',
  loading = false,
  loadingLabel = 'Working…',
  acknowledgement,
  details,
  typeToConfirm,
  typeToConfirmLabel = 'To confirm, type',
  error,
  onConfirm,
  onCancel,
}: Props) {
  const [acknowledged, setAcknowledged] = useState(false)
  const [typed, setTyped] = useState('')
  const inputId = useId()

  const critical = typeToConfirm !== undefined
  const typedMatches = critical && matchesConfirmation(typed, typeToConfirm)
  const confirmBlocked =
    loading ||
    (Boolean(acknowledgement) && !acknowledged) ||
    (critical && !typedMatches)

  return createPortal(
    // `m-auto` on the card (not items-center) keeps the top reachable when the
    // card is taller than the screen, e.g. with a phone keyboard open.
    <div
      className="fixed inset-0 z-[80] flex overflow-y-auto bg-black/30 p-4"
      onClick={loading ? undefined : onCancel}
    >
      <div
        role="dialog"
        aria-modal="true"
        className="m-auto bg-white rounded-2xl p-6 w-80 max-w-[90vw] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {critical ? (
          <div className="flex flex-col items-center text-center mb-3">
            <div className="w-12 h-12 rounded-full bg-red/10 flex items-center justify-center mb-3">
              <DangerTriangleOutline color="#EF4444" width={26} height={26} />
            </div>
            <p className="text-md3-title-md font-bold text-red">{title}</p>
          </div>
        ) : (
          <p className="text-md3-body-md text-slate-700 mb-1 font-semibold">{title}</p>
        )}
        {message && (
          <p
            className={`text-md3-label-md ${critical ? 'text-slate-500' : 'text-slate-400'} ${
              details?.length ? 'mb-3' : 'mb-5'
            }`}
          >
            {message}
          </p>
        )}
        {details && details.length > 0 && (
          <ul className="mb-5 space-y-1.5 rounded-xl bg-red/5 border border-red/20 px-3 py-2.5">
            {details.map((detail) => (
              <li key={detail} className="flex gap-2 text-md3-label-md text-slate-700">
                <span aria-hidden="true" className="mt-[7px] w-1 h-1 rounded-full bg-red shrink-0" />
                <span>{detail}</span>
              </li>
            ))}
          </ul>
        )}
        {error && (
          <p
            role="alert"
            className="mb-4 text-md3-label-md text-red bg-red/5 border border-red/20 rounded-lg px-3 py-2"
          >
            {error}
          </p>
        )}
        {acknowledgement && (
          <label className="flex items-start gap-2.5 mb-5 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={acknowledged}
              onChange={(e) => setAcknowledged(e.target.checked)}
              disabled={loading}
              className={`w-4 h-4 mt-0.5 shrink-0 cursor-pointer ${
                critical ? 'accent-[#EF4444]' : 'accent-[#1152D4]'
              }`}
            />
            <span className="text-md3-label-md text-slate-700 font-semibold">{acknowledgement}</span>
          </label>
        )}
        {critical && (
          <div className="mb-5">
            <label htmlFor={inputId} className="block text-md3-label-md text-slate-700 mb-1.5">
              {typeToConfirmLabel}{' '}
              <span className="font-bold text-slate-900 break-all">{typeToConfirm}</span>
            </label>
            <input
              id={inputId}
              type="text"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              disabled={loading}
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              className={`w-full px-3 py-2.5 rounded-xl border text-md3-body-md text-slate-900 focus:outline-none focus:ring-2 disabled:opacity-60 ${
                typedMatches
                  ? 'border-green focus:ring-green/20'
                  : 'border-slate-200 focus:border-red focus:ring-red/20'
              }`}
            />
          </div>
        )}
        <div className="flex gap-2">
          <button
            onClick={onCancel}
            disabled={loading}
            className="flex-1 py-2 border border-slate-200 rounded-xl text-md3-body-md text-slate-600 font-semibold hover:bg-slate-50 disabled:opacity-50"
          >
            {cancelLabel}
          </button>
          <button
            onClick={onConfirm}
            disabled={confirmBlocked}
            className={`flex-1 py-2 text-white rounded-xl text-md3-body-md font-bold transition-opacity disabled:opacity-60 ${
              tone === 'danger' ? 'bg-red hover:opacity-90' : 'bg-blue hover:bg-blue-dark'
            }`}
          >
            {loading ? loadingLabel : confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
