import React, { useEffect, useState } from 'react'
import clsx from 'clsx'
import { useTranslation } from 'react-i18next'
import { LoadingSpinner } from '../../components/ui'
import { HEARTBEAT_STALE_THRESHOLD_MS } from '../../lib/constants'
import { formatTime } from '../../lib/dateFormat'
import { useContainerName } from '../../hooks/useContainerName'
import { LABEL_TONES } from '../../lib/labelTones'
import type { AppLocale } from '../../i18n/types'

export interface FeedHealth {
  status: 'healthy' | 'warning' | 'error'
  lag_ms: number
  heartbeat_age_ms: number
  healthy: boolean
}
export interface HealthStatus {
  status: 'healthy' | 'warning' | 'error'
  lag_ms: number
  timestamp: number
  seq?: number | undefined
  feed_health?: Record<string, FeedHealth> | undefined
  expected_feeds?: string[] | undefined
  closed_candle_age_ms?: Record<string, number | null> | undefined
  inputs?: string[] | undefined
  outputs?: string[] | undefined
}

const FeedPublisherEntry: React.FC<Readonly<{ feedKey: string; feed: FeedHealth | undefined }>> = ({
  feedKey,
  feed,
}) => {
  const { t } = useTranslation('strategies')

  if (!feed) {
    return (
      <div className='bg-dark-700 rounded p-2 flex items-center justify-between gap-2 text-xs'>
        <span className='font-medium text-alpine-900'>{feedKey}</span>
        <span className='text-muted-500'>{t('card.feedUnseen')}</span>
      </div>
    )
  }

  const isHealthy = feed.healthy
  const isFresh = feed.heartbeat_age_ms < 5000

  return (
    <div className='bg-dark-700 rounded p-2 space-y-1'>
      <div className='flex items-center justify-between'>
        <div className='flex items-center space-x-2'>
          <div
            className={clsx('w-2 h-2 rounded-full', {
              'bg-accent-500': isHealthy && isFresh,
              'bg-warning-500': isHealthy && !isFresh,
              'bg-loss-500': !isHealthy,
            })}
          />
          <span className='text-xs font-medium text-alpine-900'>{feedKey}</span>
        </div>
        <span
          className={clsx('text-xs', {
            'text-accent-700': feed.status === 'healthy',
            'text-warning-700': feed.status === 'warning',
            'text-loss-700': feed.status === 'error',
          })}
        >
          {t(`card.healthShort.${feed.status}`, { defaultValue: feed.status })}
        </span>
      </div>
      <div className='grid grid-cols-2 gap-2 text-xs text-muted-500'>
        <div>{t('card.feedLag', { ms: feed.lag_ms })}</div>
        <div>{t('card.heartbeatAge', { seconds: Math.round(feed.heartbeat_age_ms / 1000) })}</div>
      </div>
    </div>
  )
}

const partitionFeedKeys = (
  health: HealthStatus | undefined
): { expectedFeedKeys: string[]; unexpectedFeedKeys: string[] } => {
  const feedHealth = health?.feed_health ?? {}

  if (health?.expected_feeds === undefined) {
    return { expectedFeedKeys: Object.keys(feedHealth), unexpectedFeedKeys: [] }
  }

  const expectedFeedKeys = [...new Set(health.expected_feeds)]
  const expectedFeedSet = new Set(expectedFeedKeys)
  const unexpectedFeedKeys = Object.keys(feedHealth).filter(
    feedKey => !expectedFeedSet.has(feedKey)
  )

  return { expectedFeedKeys, unexpectedFeedKeys }
}

const FeedPublisherSection: React.FC<
  Readonly<{
    heading: string
    headingClassName: string
    feedKeys: string[]
    feedHealth: Record<string, FeedHealth>
  }>
> = ({ heading, headingClassName, feedKeys, feedHealth }) => (
  <div>
    <div className={clsx('text-xs font-medium mb-2', headingClassName)}>{heading}</div>
    <div className='space-y-2'>
      {feedKeys.map(feedKey => (
        <FeedPublisherEntry
          key={feedKey}
          feedKey={feedKey}
          feed={Object.hasOwn(feedHealth, feedKey) ? feedHealth[feedKey] : undefined}
        />
      ))}
    </div>
  </div>
)

