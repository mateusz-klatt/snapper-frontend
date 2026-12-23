import React, { useId, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { TFunction } from 'i18next'
import { useTranslation } from 'react-i18next'
import {
  CheckCircle2,
  ChevronDown,
  HelpCircle,
  OctagonX,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
} from 'lucide-react'
import { useLiveHaltStatus, useLiveTradingMode } from '../hooks/queries/live-safety'
import { useNow } from '../hooks/useNow'
import { formatDateTime, formatTime } from '../lib/dateFormat'
import {
  fenceLiveHaltReads,
  useLiveHaltFenceStore,
  useLiveTradingModeFenceStore,
} from '../lib/liveSafetyFence'
import {
  LIVE_SAFETY_CLOCK_TICK_MS,
  deriveHaltLatchDisplay,
  deriveHaltProtectionWarning,
  deriveTradingModeDisplay,
  summarizeHaltCancels,
  type HaltLatchDisplayState,
  type TradingModeDisplayState,
} from '../lib/liveSafetyTruth'
import { useAppStore } from '../stores/app'
import { ReleaseLiveStopControl } from './ReleaseLiveStopControl'
import { StopLiveTradingControl } from './StopLiveTradingControl'

const MODE_BADGE_CLASSES: Readonly<Record<TradingModeDisplayState['status'], string>> = {
  halted: 'border-warning-300 bg-warning-50 text-warning-800',
  reduce_only: 'border-warning-300 bg-warning-50 text-warning-800',
  enabled: 'border-accent-300 bg-accent-50 text-accent-800',
  unknown: 'border-muted-300 bg-muted-100 text-muted-700',
}

const LATCH_BADGE_CLASSES: Readonly<Record<HaltLatchDisplayState['status'], string>> = {
  latched: 'border-loss-300 bg-loss-100 text-loss-800',
  released: 'border-info-200 bg-info-50 text-info-700',
  unknown: 'border-muted-300 bg-muted-100 text-muted-700',
}

const renderModeIcon = (status: TradingModeDisplayState['status']): React.ReactNode => {
  switch (status) {
    case 'halted':
      return <OctagonX size={13} aria-hidden='true' className='shrink-0' />
    case 'reduce_only':
      return <ShieldAlert size={13} aria-hidden='true' className='shrink-0' />
    case 'enabled':
      return <CheckCircle2 size={13} aria-hidden='true' className='shrink-0' />
    case 'unknown':
      return <HelpCircle size={13} aria-hidden='true' className='shrink-0' />
  }
}

const renderLatchIcon = (status: HaltLatchDisplayState['status']): React.ReactNode => {
  switch (status) {
    case 'latched':
      return <ShieldOff size={13} aria-hidden='true' className='shrink-0' />
    case 'released':
      return <ShieldCheck size={13} aria-hidden='true' className='shrink-0' />
    case 'unknown':
      return <HelpCircle size={13} aria-hidden='true' className='shrink-0' />
  }
}

const formatFreshnessDetail = (
  state: Readonly<TradingModeDisplayState | HaltLatchDisplayState>,
  locale: string,
  t: TFunction<'common'>
): string => {
  if (state.unknownReason === null) {
    return t('chrome.tradingSafety.freshness.checkedAt', {
      time: formatTime(new Date(state.fetchedAt), locale),
    })
  }

  if (state.unknownReason === 'stale' && state.fetchedAt !== null) {
    return t('chrome.tradingSafety.freshness.staleAt', {
      time: formatTime(new Date(state.fetchedAt), locale),
    })
  }

  return t(`chrome.tradingSafety.freshness.${state.unknownReason}`)
}

const getSummaryFetchedAt = (
  mode: Readonly<TradingModeDisplayState>,
  latch: Readonly<HaltLatchDisplayState>
): number | null => {
  if (mode.unknownReason === null && latch.unknownReason === null) {
    return Math.min(mode.fetchedAt, latch.fetchedAt)
  }

  if (mode.unknownReason === null) {
    return mode.fetchedAt
  }

  if (latch.unknownReason === null) {
    return latch.fetchedAt
  }

  return null
}

/**
 * Persistent read-only indicator distinguishing the global live trading mode
 * from the durable live halt latch across all trading screens.
 *
 * Each state is derived independently from its authorized server read, aged
 * from read-start time, and fails closed to ``unknown`` on missing, restricted,
 * stale, fenced, loading, or failed reads.
 */
export const TradingSafetyBar: React.FC = () => {
  const { t } = useTranslation('common')
  const queryClient = useQueryClient()
  const locale = useAppStore(s => s.locale)
  const now = useNow(LIVE_SAFETY_CLOCK_TICK_MS)
  const modeFenceEpoch = useLiveTradingModeFenceStore(s => s.epoch)
  const haltFenceEpoch = useLiveHaltFenceStore(s => s.epoch)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const detailsId = useId()
  const latchIndicatorRef = useRef<HTMLSpanElement>(null)

  const modeQuery = useLiveTradingMode()
  const latchQuery = useLiveHaltStatus()

  const mode = deriveTradingModeDisplay(
    {
      authorized: modeQuery.authorized,
      isPending: modeQuery.isPending,
      isFetching: modeQuery.isFetching,
      data: modeQuery.data,
      error: modeQuery.error,
    },
    now,
    modeFenceEpoch
  )
  const latch = deriveHaltLatchDisplay(
    {
      authorized: latchQuery.authorized,
      isPending: latchQuery.isPending,
      isFetching: latchQuery.isFetching,
      data: latchQuery.data,
      error: latchQuery.error,
    },
    now,
    haltFenceEpoch
  )

  const refreshLatch = () => {
    fenceLiveHaltReads(queryClient, { refetch: true })
  }

  const modeValueLabel = t(`chrome.tradingSafety.modeValues.${mode.status}`)
  const latchValueLabel = t(`chrome.tradingSafety.latchValues.${latch.status}`)
  const modeFreshness = formatFreshnessDetail(mode, locale, t)
  const latchFreshness = formatFreshnessDetail(latch, locale, t)
  const summaryFetchedAt = getSummaryFetchedAt(mode, latch)

  const latchedAtMs =
    latch.status === 'latched' && latch.report.state.latched_at !== null
      ? Date.parse(latch.report.state.latched_at)
      : Number.NaN
  const latchedAtLabel = Number.isFinite(latchedAtMs)
    ? t('chrome.tradingSafety.latchedAt', {
        time: formatDateTime(new Date(latchedAtMs), locale),
      })
    : null
  const cancelSummary = latch.status === 'latched' ? summarizeHaltCancels(latch.report) : null
  const hasSweepError =
    latch.status === 'latched' &&
    typeof latch.report.sweep_error === 'string' &&
    latch.report.sweep_error.length > 0
  const protectionWarning =
    latch.status === 'latched' ? deriveHaltProtectionWarning(latch.report) : null

  return (
    <div
      role='region'
      aria-label={t('chrome.tradingSafety.regionAriaLabel')}
      data-testid='trading-safety-bar'
      className='mt-2.5 border-t border-dark-600 pt-2.5'
    >
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <div className='flex min-w-0 flex-wrap items-center gap-2'>
          <span className='text-xs font-medium text-muted-600'>
            {t('chrome.tradingSafety.scopeLabel')}
          </span>
          <span
            data-testid='trading-mode-indicator'
            data-status={mode.status}
            title={modeFreshness}
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${MODE_BADGE_CLASSES[mode.status]}`}
          >
            {renderModeIcon(mode.status)}
            <span className='sr-only'>
              {t('chrome.tradingSafety.modeAriaLabel', { status: modeValueLabel })}
            </span>
            <span aria-hidden='true'>
              {t('chrome.tradingSafety.modeLabel')} {modeValueLabel}
            </span>
            {mode.unknownReason !== null && (
              <span className='font-normal'>
                · {t(`chrome.tradingSafety.freshness.${mode.unknownReason}`)}
              </span>
            )}
          </span>
          <span
            ref={latchIndicatorRef}
            tabIndex={-1}
            data-testid='halt-latch-indicator'
            data-status={latch.status}
            title={latchFreshness}
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${LATCH_BADGE_CLASSES[latch.status]}`}
          >
            {renderLatchIcon(latch.status)}
            <span className='sr-only'>
              {t('chrome.tradingSafety.latchAriaLabel', { status: latchValueLabel })}
            </span>
            <span aria-hidden='true'>
              {t('chrome.tradingSafety.latchLabel')} {latchValueLabel}
            </span>
            {latch.unknownReason !== null && (
              <span className='font-normal'>
                · {t(`chrome.tradingSafety.freshness.${latch.unknownReason}`)}
              </span>
            )}
          </span>
          {summaryFetchedAt !== null && (
            <span
              data-testid='trading-safety-freshness'
              className='text-xs tabular-nums text-muted-600'
            >
              {t('chrome.tradingSafety.freshness.checkedAt', {
                time: formatTime(new Date(summaryFetchedAt), locale),
              })}
            </span>
          )}
        </div>
        <div className='flex flex-wrap items-center gap-2'>
          <StopLiveTradingControl latch={latch} onRefreshStatus={refreshLatch} />
          <ReleaseLiveStopControl
            mode={mode}
            latch={latch}
            onRefreshStatus={refreshLatch}
            onReviewOpen={() => {
              void latchQuery.refetch()
            }}
            returnFocusRef={latchIndicatorRef}
          />
          <button
            type='button'
            aria-expanded={detailsOpen}
            aria-controls={detailsId}
            onClick={() => setDetailsOpen(prev => !prev)}
            className='inline-flex items-center gap-1 rounded-lg border border-dark-600 bg-alpine-50 px-2.5 py-1 text-xs font-medium text-muted-700 transition-colors hover:bg-dark-700 hover:text-alpine-900 focus:outline-hidden focus:ring-2 focus:ring-brand-500'
          >
            <span>
              {detailsOpen
                ? t('chrome.tradingSafety.detailsHide')
                : t('chrome.tradingSafety.detailsToggle')}
            </span>
            <ChevronDown
              size={13}
              aria-hidden='true'
              className={`transition-transform ${detailsOpen ? 'rotate-180' : ''}`}
            />
          </button>
        </div>
      </div>
      {detailsOpen && (
        <section
          id={detailsId}
          aria-label={t('chrome.tradingSafety.detailsRegionAriaLabel')}
          data-testid='trading-safety-details'
          className='mt-2.5 space-y-2 rounded-xl border border-dark-600 bg-dark-700 px-3 py-2.5 text-xs text-muted-700'
        >
          <p className='text-muted-600'>{t('chrome.tradingSafety.scopeNote')}</p>
          <p className='font-medium text-alpine-900'>
            {t('chrome.tradingSafety.independenceNote')}
          </p>
          <div className='grid grid-cols-1 gap-2 sm:grid-cols-2'>
            <div className='rounded-lg border border-dark-600 bg-alpine-50 px-3 py-2'>
              <div className='font-semibold text-alpine-900'>
                {t('chrome.tradingSafety.modeDetailHeading')}
              </div>
              <div className='mt-0.5 text-alpine-900'>{modeValueLabel}</div>
              <div className='mt-0.5 tabular-nums text-muted-600'>{modeFreshness}</div>
            </div>
            <div className='rounded-lg border border-dark-600 bg-alpine-50 px-3 py-2'>
              <div className='font-semibold text-alpine-900'>
                {t('chrome.tradingSafety.latchDetailHeading')}
              </div>
              <div className='mt-0.5 text-alpine-900'>{latchValueLabel}</div>
              <div className='mt-0.5 tabular-nums text-muted-600'>{latchFreshness}</div>
              {latchedAtLabel !== null && (
                <div className='mt-1 tabular-nums text-loss-700'>{latchedAtLabel}</div>
              )}
              {cancelSummary !== null &&
                (cancelSummary.total > 0 ? (
                  <div className='mt-1 text-muted-700'>
                    {t('chrome.tradingSafety.cancelsSummary', {
                      pending: cancelSummary.pendingCount,
                      failed: cancelSummary.failedCount,
                    })}
                  </div>
                ) : !hasSweepError ? (
                  <div className='mt-1 text-muted-700'>{t('chrome.tradingSafety.cancelsNone')}</div>
                ) : null)}
              {hasSweepError && (
                <div role='alert' className='mt-1 font-medium text-loss-700'>
                  {t('chrome.tradingSafety.sweepError')}
                </div>
              )}
              {protectionWarning === 'unconfirmed' && (
                <div className='mt-1 text-warning-700'>
                  {t('chrome.tradingSafety.protectionUnconfirmed')}
                </div>
              )}
              {protectionWarning === 'cancelled_with_open_positions' && (
                <div role='alert' className='mt-1 font-medium text-loss-700'>
                  {t('chrome.tradingSafety.protectionCancelledWithOpenPositions')}
                </div>
              )}
            </div>
          </div>
        </section>
      )}
    </div>
  )
}
