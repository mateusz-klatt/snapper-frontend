import React, { useCallback } from 'react'
import clsx from 'clsx'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import { RefreshCw } from 'lucide-react'
import { useBacktest } from '../../hooks/queries/backtests'
import { useBacktestProgressSubscription } from './hooks/useBacktestProgressSubscription'
import { BacktestProgressBar } from './BacktestProgressBar'
import { CompareLauncher } from './CompareLauncher'
import { APIError } from '../../lib/api/error'
import { useAppStore } from '../../stores/app'
import { isUuid7 } from '../../lib/ids'
import { formatDate } from '../../lib/dateFormat'
import { intlLocaleFromLanguage } from '../../lib/numberFormat'
import type { AppLocale } from '../../i18n/types'
import type { BacktestRunDetailData } from '../../types/api'

interface Props {
  runPublicId: string
}

const STATUS_COLOR: Record<string, string> = {
  completed: 'text-gain-700',
  failed: 'text-loss-700',
  cancel_requested: 'text-muted-600',
  cancelled: 'text-muted-600',
  running: 'text-brand-700',
  pending: 'text-muted-600',
}

const MISSING_VALUE = '—'

const formatRunDate = (iso: string, locale: AppLocale): string => formatDate(new Date(iso), locale)

const isMissingMetric = (value: number | null | undefined): boolean =>
  value === null || value === undefined || !Number.isFinite(value)

const formatDecimal = (value: number | null | undefined, locale: string): string => {
  if (isMissingMetric(value)) return MISSING_VALUE

  return new Intl.NumberFormat(locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value as number)
}

const formatInteger = (value: number, locale: string): string =>
  new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(value)

const formatPercent = (
  t: TFunction<'backtests'>,
  value: number | null | undefined,
  locale: string
): string => {
  if (isMissingMetric(value)) return MISSING_VALUE

  return t('compare.metrics.percent', { value: formatDecimal((value as number) * 100, locale) })
}

const pnlTone = (value: number): string => {
  if (value > 0) return 'text-gain-700'

  if (value < 0) return 'text-loss-700'

  return 'text-alpine-900'
}

interface ResultSummaryProps {
  result: BacktestRunDetailData['result']
  locale: string
}

