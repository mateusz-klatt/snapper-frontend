import React from 'react'
import { useTranslation } from 'react-i18next'
import { liveGuardMessageKey } from '../lib/api/liveGuard'
import type { useConfirmDialog } from './useConfirmDialog'

type OpenConfirm = ReturnType<typeof useConfirmDialog>['openConfirm']
type LiveGuardPrompt = (error: unknown, name: string, stopAnyway: () => void) => boolean

/**
 * Ask whether to stop a live strategy that the server refused to stop.
 *
 * The returned function answers `false` when the error is something else, so
 * the caller can report it in its usual way.
 */
export const useLiveGuardPrompt = (openConfirm: OpenConfirm): LiveGuardPrompt => {
  const { t } = useTranslation('common')

  return React.useCallback(
    (error, name, stopAnyway) => {
      const messageKey = liveGuardMessageKey(error)

      if (messageKey === null) return false

      openConfirm({
        title: t('liveGuard.title', { name }),
        message: t(messageKey),
        variant: 'danger',
        onConfirm: stopAnyway,
      })

      return true
    },
    [openConfirm, t]
  )
}
