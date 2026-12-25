import React from 'react'
import { useTranslation } from 'react-i18next'
import { useLiveSafety } from '../../hooks/useLiveSafety'
import type { HaltLatchDisplayState, TradingModeDisplayState } from '../../lib/liveSafetyTruth'

type LiveNoticeKey =
  'newOrderModal.liveHalted' | 'newOrderModal.liveReduceOnly' | 'newOrderModal.liveSafetyUnknown'

const resolveNoticeKey = (
  modeStatus: TradingModeDisplayState['status'],
  latchStatus: HaltLatchDisplayState['status']
): LiveNoticeKey | null => {
  if (modeStatus === 'halted' || latchStatus === 'latched') {
    return 'newOrderModal.liveHalted'
  }

  if (modeStatus === 'reduce_only') {
    return 'newOrderModal.liveReduceOnly'
  }

  if (modeStatus === 'unknown' || latchStatus === 'unknown') {
    return 'newOrderModal.liveSafetyUnknown'
  }

  return null
}

/**
 * Warns in the summary of a live order when live trading is halted, reduce-only,
 * or cannot be read.
 *
 * It only informs. The server decides whether it accepts the order, and an order that
 * reduces a position can still pass a halt or reduce-only mode.
 */
export const LiveHaltNotice: React.FC = () => {
  const { t } = useTranslation('orders')
  const { mode, latch } = useLiveSafety()
  const noticeKey = resolveNoticeKey(mode.status, latch.status)

  if (noticeKey === null) return null

  return (
    <p
      role='status'
      className='rounded-lg border border-warning-500/40 bg-warning-500/10 px-3 py-2 text-sm text-warning-700'
    >
      {t(noticeKey)}
    </p>
  )
}
