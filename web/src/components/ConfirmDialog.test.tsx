import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import ConfirmDialog from './ConfirmDialog'

afterEach(cleanup)

function renderCriticalDialog(overrides: Partial<Parameters<typeof ConfirmDialog>[0]> = {}) {
  const onConfirm = vi.fn()
  const onCancel = vi.fn()
  render(
    <ConfirmDialog
      title="Delete your account?"
      confirmLabel="Yes, Delete"
      acknowledgement="I understand this can't be undone"
      typeToConfirm="juan_dc"
      typeToConfirmLabel="To confirm, type your username"
      onConfirm={onConfirm}
      onCancel={onCancel}
      {...overrides}
    />,
  )
  return {
    onConfirm,
    onCancel,
    // Looked up on use: the label changes to the loading label while working.
    confirmButton: () => screen.getByRole('button', { name: 'Yes, Delete' }),
    checkbox: screen.getByRole('checkbox'),
    input: screen.getByLabelText(/To confirm, type your username/),
  }
}

describe('ConfirmDialog — type to confirm', () => {
  it('stays locked until the box is ticked AND the value is typed', () => {
    const { confirmButton, checkbox, input, onConfirm } = renderCriticalDialog()
    expect(confirmButton()).toBeDisabled()

    fireEvent.click(checkbox)
    expect(confirmButton()).toBeDisabled()

    fireEvent.change(input, { target: { value: 'juan' } })
    expect(confirmButton()).toBeDisabled()

    fireEvent.change(input, { target: { value: 'juan_dc' } })
    expect(confirmButton()).toBeEnabled()

    fireEvent.click(confirmButton())
    expect(onConfirm).toHaveBeenCalledTimes(1)
  })

  it('stays locked when the value is typed but the box is not ticked', () => {
    const { confirmButton, input } = renderCriticalDialog()
    fireEvent.change(input, { target: { value: 'juan_dc' } })
    expect(confirmButton()).toBeDisabled()
  })

  it('accepts a leading @ and different letter case', () => {
    const { confirmButton, checkbox, input } = renderCriticalDialog()
    fireEvent.click(checkbox)
    fireEvent.change(input, { target: { value: ' @Juan_DC ' } })
    expect(confirmButton()).toBeEnabled()
  })

  it('never unlocks when the value to type is empty', () => {
    const { confirmButton, checkbox, input } = renderCriticalDialog({ typeToConfirm: '' })
    fireEvent.click(checkbox)
    fireEvent.change(input, { target: { value: '' } })
    expect(confirmButton()).toBeDisabled()
  })

  it('locks everything while the action runs', () => {
    const { checkbox, input } = renderCriticalDialog({ loading: true, loadingLabel: 'Deleting…' })
    expect(screen.getByRole('button', { name: 'Deleting…' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled()
    expect(checkbox).toBeDisabled()
    expect(input).toBeDisabled()
  })

  it('shows the error inside the dialog', () => {
    renderCriticalDialog({ error: 'The account could not be deleted.' })
    expect(screen.getByRole('alert')).toHaveTextContent('The account could not be deleted.')
  })
})

describe('ConfirmDialog — without type to confirm', () => {
  it('confirms straight away, with no text field', () => {
    const onConfirm = vi.fn()
    render(<ConfirmDialog title="Remove code?" confirmLabel="Remove" onConfirm={onConfirm} onCancel={vi.fn()} />)
    expect(screen.queryByRole('textbox')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
    expect(onConfirm).toHaveBeenCalledTimes(1)
  })
})
