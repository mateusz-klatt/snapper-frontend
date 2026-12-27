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
  waiting: [],
}

/** Pause before a waiting question opens, so a double click can't answer it too. */
export const NEXT_CONFIRM_DELAY_MS = 500

const show = (options: OpenConfirmOptions, waiting: OpenConfirmOptions[]): ConfirmDialogState => ({
  variant: 'default',
  ...options,
  open: true,
  waiting,
})

const showNext = (state: ConfirmDialogState): ConfirmDialogState => {
  const [next, ...waiting] = state.waiting

  return state.open || next === undefined ? state : show(next, waiting)
}

/**
 * State of one confirmation dialog.
 *
 * An open question is never replaced. One that arrives meanwhile, such as a
 * late refusal from the server, waits until the open one is answered.
 */
export const useConfirmDialog = (): UseConfirmDialog => {
  const [state, setState] = React.useState<ConfirmDialogState>(CLOSED)

  React.useEffect(() => {
    if (state.open || state.waiting.length === 0) return undefined

    const timer = setTimeout(() => setState(showNext), NEXT_CONFIRM_DELAY_MS)

    return () => clearTimeout(timer)
  }, [state])

  const close = React.useCallback(() => setState(prev => ({ ...prev, open: false })), [])

  const openConfirm = React.useCallback(
    (options: OpenConfirmOptions) =>
      setState(prev =>
        prev.open ? { ...prev, waiting: [...prev.waiting, options] } : show(options, prev.waiting)
      ),
    []
  )

  const { onConfirm } = state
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
