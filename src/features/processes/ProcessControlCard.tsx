import React from 'react'
import clsx from 'clsx'
import { useTranslation } from 'react-i18next'
import type { HeartbeatData } from '../../hooks/useHeartbeats'
import { LoadingSpinner } from '../../components/ui'
import { formatDurationMs } from '../../lib/duration'
import { formatTime } from '../../lib/dateFormat'
import { useContainerName } from '../../hooks/useContainerName'
import { LABEL_TONES } from '../../lib/labelTones'
import type { AppLocale } from '../../i18n/types'

interface ProcessControlCardProps {
  title: string
  description: string
  status: 'running' | 'stopped' | 'error'
  statusBadge?: string
  details?: Record<string, unknown> | undefined
  onStart: () => void
  onStop: () => void
  onRestart?: () => void
  isStarting?: boolean
  isStopping?: boolean
  isRestarting?: boolean
  readOnly?: boolean | undefined
  managedRemotely?: boolean | undefined
  enabled?: boolean | undefined
  coordinator?: string | null | undefined
  coordinatorLabel?: string | null | undefined
  heartbeat?: HeartbeatData | undefined
}

const formatDetailKey = (key: string): string =>
  key.replaceAll('_', ' ').replace(/^\w/, c => c.toUpperCase())

const formatDetailValue = (value: unknown): string => {
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    const str = String(value)

    return str.charAt(0).toUpperCase() + str.slice(1)
  }

  return JSON.stringify(value)
}

const HeartbeatIndicator: React.FC<{ heartbeat: HeartbeatData }> = ({ heartbeat }) => {
  const { t, i18n } = useTranslation('processes')
  const color = heartbeat.healthy ? 'text-accent-700' : 'text-loss-700'
  const dot = heartbeat.healthy ? 'bg-accent-400' : 'bg-loss-400'
  const reopensAt =
    heartbeat.market_closed && heartbeat.next_open
      ? formatTime(new Date(heartbeat.next_open), i18n.language as AppLocale)
      : null

  return (
    <div className='flex flex-col items-end gap-1'>
      <div className={clsx('flex items-center gap-1.5 text-xs', color)}>
        <span className={clsx('w-1.5 h-1.5 rounded-full shrink-0', dot)} />
        <span>
          {t(`card.status.${heartbeat.status}`, { defaultValue: heartbeat.status })}
          {!heartbeat.market_closed && heartbeat.lag_ms !== undefined && (
            <span className='ml-1'>({formatDurationMs(heartbeat.lag_ms)})</span>
          )}
        </span>
      </div>
      {heartbeat.market_closed && (
        <span className={clsx('px-2 py-1 rounded-md text-xs font-medium', LABEL_TONES.warning)}>
          {t('card.marketClosed')}
          {reopensAt && <span className='ml-1'>{t('card.reopensAt', { time: reopensAt })}</span>}
        </span>
      )}
    </div>
  )
}

export const ProcessControlCard: React.FC<Readonly<ProcessControlCardProps>> = ({
  title,
  description,
  status,
  statusBadge,
  details,
  onStart,
  onStop,
  onRestart = () => {},
  isStarting = false,
  isStopping = false,
  isRestarting = false,
  readOnly = false,
  managedRemotely = false,
  enabled = false,
  coordinator,
  coordinatorLabel,
  heartbeat,
}) => {
  const { t } = useTranslation('processes')
  const containerName = useContainerName()
  const isRunning = status === 'running'
  const controlsBusy = isStarting || isStopping || isRestarting
  const statusColor = {
    running: LABEL_TONES.success,
    stopped: LABEL_TONES.neutral,
    error: LABEL_TONES.danger,
  }[status]

  return (
    <div className='bg-alpine-50 border border-dark-600 rounded-2xl p-6 flex flex-col gap-4'>
      {}
      <div className='flex flex-wrap items-start justify-between gap-3'>
        <div className='min-w-[12rem] flex-1'>
          <h3 className='text-lg font-semibold text-alpine-900 break-words leading-snug'>
            {title}
          </h3>
          {description && (
            <p className='text-sm text-muted-600 mt-1 break-words line-clamp-2'>{description}</p>
          )}
        </div>
        <div className='flex flex-col items-end gap-1 shrink-0'>
          <div className='flex items-center gap-1.5'>
            <span className={clsx('px-2 py-1 rounded-md text-xs font-medium', statusColor)}>
              {t(`card.status.${status}`, { defaultValue: status })}
            </span>
            {statusBadge && (
              <span className={clsx('px-2 py-1 rounded-md text-xs font-medium', LABEL_TONES.info)}>
                {statusBadge}
              </span>
            )}
          </div>
          {heartbeat && <HeartbeatIndicator heartbeat={heartbeat} />}
        </div>
      </div>
      {}
      {details && (
        <div className='space-y-1'>
          {Object.entries(details).map(([key, value]) => (
            <div key={key} className='flex gap-2 text-xs'>
              <span className='text-muted-500 font-medium shrink-0'>
                {t(`card.detail.${key}`, { defaultValue: formatDetailKey(key) })}:
              </span>
              <span className='text-muted-600 break-all'>{formatDetailValue(value)}</span>
            </div>
          ))}
        </div>
      )}
      {}
      <div className='mt-auto pt-2 border-t border-dark-600'>
        {managedRemotely && (
          <p
            className='flex items-center gap-1.5 text-xs text-muted-500 mb-2'
            data-testid='managed-remotely-notice'
          >
            <span className='w-1.5 h-1.5 rounded-full bg-info-400 shrink-0' />
            {t('card.managedRemotely', {
              coordinator: containerName(
                coordinatorLabel ?? coordinator ?? t('card.remoteCoordinatorUnknown')
              ),
            })}
          </p>
        )}
        <div className='flex space-x-2'>
          {isRunning ? (
            <button
              type='button'
              onClick={onStop}
              disabled={controlsBusy || readOnly}
              className={clsx(
                'flex-1 px-4 py-2 rounded-md text-sm font-medium transition-colors',
                controlsBusy || readOnly
                  ? 'bg-loss-400/20 text-loss-700 cursor-not-allowed'
                  : 'bg-danger-600 text-white hover:bg-danger-700'
              )}
            >
              {isStopping ? (
                <>
                  <LoadingSpinner size='sm' className='inline-block mr-2' />
                  {t('card.stopping')}
                </>
              ) : (
                t('card.stop')
              )}
            </button>
          ) : (
            <button
              type='button'
              onClick={onStart}
              disabled={controlsBusy || readOnly}
              className={clsx(
                'flex-1 px-4 py-2 rounded-md text-sm font-medium transition-colors',
                controlsBusy || readOnly
                  ? 'bg-accent-400/20 text-accent-700 cursor-not-allowed'
                  : 'bg-success-600 text-white hover:bg-success-700'
              )}
            >
              {isStarting ? (
                <>
                  <LoadingSpinner size='sm' className='inline-block mr-2' />
                  {t('card.starting')}
                </>
              ) : (
                t('card.start')
              )}
            </button>
          )}
          {}
          {(isRunning || (managedRemotely === true && enabled === true)) && (
            <button
              type='button'
              onClick={onRestart}
              disabled={controlsBusy || readOnly}
              className='flex-1 px-4 py-2 rounded-md text-sm font-medium bg-info-600 text-info-50 hover:bg-info-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed'
            >
              {isRestarting ? (
                <>
                  <LoadingSpinner size='sm' className='inline-block mr-2' />
                  {t('card.restart')}
                </>
              ) : (
                t('card.restart')
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