const useHealthFreshness = (health: HealthStatus | undefined): boolean => {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    if (!health) return undefined
    const remaining = health.timestamp + HEARTBEAT_STALE_THRESHOLD_MS - Date.now()

    if (remaining <= 0) return undefined
    const timer = setTimeout(() => setNow(Date.now()), remaining + 50)

    return () => clearTimeout(timer)
  }, [health])

  return health !== undefined && now - health.timestamp <= HEARTBEAT_STALE_THRESHOLD_MS
}

const HEALTH_COLOR: Record<HealthStatus['status'], string> = {
  healthy: 'bg-accent-500',
  warning: 'bg-warning-500',
  error: 'bg-loss-500',
}

const resolveHealthColor = (health: HealthStatus | undefined): string =>
  health ? HEALTH_COLOR[health.status] : 'bg-muted-400'

const resolveDisplayName = (name: string): string =>
  name
    .replace(/^strategy_/, '')
    .split('_')
    .map(part => part.toUpperCase())
    .join(' ')

const resolveStatusKey = (
  isStarting: boolean,
  isRunning: boolean
): 'starting' | 'running' | 'stopped' => {
  if (isStarting) return 'starting'
  if (isRunning) return 'running'

  return 'stopped'
}

interface StrategyCardProps {
  name: string
  running: boolean
  autoStartEnabled: boolean
  mode: 'thread' | 'process'
  health?: HealthStatus | undefined
  coordinator?: string | null | undefined
  coordinatorLabel?: string | null | undefined
  managedRemotely?: boolean | undefined
  onStart?: (() => void) | undefined
  onStop?: (() => void) | undefined
  onRestart?: (() => void) | undefined
  onBacktest?: (() => void) | undefined
  onEditScope?: (() => void) | undefined
  isStarting?: boolean
  isStopping?: boolean
  isRestarting?: boolean
  readOnly?: boolean | undefined
}

interface StrategyActionControlsProps {
  displayName: string
  showStopButton: boolean
  action: () => void
  isStarting: boolean
  isStopping: boolean
  isRestarting: boolean
  readOnly: boolean
}

