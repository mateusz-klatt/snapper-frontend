import React from 'react'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import { useFeedCandleLag, type FeedCandleLagRow, type FeedCandleLagStatus } from './feedCandleLag'

const EMPTY_VALUE = '—'

const BADGE_CLASS_BY_STATUS: Record<FeedCandleLagStatus, string> = {
  healthy: 'status-connected',
  elevated: 'status-pending',
  no_reading: 'status-pending',
  behind: 'status-disconnected',
}

function formatDelaySeconds(seconds: number | null, t: TFunction<'health', undefined>): string {
  if (seconds === null) {
    return EMPTY_VALUE
  }

  if (seconds < 60) {
    return t('duration.seconds', { seconds: seconds.toString() })
  }

  return t('duration.minutes', { minutes: (seconds / 60).toFixed(1) })
}

function formatConsumerLag(seconds: number | null, t: TFunction<'health', undefined>): string {
  if (seconds === null) {
    return EMPTY_VALUE
  }

  return t('duration.seconds', { seconds: seconds.toFixed(1) })
}

function formatCompletedThrough(isoTimestamp: string | null): string {
  if (isoTimestamp === null) {
    return EMPTY_VALUE
  }

  return `${isoTimestamp.slice(0, 19).replace('T', ' ')} UTC`
}

function statusLabel(status: FeedCandleLagStatus, t: TFunction<'health', undefined>): string {
  switch (status) {
    case 'healthy':
      return t('candleLag.status.healthy')
    case 'elevated':
      return t('candleLag.status.elevated')
    case 'behind':
      return t('candleLag.status.behind')
    case 'no_reading':
      return t('candleLag.status.noReading')
  }
}

const FeedCandleLagTableRow: React.FC<{ readonly row: FeedCandleLagRow }> = ({ row }) => {
  const { t } = useTranslation('health')

  return (
    <tr>
      <td className='font-mono font-medium'>{row.exchange}</td>
      <td>
        <span className={BADGE_CLASS_BY_STATUS[row.status]}>{statusLabel(row.status, t)}</span>
      </td>
      <td className='font-mono'>{formatDelaySeconds(row.lagSeconds, t)}</td>
      <td className='font-mono'>{formatCompletedThrough(row.completedThrough)}</td>
      <td className='font-mono'>{formatConsumerLag(row.consumerLagSeconds, t)}</td>
      <td className='font-mono'>{row.queueDepth === null ? EMPTY_VALUE : row.queueDepth}</td>
    </tr>
  )
}

export const FeedCandleLagCard: React.FC = () => {
  const { t } = useTranslation('health')
  const rows = useFeedCandleLag()

  return (
    <section
      aria-label={t('candleLag.title')}
      className='rounded-lg border border-dark-600 bg-alpine-50 p-4 space-y-3'
    >
      <div className='space-y-1'>
        <h3 className='text-base font-semibold text-alpine-900'>{t('candleLag.title')}</h3>
        <p className='text-xs text-muted-600'>{t('candleLag.missingHint')}</p>
      </div>
      <div className='overflow-x-auto'>
        <table className='table-auto w-full text-left text-xs'>
          <thead>
            <tr>
              <th>{t('candleLag.columns.exchange')}</th>
              <th>{t('candleLag.columns.status')}</th>
              <th>{t('candleLag.columns.delay')}</th>
              <th>{t('candleLag.columns.completedThrough')}</th>
              <th>{t('candleLag.columns.consumerLag')}</th>
              <th>{t('candleLag.columns.queueDepth')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(row => (
              <FeedCandleLagTableRow key={row.exchange} row={row} />
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
