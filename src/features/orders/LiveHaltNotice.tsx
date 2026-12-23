import React from 'react'
import { useTranslation } from 'react-i18next'
import { useLiveSafety } from '../../hooks/useLiveSafety'

/**
 * Says in the summary of a live order that live trading is halted.
 *
 * It only informs. The server decides whether it accepts the order, and an order that
 * reduces a position can still pass a halt.
 */
export const LiveHaltNotice: React.FC = () => {
  const { t } = useTranslation('orders')
  const { mode, latch } = useLiveSafety()

  if (mode.status !== 'halted' && latch.status !== 'latched') return null

  return (
    <p
      role='status'
      className='rounded-lg border border-warning-500/40 bg-warning-500/10 px-3 py-2 text-sm text-warning-700'
    >
      {t('newOrderModal.liveHalted')}
    </p>
  )
}