const StrategyActionControls: React.FC<Readonly<StrategyActionControlsProps>> = ({
  displayName,
  showStopButton,
  action,
  isStarting,
  isStopping,
  isRestarting,
  readOnly,
}) => {
  const { t } = useTranslation('strategies')
  const controlsDisabled = isStopping || isStarting || isRestarting || readOnly

  if (showStopButton) {
    return (
      <button
        type='button'
        onClick={action}
        disabled={controlsDisabled}
        aria-label={t('card.stopAriaLabel', { name: displayName })}
        className={clsx(
          'flex-1 px-4 py-2 rounded-md text-sm font-medium transition-colors',
          controlsDisabled
            ? 'bg-loss-400/20 text-loss-700 cursor-not-allowed'
            : 'bg-danger-600 text-white hover:bg-danger-700 focus:outline-none focus:ring-2 focus:ring-loss-500'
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
    )
  }

  return (
    <button
      type='button'
      onClick={action}
      disabled={controlsDisabled}
      aria-label={t('card.startAriaLabel', { name: displayName })}
      className={clsx(
        'flex-1 px-4 py-2 rounded-md text-sm font-medium transition-colors',
        controlsDisabled
          ? 'bg-accent-400/20 text-accent-700 cursor-not-allowed'
          : 'bg-success-600 text-white hover:bg-success-700 focus:outline-none focus:ring-2 focus:ring-accent-500'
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
  )
}

export const StrategyCard: React.FC<Readonly<StrategyCardProps>> = React.memo(
  ({
    name,
    running,
    autoStartEnabled,
    mode,
    health,
    coordinator,
    coordinatorLabel,
    managedRemotely = false,
    onStart,
    onStop,
    onRestart,
    onBacktest,
    onEditScope,
    isStarting = false,
    isStopping = false,
    isRestarting = false,
    readOnly = false,
  }) => {
    const { t, i18n } = useTranslation('strategies')
    const containerName = useContainerName()
    const [expanded, setExpanded] = useState(false)
    const healthFresh = useHealthFreshness(health)
    const isRunning = running || isStarting
    const showStopButton = running || isStopping
    const primaryAction = showStopButton ? onStop : onStart
    const healthColor = resolveHealthColor(healthFresh ? health : undefined)
    const healthLabel =
      healthFresh && health ? t(`card.health.${health.status}` as const) : t('card.health.unknown')
    const statusColor = {
      running: LABEL_TONES.success,
      stopped: LABEL_TONES.neutral,
      starting: LABEL_TONES.info,
    }[resolveStatusKey(isStarting, isRunning)]

    const resolveStatusText = (): string => {
      if (isStarting) return t('card.status.starting')
      if (isStopping) return t('card.status.stopping')
      if (isRunning) return t('card.status.running')

      return t('card.status.stopped')
    }

    const statusText = resolveStatusText()
    const showLagBadge = healthFresh && health && health.lag_ms > 2000
    const displayName = resolveDisplayName(name)
    const healthStatusShort = (status: HealthStatus['status']): string =>
      t(`card.healthShort.${status}` as const)
    const feedHealth = health?.feed_health ?? {}
    const { expectedFeedKeys, unexpectedFeedKeys } = partitionFeedKeys(health)

    return (
      <article
        className='bg-alpine-50 border border-dark-600 rounded-2xl p-6 space-y-4'
        aria-label={t('card.ariaLabel', { name: displayName })}
      >
        {}
        <div className='flex items-start justify-between'>
          <div className='flex items-center space-x-3'>
            {}
            <output
              className={clsx('w-3 h-3 rounded-full block', healthColor)}
              title={healthLabel}
              aria-label={healthLabel}
            />
            <div>
              <h3 className='text-lg font-semibold text-alpine-900'>{displayName}</h3>
              <p className='text-sm text-muted-600 mt-1'>{t('card.modeLabel', { mode })}</p>
              <p className='text-xs text-muted-500 mt-0.5'>
                {autoStartEnabled ? t('card.autostartEnabled') : t('card.autostartDisabled')}
              </p>
            </div>
          </div>
          <div className='flex items-center space-x-2'>
            <output
              className={clsx('px-2 py-1 rounded-md text-xs font-medium', statusColor)}
              aria-label={t('card.statusAriaLabel', { status: statusText })}
            >
              {statusText}
            </output>
            {showLagBadge && (
              <output
                className={clsx('px-2 py-1 rounded-md text-xs font-medium', LABEL_TONES.warning)}
                aria-label={t('card.dataLagAriaLabel', {
                  seconds: Math.round(health.lag_ms / 1000),
                })}
              >
                {t('card.lagBadge', { seconds: Math.round(health.lag_ms / 1000) })}
              </output>
            )}
          </div>
        </div>
        {}
        {health && healthFresh && (
          <div className='space-y-3'>
            {}
            <div className='grid grid-cols-3 gap-3 text-xs'>
              <div className='bg-dark-700 rounded p-2'>
                <div className='text-muted-500 mb-1'>{t('card.metrics.status')}</div>
                <div
                  className={clsx('font-medium', {
                    'text-accent-700': health.status === 'healthy',
                    'text-warning-700': health.status === 'warning',
                    'text-loss-700': health.status === 'error',
                  })}
                >
                  {healthStatusShort(health.status)}
                </div>
              </div>
              <div className='bg-dark-700 rounded p-2'>
                <div className='text-muted-500 mb-1'>{t('card.metrics.dataLag')}</div>
                <div className='text-alpine-900 font-medium'>
                  {t('card.metrics.dataLagValue', { ms: health.lag_ms })}
                </div>
              </div>
              <div className='bg-dark-700 rounded p-2'>
                <div className='text-muted-500 mb-1'>{t('card.metrics.heartbeat')}</div>
                <div className='text-alpine-900 font-medium'>
                  {health.seq
                    ? t('card.metrics.heartbeatValue', { seq: health.seq })
                    : t('card.metrics.heartbeatUnknown')}
                </div>
              </div>
            </div>
            {}
            <button
              type='button'
              onClick={() => setExpanded(!expanded)}
              className='w-full text-xs text-muted-500 hover:text-alpine-900 transition-colors flex items-center justify-center space-x-1'
            >
              <span>{expanded ? t('card.hideDetails') : t('card.showDetails')}</span>
              <svg
                aria-hidden='true'
                className={clsx('w-4 h-4 transition-transform', { 'rotate-180': expanded })}
                fill='none'
                viewBox='0 0 24 24'
                stroke='currentColor'
              >
                <path
                  strokeLinecap='round'
                  strokeLinejoin='round'
                  strokeWidth={2}
                  d='M19 9l-7 7-7-7'
                />
              </svg>
            </button>
            {expanded && (
              <div className='space-y-3 pt-2 border-t border-dark-600'>
                {}
                {(health.inputs || health.outputs) && (
                  <div className='space-y-2'>
                    {health.inputs && health.inputs.length > 0 && (
                      <div>
                        <div className='text-xs font-medium text-muted-500 mb-1'>
                          {t('card.inputs', { count: health.inputs.length })}
                        </div>
                        <div className='space-y-1'>
                          {health.inputs.map(input => {
                            const candleAge = health.closed_candle_age_ms?.[input]

                            return (
                              <div
                                key={input}
                                className='text-xs text-muted-600 bg-dark-700 rounded px-2 py-1'
                              >
                                <span className='font-mono break-all'>{input}</span>
                                {candleAge !== undefined && (
                                  <div className='mt-1 text-muted-500'>
                                    {candleAge === null
                                      ? t('card.closedCandleUnseen')
                                      : t('card.closedCandleAge', {
                                          seconds: Math.floor(candleAge / 1000),
                                        })}
                                  </div>
                                )}
                              </div>
                            )
                          })}
                        </div>
                      </div>
                    )}
                    {health.outputs && health.outputs.length > 0 && (
                      <div>
                        <div className='text-xs font-medium text-muted-500 mb-1'>
                          {t('card.outputs', { count: health.outputs.length })}
                        </div>
                        <div className='flex flex-wrap gap-1'>
                          {health.outputs.map(output => (
                            <span
                              key={output}
                              className={clsx('text-xs rounded px-2 py-1', LABEL_TONES.info)}
                            >
                              {output}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
                {}
                {expectedFeedKeys.length > 0 && (
                  <FeedPublisherSection
                    heading={t('card.feedPublishers', { count: expectedFeedKeys.length })}
                    headingClassName='text-muted-500'
                    feedKeys={expectedFeedKeys}
                    feedHealth={feedHealth}
                  />
                )}
                {unexpectedFeedKeys.length > 0 && (
                  <FeedPublisherSection
                    heading={t('card.unexpectedFeedPublishers', {
                      count: unexpectedFeedKeys.length,
                    })}
                    headingClassName='text-warning-700'
                    feedKeys={unexpectedFeedKeys}
                    feedHealth={feedHealth}
                  />
                )}
                {}
                <div className='text-xs text-muted-500 text-center pt-2 border-t border-dark-600'>
                  {t('card.lastUpdate', {
                    time: formatTime(new Date(health.timestamp), i18n.language as AppLocale),
                  })}
                </div>
              </div>
            )}
          </div>
        )}
        {!health && isRunning && (
          <div className='text-xs text-muted-500 text-center py-2'>{t('card.waiting')}</div>
        )}
        {}
        {managedRemotely && (
          <p
            className='flex items-center gap-1.5 pt-2 border-t border-dark-600 text-xs text-muted-500'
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
        {(primaryAction || onRestart || onBacktest || onEditScope) && (
          <div
            className={clsx('flex space-x-2 pt-2', !managedRemotely && 'border-t border-dark-600')}
          >
            {primaryAction && (
              <StrategyActionControls
                displayName={displayName}
                showStopButton={showStopButton}
                action={primaryAction}
                isStarting={isStarting}
                isStopping={isStopping}
                isRestarting={isRestarting}
                readOnly={readOnly}
              />
            )}
            {onRestart && (showStopButton || (managedRemotely === true && autoStartEnabled)) && (
              <button
                type='button'
                onClick={onRestart}
                disabled={readOnly || isStarting || isStopping || isRestarting}
                aria-label={t('card.restartAriaLabel', { name: displayName })}
                className='flex-1 px-4 py-2 rounded-md text-sm font-medium bg-info-600 text-info-50 transition-colors hover:bg-info-700 focus:outline-none focus:ring-2 focus:ring-info-500 disabled:opacity-50 disabled:cursor-not-allowed'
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
            {onBacktest && (
              <button
                type='button'
                onClick={onBacktest}
                aria-label={t('card.backtestAriaLabel', { name: displayName })}
                className='px-4 py-2 rounded-md text-sm font-medium bg-primary-600 text-white transition-colors hover:bg-primary-700 focus:outline-none focus:ring-2 focus:ring-brand-500'
              >
                {t('card.backtest')}
              </button>
            )}
            {onEditScope && (
              <button
                type='button'
                onClick={onEditScope}
                disabled={readOnly}
                aria-label={t('card.editScopeAriaLabel', { name: displayName })}
                className='px-4 py-2 rounded-md text-sm font-medium border border-dark-600 text-alpine-900 transition-colors hover:bg-dark-50 focus:outline-none focus:ring-2 focus:ring-brand-500 disabled:opacity-50 disabled:cursor-not-allowed'
              >
                {t('card.editScope')}
              </button>
            )}
          </div>
        )}
      </article>
    )
  }
)
