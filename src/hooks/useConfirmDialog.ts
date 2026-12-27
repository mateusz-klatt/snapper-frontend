import React from 'react'
import { noop } from '../lib/noop'

type OpenConfirmOptions = {
  title: string
  message: string
  onConfirm: () => void
  variant?: 'default' | 'danger'
}

type ConfirmDialogState = Required<OpenConfirmOptions> & {
  open: boolean
  pausing: boolean
  waiting: OpenConfirmOptions[]
}

type ConfirmDialogProps = {
  open: boolean
  title: string
  message: string
  variant: 'default' | 'danger'
  onConfirm: () => void
  onCancel: () => void
}

type UseConfirmDialog = {
  openConfirm: (options: OpenConfirmOptions) => void
  dialogProps: ConfirmDialogProps
}

const CLOSED: ConfirmDialogState = {
  open: false,
  title: '',
  message: '',
  variant: 'default',
  onConfirm: noop,
  pausing: false,
  waiting: [],
}

/** Pause after every answer, so a double click can't answer the next question too. */
export const NEXT_CONFIRM_DELAY_MS = 500

const show = (options: OpenConfirmOptions, waiting: OpenConfirmOptions[]): ConfirmDialogState => ({
  variant: 'default',
  ...options,
  open: true,
  pausing: false,
  waiting,
})

const ask = (state: ConfirmDialogState, options: OpenConfirmOptions): ConfirmDialogState =>
  state.open || state.pausing
    ? { ...state, waiting: [...state.waiting, options] }
    : show(options, [])

const endPause = (state: ConfirmDialogState): ConfirmDialogState => {
  const [next, ...waiting] = state.waiting

  return next === undefined ? { ...state, pausing: false } : show(next, waiting)
}

/**
 * State of one confirmation dialog.
 *
 * An open question is never replaced. One that arrives meanwhile, such as a
 * late refusal from the server, waits until the open one is answered. After an
 * answer nothing opens for a moment, not even a question that arrives just then.
 */
export const useConfirmDialog = (): UseConfirmDialog => {
  const [state, setState] = React.useState<ConfirmDialogState>(CLOSED)
  const { pausing, onConfirm } = state

  React.useEffect(() => {
    if (!pausing) return undefined

    const timer = setTimeout(() => setState(endPause), NEXT_CONFIRM_DELAY_MS)

    return () => clearTimeout(timer)
  }, [pausing])

  const openConfirm = React.useCallback(
    (options: OpenConfirmOptions) => setState(prev => ask(prev, options)),
    []
  )

  const close = React.useCallback(
    () => setState(prev => ({ ...prev, open: false, pausing: true })),
    []
  )

  const handleConfirm = React.useCallback(() => {
    close()
    onConfirm()
  }, [close, onConfirm])

  return {
    openConfirm,
    dialogProps: {
      open: state.open,
      title: state.title,
      message: state.message,
      variant: state.variant,
      onConfirm: handleConfirm,
      onCancel: close,
    },
  }
}