const BacktestResultSummary: React.FC<ResultSummaryProps> = ({ result, locale }) => {
  const { t } = useTranslation('backtests')

  if (!result) {
    return (
      <section
        className='rounded-2xl border border-dark-600 bg-alpine-50 p-4 text-sm text-muted-600'
        data-testid='backtest-results-panel'
      >
        <h3 className='font-semibold text-alpine-900'>{t('detail.results.title')}</h3>
        <div className='mt-2' data-testid='backtest-results-missing'>
          {t('detail.results.missing')}
        </div>
      </section>
    )
  }

  const hasIncompleteMetrics = [
    result.sharpe_ratio,
    result.win_rate,
    result.profit_factor,
    result.sortino_ratio,
    result.cagr,
    result.calmar_ratio,
  ].some(isMissingMetric)

  const metrics: Array<{ key: string; label: string; value: string; tone?: string }> = [
    {
      key: 'totalPnl',
      label: t('detail.results.metrics.totalPnl'),
      value: formatDecimal(result.total_pnl, locale),
      tone: pnlTone(result.total_pnl),
    },
    {
      key: 'finalEquity',
      label: t('detail.results.metrics.finalEquity'),
      value: formatDecimal(result.final_equity, locale),
    },
    {
      key: 'maxEquity',
      label: t('detail.results.metrics.maxEquity'),
      value: formatDecimal(result.max_equity, locale),
    },
    {
      key: 'maxDrawdown',
      label: t('detail.results.metrics.maxDrawdown'),
      value: formatPercent(t, result.max_drawdown, locale),
    },
    {
      key: 'totalTrades',
      label: t('detail.results.metrics.totalTrades'),
      value: formatInteger(result.total_trades, locale),
    },
    {
      key: 'winningTrades',
      label: t('detail.results.metrics.winningTrades'),
      value: formatInteger(result.winning_trades, locale),
    },
    {
      key: 'losingTrades',
      label: t('detail.results.metrics.losingTrades'),
      value: formatInteger(result.losing_trades, locale),
    },
    {
      key: 'winRate',
      label: t('detail.results.metrics.winRate'),
      value: formatPercent(t, result.win_rate, locale),
    },
    {
      key: 'sharpeRatio',
      label: t('detail.results.metrics.sharpeRatio'),
      value: formatDecimal(result.sharpe_ratio, locale),
    },
    {
      key: 'profitFactor',
      label: t('detail.results.metrics.profitFactor'),
      value: formatDecimal(result.profit_factor, locale),
    },
    {
      key: 'sortinoRatio',
      label: t('detail.results.metrics.sortinoRatio'),
      value: formatDecimal(result.sortino_ratio, locale),
    },
    {
      key: 'cagr',
      label: t('detail.results.metrics.cagr'),
      value: formatPercent(t, result.cagr, locale),
    },
    {
      key: 'calmarRatio',
      label: t('detail.results.metrics.calmarRatio'),
      value: formatDecimal(result.calmar_ratio, locale),
    },
  ]

  return (
    <section
      className='space-y-3 rounded-2xl border border-dark-600 bg-alpine-50 p-4 text-sm'
      data-testid='backtest-results-panel'
    >
      <h3 className='font-semibold text-alpine-900'>{t('detail.results.title')}</h3>
      {result.total_trades === 0 && (
        <div className='text-xs text-muted-600' data-testid='backtest-zero-trades-notice'>
          {t('detail.results.noTrades')}
        </div>
      )}
      {hasIncompleteMetrics && (
        <div className='text-xs text-muted-600' data-testid='backtest-incomplete-metrics-notice'>
          {t('detail.results.incompleteMetrics')}
        </div>
      )}
      <div className='grid grid-cols-2 gap-4 md:grid-cols-4'>
        {metrics.map(metric => (
          <div key={metric.key} data-testid={`bt-metric-${metric.key}`}>
            <div className='text-muted-500'>{metric.label}</div>
            <div className={clsx('font-mono', metric.tone ?? 'text-alpine-900')}>
              {metric.value}
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}

/**
 * Backtest detail page.
 *
 * Fetches the full run row so completed metrics, failure reasons, and
 * CompareLauncher's terminal-status + auto-pair gating stay consistent
 * even after reload or missed WebSocket progress events.
 */
export const BacktestDetailPage: React.FC<Props> = ({ runPublicId }) => {
  const { t, i18n } = useTranslation('backtests')
  const { t: tCommon } = useTranslation('common')
  const asOf = useAppStore(s => s.asOf)
  const validRun = isUuid7(runPublicId)
  const { data, isLoading, error, refetch, isFetching } = useBacktest(
    validRun ? runPublicId : undefined
  )
  const handleTerminalProgress = useCallback(() => {
    if (asOf !== null) return

    void refetch()
  }, [asOf, refetch])
  const snapshot = useBacktestProgressSubscription(
    validRun && asOf === null ? runPublicId : null,
    handleTerminalProgress
  )

  if (!validRun) {
    return (
      <div className='p-4 text-sm text-loss-700'>
        {t('detail.errors.invalidRunId', { id: runPublicId })}
      </div>
    )
  }

  if (isLoading) {
    return (
      <div className='space-y-4 p-4'>
        <h2 className='text-lg font-semibold'>{t('detail.title')}</h2>
        <code className='text-xs opacity-70'>{runPublicId}</code>
        <BacktestProgressBar snapshot={snapshot} />
      </div>
    )
  }

  const isAuthOrNotFoundError =
    error instanceof APIError &&
    (error.status === 401 || error.status === 403 || error.status === 404)
  const errorMessage = error instanceof Error ? error.message : t('detail.errors.notFound')

  if (!data?.payload || isAuthOrNotFoundError) {
    return (
      <div className='space-y-3 p-4'>
        <h2 className='text-lg font-semibold'>{t('detail.title')}</h2>
        <div className='text-sm text-loss-700'>
          {t('detail.errors.loadFailed', { message: errorMessage })}
        </div>
        <a href='#backtests' className='text-sm text-brand-700 hover:underline'>
          {t('nav.backToList')}
        </a>
      </div>
    )
  }

  const run = data.payload
  const statusLabel = t(`status.${run.status}`, { defaultValue: run.status })
  const intlLocale = intlLocaleFromLanguage(i18n.language)
  const trimmedError = run.error?.trim()

  const renderStatusOutcome = () => {
    if (run.status === 'completed') {
      return <BacktestResultSummary result={run.result} locale={intlLocale} />
    }

    if (run.status === 'failed') {
      return (
        <section
          role='alert'
          className='rounded-2xl border border-loss-500 bg-loss-900/20 p-4 text-sm text-loss-700'
          data-testid='backtest-failure-panel'
        >
          <div className='font-semibold'>{t('detail.failure.title')}</div>
          <div className='mt-1 break-words font-mono text-xs'>
            {trimmedError || t('detail.failure.unknownReason')}
          </div>
        </section>
      )
    }

    if (run.status === 'cancelled') {
      return (
        <section
          className='rounded-2xl border border-dark-600 bg-alpine-50 p-4 text-sm text-muted-600'
          data-testid='backtest-cancelled-panel'
        >
          <div className='font-semibold text-alpine-900'>{t('detail.cancelled.title')}</div>
          <div className='mt-1 text-xs'>{trimmedError || t('detail.cancelled.message')}</div>
        </section>
      )
    }

    return (
      <div className='space-y-3'>
        <BacktestProgressBar snapshot={snapshot} />
        <div className='flex items-center justify-between gap-2 text-xs text-muted-600'>
          <span data-testid='backtest-refresh-hint'>{t('detail.actions.refreshHint')}</span>
          <button
            type='button'
            onClick={() => void refetch()}
            disabled={isFetching}
            className='inline-flex items-center gap-1 rounded-lg border border-dark-600 px-3 py-1 font-medium text-alpine-900 transition-colors hover:border-muted-400 disabled:opacity-50'
            data-testid='backtest-refresh-button'
          >
            <RefreshCw size={12} className={clsx(isFetching && 'animate-spin')} />
            {t('detail.actions.refresh')}
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className='space-y-4 p-4'>
      <div className='flex items-center justify-between'>
        <h2 className='text-lg font-semibold'>{t('detail.title')}</h2>
        <a href='#backtests' className='text-sm text-brand-700 hover:underline'>
          {t('nav.back')}
        </a>
      </div>
      <div className='grid grid-cols-2 gap-4 text-sm md:grid-cols-4'>
        <div>
          <div className='text-muted-500'>{t('detail.fields.strategy')}</div>
          <div className='text-alpine-900'>{run.strategy_name}</div>
        </div>
        <div>
          <div className='text-muted-500'>{t('detail.fields.instrument')}</div>
          <div className='font-mono text-alpine-900'>
            {run.instrument ?? run.instrument_public_id}
          </div>
        </div>
        <div>
          <div className='text-muted-500'>{t('detail.fields.status')}</div>
          <div className={clsx('font-medium', STATUS_COLOR[run.status] ?? 'text-muted-600')}>
            {statusLabel}
          </div>
        </div>
        <div>
          <div className='text-muted-500'>{t('detail.fields.period')}</div>
          <div className='font-mono text-alpine-900'>
            {formatRunDate(run.start_date, i18n.language as AppLocale)} —{' '}
            {formatRunDate(run.end_date, i18n.language as AppLocale)}
          </div>
        </div>
        {run.target_execution_exchange && (
          <div className='col-span-2 md:col-span-4'>
            <div className='text-muted-500'>{t('detail.fields.crossAsset')}</div>
            <div className='font-mono text-alpine-900'>
              {t('detail.crossAssetFlow', {
                source: run.exchange,
                target: run.target_execution_exchange,
              })}
            </div>
          </div>
        )}
        {run.config_hash && (
          <div className='col-span-2 md:col-span-4'>
            <div className='text-muted-500'>{t('detail.fields.configHash')}</div>
            <code className='font-mono text-xs text-muted-500'>{run.config_hash}</code>
          </div>
        )}
      </div>
      <code className='text-xs opacity-70'>{runPublicId}</code>
      {error && (
        <div
          role='alert'
          className='flex items-center justify-between gap-3 rounded-lg border border-loss-500 p-3 text-sm text-loss-700'
          data-testid='backtest-refresh-error'
        >
          <span>{t('detail.errors.loadFailed', { message: errorMessage })}</span>
          <button
            type='button'
            onClick={() => void refetch()}
            disabled={isFetching}
            className='rounded-md border border-loss-500 px-3 py-1 hover:bg-loss-900/20 disabled:opacity-50'
            data-testid='backtest-retry-button'
          >
            {tCommon('retry')}
          </button>
        </div>
      )}
      {renderStatusOutcome()}
      <CompareLauncher currentRun={run} />
    </div>
  )
}
