import React, { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Badge } from '../../components/ui'
import { formatDateTime } from '../../lib/dateFormat'
import type { AppLocale } from '../../i18n/types'
import { tokenExpiryState } from './tokenExpiry'

interface DelegateTokenExpiryProps {
  isActive: boolean
  expiresAt: string | null | undefined
  nowMs?: number
  researcher?: boolean
}

export function DelegateTokenExpiry({
  isActive,
  expiresAt,
  nowMs,
  researcher = false,
}: Readonly<DelegateTokenExpiryProps>): React.ReactElement {
  const { t, i18n } = useTranslation('aiIntegration')
  const [renderedAt] = useState(() => Date.now())
  const state = tokenExpiryState(isActive, expiresAt, nowMs ?? renderedAt)

  if (state === 'inactive') {
    return <span className='text-muted-600'>{t('list.tokenExpiry.inactive')}</span>
  }

  if (state === 'none') {
    const noneHint = t(researcher ? 'researchers.noTokenHint' : 'list.tokenExpiry.noneHint')

    return (
      <span className='text-muted-600' title={noneHint}>
        {t('list.tokenExpiry.none')}
        <span className='sr-only'>{` ${noneHint}`}</span>
      </span>
    )
  }

  const when = formatDateTime(new Date(expiresAt as string), i18n.language as AppLocale)

  if (state === 'ok') {
    return <span className='text-muted-600'>{when}</span>
  }

  const label = state === 'expired' ? t('list.tokenExpiry.expired') : t('list.tokenExpiry.soon')
  const hint = t(researcher ? 'researchers.rotateHint' : 'list.tokenExpiry.rotateHint')

  return (
    <span className='inline-flex items-center gap-2' title={hint}>
      <Badge
        variant={state === 'expired' ? 'destructive' : 'outline'}
        className={
          state === 'soon'
            ? 'whitespace-nowrap bg-warning-50 text-warning-800'
            : 'whitespace-nowrap'
        }
      >
        {label}
      </Badge>
      <span className='text-muted-600'>{when}</span>
      <span className='sr-only'>{hint}</span>
    </span>
  )
}
