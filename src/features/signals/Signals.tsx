import React, { useState } from 'react'
import { Download } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useAppStore } from '../../stores/app'
import { SignalCardSkeleton } from '../../components/Skeleton'
import { ThemeSelect } from '../../components/ThemeSelect'
import { exportToCSV } from '../../lib/csvExport'
import { EmptyState } from '../../components/ui'
import { useSignals } from '../../hooks/queries/signals'
import { formatDate } from '../../lib/dateFormat'
import type { AppLocale } from '../../i18n/types'
import type { Signal } from '../../types/entities'
import { TargetBadge } from './TargetBadge'
import { signalPrice, targetDirection, targetQuantity } from './target'

const SignalCard: React.FC<{ signal: Signal }> = ({ signal }) => {
  const { t, i18n } = useTranslation('signals')
  const asOf = useAppStore(s => s.asOf)

  const formatTime = (date: Date) => {
    const now = asOf ? new Date(asOf) : new Date()
    const diffMs = now.getTime() - date.getTime()
    const diffMins = Math.floor(diffMs / 60000)

    if (diffMins < 1) return t('time.justNow')
    if (diffMins < 60) return t('time.minutesAgo', { count: diffMins })
    if (diffMins < 1440) return t('time.hoursAgo', { count: Math.floor(diffMins / 60) })

    return formatDate(date, i18n.language as AppLocale)
  }

  return (
    <div className='rounded-2xl border border-dark-600 bg-alpine-50 p-5 transition-colors hover:border-muted-400'>
      <div className='flex flex-wrap items-center justify-between gap-2 mb-3'>
        <div className='flex min-w-0 flex-wrap items-center gap-2'>
          <span className='font-semibold text-alpine-900'>{signal.instrument}</span>
          <TargetBadge signal={signal} />
          {signal.strategyName && (
            <span className='max-w-full break-all rounded-md bg-info-50 px-2 py-1 text-xs text-info-600'>
              {signal.strategyName}
            </span>
          )}
          {Boolean(signal.aiReviewPublicId) && (
            <span
              data-testid='signal-ai-reviewed-badge'
              className='rounded-md bg-brand-50 px-2 py-1 text-xs font-medium text-brand-700'
            >
              {t('card.aiReviewed')}
            </span>
          )}
        </div>
        <div className='text-xs text-muted-500'>{formatTime(signal.firedAt)}</div>
      </div>
      <div className='grid grid-cols-2 gap-3 text-sm mb-3 sm:grid-cols-3'>
        <div>
          <div className='text-muted-500'>{t('card.target')}</div>
          <div className='break-words font-mono text-alpine-900'>{targetQuantity(signal)}</div>
        </div>
        <div>
          <div className='text-muted-500'>{t('card.price')}</div>
          <div className='break-words font-mono text-alpine-900'>
            {signal.price == null ? t('card.noPrice') : signalPrice(signal, signal.price)}
          </div>
        </div>
        <div>
          <div className='text-muted-500'>{t('card.exchange')}</div>
          <div className='text-xs font-mono text-alpine-900'>{signal.exchange}</div>
        </div>
      </div>
      {signal.reason && (
        <div className='rounded-lg border border-dark-600 bg-dark-700 p-2 text-xs text-muted-700'>
          <div className='mb-1 text-muted-500'>{t('card.reason')}</div>
          {signal.reason}
        </div>
      )}
    </div>
  )
}

export const Signals: React.FC = () => {
  const { t } = useTranslation('signals')
  const [strategyFilter, setStrategyFilter] = useState<string>('all')
  const { data: signals = [], isLoading } = useSignals(
    strategyFilter === 'all' ? undefined : strategyFilter,
    50
  )
  const availableStrategies = Array.from(
    new Set(signals.map(signal => signal.strategyName).filter(Boolean))
  )
  const filteredSignals = signals.filter(
    signal =>
      Number.isFinite(signal.strength) &&
      (strategyFilter === 'all' || signal.strategyName === strategyFilter)
  )
  const totalSignals = filteredSignals.length
  const counts = { long: 0, short: 0, flat: 0 }

  for (const signal of filteredSignals) counts[targetDirection(signal)] += 1

  const handleExport = () => {
    const headers = [
      'instrument',
      'exchange',
      'side',
      'strength',
      'strategy',
      'price',
      'reason',
      'fired_at',
    ]
    const rows = filteredSignals.map(s => [
      s.instrument,
      s.exchange,
      s.side,
      String(s.strength),
      s.strategyName ?? '',
      s.price == null ? '' : String(s.price),
      s.reason,
      s.firedAt.toISOString(),
    ])

    exportToCSV('signals.csv', headers, rows)
  }

  if (isLoading) {
    return (
      <div className='space-y-6'>
        <h2 className='text-xl font-semibold text-alpine-900'>{t('page.title')}</h2>
        <div className='grid grid-cols-1 lg:grid-cols-2 gap-4'>
          {Array.from({ length: 4 }, (_, i) => (
            <SignalCardSkeleton key={`signal-skeleton-${i}`} />
          ))}
        </div>
      </div>
    )
  }

  return (
    <div className='space-y-6'>
      <div className='flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4'>
        <h2 className='text-xl font-semibold text-alpine-900'>{t('page.title')}</h2>
        <div className='flex items-center gap-3'>
          <ThemeSelect
            value={strategyFilter}
            onChange={setStrategyFilter}
            options={[
              { value: 'all', label: t('filters.allStrategies') },
              ...availableStrategies.map(s => ({
                value: String(s),
                label: String(s),
              })),
            ]}
          />
          <button
            type='button'
            onClick={handleExport}
            className='flex items-center gap-1.5 px-3 py-1.5 text-sm rounded-lg border border-dark-600 text-muted-700 hover:bg-dark-700 transition-colors'
            disabled={filteredSignals.length === 0}
          >
            <Download className='w-4 h-4' />
            {t('actions.export')}
          </button>
        </div>
      </div>
      <div className='grid grid-cols-2 sm:grid-cols-4 gap-3'>
        <div className='rounded-xl border border-dark-600 bg-alpine-50 p-4 text-center'>
          <div className='text-2xl font-bold text-alpine-900'>{totalSignals}</div>
          <div className='text-xs text-muted-500'>{t('stats.total')}</div>
        </div>
        <div className='rounded-xl border border-dark-600 bg-alpine-50 p-4 text-center'>
          <div className='text-2xl font-bold text-rising-800'>{counts.long}</div>
          <div className='text-xs text-muted-500'>{t('stats.long')}</div>
        </div>
        <div className='rounded-xl border border-dark-600 bg-alpine-50 p-4 text-center'>
          <div className='text-2xl font-bold text-falling-800'>{counts.short}</div>
          <div className='text-xs text-muted-500'>{t('stats.short')}</div>
        </div>
        <div className='rounded-xl border border-dark-600 bg-alpine-50 p-4 text-center'>
          <div className='text-2xl font-bold text-alpine-900'>{counts.flat}</div>
          <div className='text-xs text-muted-500'>{t('stats.flat')}</div>
        </div>
      </div>
      {filteredSignals.length === 0 ? (
        <EmptyState
          icon={<span className='text-4xl'>📡</span>}
          title={t('empty.title')}
          message={t('empty.message')}
        />
      ) : (
        <div className='grid grid-cols-1 lg:grid-cols-2 gap-4'>
          {filteredSignals.map((signal, index) => (
            <SignalCard key={signal.publicId ?? `signal-${index}`} signal={signal} />
          ))}
        </div>
      )}
    </div>
  )
}
