import React from 'react'
import { useTranslation } from 'react-i18next'
import { LABEL_TONES } from '../../lib/labelTones'
import { deriveReconciliation, reconciliationTone } from '../../lib/reconciliation'
import type { PortfolioAccountState } from '../../types/api'

interface ReconciliationBadgeProps {
  reconciliation: PortfolioAccountState['reconciliation']
  isClientAuthoritative: boolean
}

/** Compact, fail-closed reconciliation status for a venue-account row. */
export const ReconciliationBadge: React.FC<Readonly<ReconciliationBadgeProps>> = ({
  reconciliation,
  isClientAuthoritative,
}) => {
  const { t } = useTranslation('accounts')
  const presentation = deriveReconciliation(reconciliation, isClientAuthoritative)
  const tone = reconciliationTone(presentation.displayStatus)
  const count = presentation.openDriftMismatchCount ?? 0
  const method = t(`reconciliation.method.${presentation.method}`)
  const reason =
    presentation.incompleteReason === 'tradeBalanceUnavailable'
      ? t('meta.error', { message: 'TradeBalance' })
      : presentation.incompleteReason &&
        t(`reconciliation.incompleteReasons.${presentation.incompleteReason}`)
  const label = reason ?? t(`reconciliation.status.${presentation.displayStatus}`, { count })
  const statusTooltip = t(`reconciliation.statusTooltip.${presentation.displayStatus}`, {
    method,
    count,
  })
  const tooltip = reason ? `${statusTooltip} ${reason}` : statusTooltip
  const wrapping = reason ? 'whitespace-normal' : 'whitespace-nowrap'

  return (
    <span
      title={tooltip}
      aria-label={tooltip}
      data-testid={`reconciliation-badge-${presentation.displayStatus}`}
      className={`inline-flex items-center ${wrapping} rounded-md border px-2 py-1 text-xs font-medium ${LABEL_TONES[tone]}`}
    >
      {label}
    </span>
  )
}
