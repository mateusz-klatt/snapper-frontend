import React, { useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { HelpCircle, OctagonAlert, RefreshCw, ShieldAlert, ShieldOff } from 'lucide-react'
import { useStopLiveTrading } from '../hooks/queries/live-safety'
import { LIVE_HALT_STOP_REASON_MAX_LENGTH } from '../lib/api/live-safety'
import {
  canStopLiveTrading,
  classifyStopLiveTradingError,
  deriveHaltProtectionWarning,
  summarizeHaltCancels,
  type HaltLatchDisplayState,
  type StopLiveTradingErrorKind,
} from '../lib/liveSafetyTruth'
import { useAuth } from '../stores/auth'
import type { LiveHaltSweepReport } from '../types/api'
import { Modal } from './ui/Modal'

interface StopLiveTradingControlProps {
  readonly latch: HaltLatchDisplayState
  readonly onRefreshStatus: () => void
}

interface SweepReportDetailsProps {
  readonly report: LiveHaltSweepReport
  readonly testIdPrefix: 'stop-live' | 'stop-result'
}

const SweepReportDetails: React.FC<SweepReportDetailsProps> = ({ report, testIdPrefix }) => {
  const { t } = useTranslation('common')
  const hasSweepError = typeof report.sweep_error === 'string' && report.sweep_error.length > 0
  const protectionWarning = deriveHaltProtectionWarning(report)
  const cancelSummary = summarizeHaltCancels(report)
  const showDetailsCard = cancelSummary.total > 0 || !hasSweepError || protectionWarning !== null

  return (
    <div className='space-y-2'>
      {hasSweepError && (
        <div
          role='alert'
          data-testid={`${testIdPrefix}-sweep-error`}
          className='rounded-xl border border-loss-200 bg-loss-50 p-3 text-xs font-medium text-loss-800'
        >
          {t('chrome.tradingSafety.sweepError')}
        </div>
      )}
      {showDetailsCard && (
        <div className='space-y-2 rounded-xl border border-dark-600 bg-dark-700 p-3 text-xs text-muted-700'>
          {cancelSummary.total > 0 ? (
            <>
              <div className='font-semibold text-alpine-900'>
                {t('chrome.tradingSafety.cancelsSummary', {
                  pending: cancelSummary.pendingCount,
                  failed: cancelSummary.failedCount,
                })}
              </div>
              <ul className='space-y-1.5' data-testid={`${testIdPrefix}-orders`}>
                {report.results.map(item => (
                  <li
                    key={`${item.exchange}:${item.instrument}:${item.attempt}:${item.outcome}:${item.target_command_public_id}`}
                    className='flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dark-600 bg-alpine-50 px-2.5 py-1.5'
                  >
                    <span className='font-medium text-alpine-900'>
                      {item.exchange} · {item.instrument}
                    </span>
                    <span className='tabular-nums text-muted-600'>
                      {t(`chrome.liveHaltStop.outcomes.${item.outcome}`)}
                      {item.attempt > 0
                        ? ` · ${t('chrome.liveHaltStop.attemptLabel', { attempt: item.attempt })}`
                        : ''}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          ) : !hasSweepError ? (
            <div className='font-semibold text-alpine-900'>
              {t('chrome.tradingSafety.cancelsNone')}
            </div>
          ) : null}
          {protectionWarning === 'unconfirmed' && (
            <p className='text-warning-700'>{t('chrome.tradingSafety.protectionUnconfirmed')}</p>
          )}
          {protectionWarning === 'cancelled_with_open_positions' && (
            <p role='alert' className='font-medium text-loss-700'>
              {t('chrome.tradingSafety.protectionCancelledWithOpenPositions')}
            </p>
          )}
        </div>
      )}
    </div>
  )
}

/**
 * Phone- and desktop-accessible emergency stop control for authorised active
 * human operators (``stop:live_trading``).
 *
 * Commits the account-wide durable live halt latch via ``POST /api/live-halt/stop``
 * after deliberate confirmation. Displays live durable halt status alongside the
 * historical POST receipt, and deliberately exposes no reset, mode change, or
 * enable control.
 */
export const StopLiveTradingControl: React.FC<StopLiveTradingControlProps> = ({
  latch,
  onRefreshStatus,
}) => {
  const { t } = useTranslation('common')
  const { isAuthenticated, user } = useAuth()
  const stopMutation = useStopLiveTrading()
  const reasonId = useId()
  const inFlightRef = useRef(false)
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [result, setResult] = useState<LiveHaltSweepReport | null>(null)
  const [errorKind, setErrorKind] = useState<StopLiveTradingErrorKind | null>(null)

  if (!canStopLiveTrading(isAuthenticated, user)) {
    return null
  }

  const trimmedReason = reason.trim()
  const isReasonEmpty = trimmedReason.length === 0
  const isReasonTooLong = trimmedReason.length > LIVE_HALT_STOP_REASON_MAX_LENGTH
  const canSubmit = !isReasonEmpty && !isReasonTooLong && !isSubmitting

  const handleOpen = () => {
    setReason(t('chrome.liveHaltStop.defaultReason'))
    setResult(null)
    setErrorKind(null)
    setOpen(true)
  }

  const handleClose = () => {
    if (inFlightRef.current) {
      return
    }

    setOpen(false)
  }

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()

    if (!canSubmit || inFlightRef.current) {
      return
    }

    inFlightRef.current = true
    setIsSubmitting(true)
    setErrorKind(null)

    try {
      const report = await stopMutation.mutateAsync(trimmedReason)

      setResult(report)
    } catch (error) {
      setErrorKind(classifyStopLiveTradingError(error))
    } finally {
      inFlightRef.current = false
      setIsSubmitting(false)
    }
  }

  const currentLatchLabel = t(`chrome.tradingSafety.latchValues.${latch.status}`)

  return (
    <>
      <button
        type='button'
        data-testid='stop-live-trading-button'
        onClick={handleOpen}
        className='inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg bg-loss-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-loss-700 focus:outline-hidden focus:ring-2 focus:ring-loss-500 focus:ring-offset-2 focus:ring-offset-alpine-50'
      >
        <OctagonAlert size={14} aria-hidden='true' className='shrink-0' />
        <span>{t('chrome.liveHaltStop.trigger')}</span>
      </button>
      <Modal
        open={open}
        onClose={handleClose}
        title={t('chrome.liveHaltStop.modalTitle')}
        size='sm'
      >
        {result === null ? (
          <form
            onSubmit={event => {
              void handleSubmit(event)
            }}
            className='space-y-4 text-sm'
            data-testid='stop-live-trading-form'
          >
            <div className='space-y-2 rounded-xl border border-loss-200 bg-loss-50 p-3 text-loss-800'>
              <div className='flex items-start gap-2 font-semibold'>
                <ShieldAlert size={16} aria-hidden='true' className='mt-0.5 shrink-0' />
                <span>{t('chrome.liveHaltStop.impactHeading')}</span>
              </div>
              <p className='text-xs leading-relaxed'>{t('chrome.liveHaltStop.impactBody')}</p>
              <p className='text-xs leading-relaxed'>{t('chrome.liveHaltStop.reconcileNote')}</p>
            </div>
            <div className='space-y-1.5'>
              <div className='flex items-center justify-between gap-2'>
                <label htmlFor={reasonId} className='text-xs font-semibold text-alpine-900'>
                  {t('chrome.liveHaltStop.reasonLabel')}
                </label>
                <span className='text-xs tabular-nums text-muted-600'>
                  {t('chrome.liveHaltStop.reasonCount', {
                    count: trimmedReason.length,
                    max: LIVE_HALT_STOP_REASON_MAX_LENGTH,
                  })}
                </span>
              </div>
              <textarea
                id={reasonId}
                name='live-halt-stop-reason'
                rows={2}
                maxLength={LIVE_HALT_STOP_REASON_MAX_LENGTH}
                value={reason}
                onChange={event => setReason(event.target.value)}
                disabled={isSubmitting}
                placeholder={t('chrome.liveHaltStop.reasonPlaceholder')}
                className='input text-sm disabled:cursor-not-allowed disabled:opacity-60'
              />
              {isReasonEmpty && (
                <p role='alert' className='text-xs text-loss-700'>
                  {t('chrome.liveHaltStop.reasonRequired')}
                </p>
              )}
              {isReasonTooLong && (
                <p role='alert' className='text-xs text-loss-700'>
                  {t('chrome.liveHaltStop.reasonTooLong', {
                    max: LIVE_HALT_STOP_REASON_MAX_LENGTH,
                  })}
                </p>
              )}
            </div>
            {errorKind !== null && (
              <div
                role='alert'
                data-testid='stop-live-trading-error'
                data-error-kind={errorKind}
                className='space-y-2 rounded-xl border border-loss-200 bg-loss-50 p-3 text-xs text-loss-800'
              >
                <p className='font-medium'>{t(`chrome.liveHaltStop.errors.${errorKind}`)}</p>
                {errorKind === 'unknown_outcome' && (
                  <div className='flex flex-wrap items-center justify-between gap-2 pt-1'>
                    <span className='text-muted-700'>
                      {t('chrome.liveHaltStop.currentLatchLine', { status: currentLatchLabel })}
                    </span>
                    <button
                      type='button'
                      onClick={onRefreshStatus}
                      className='inline-flex items-center gap-1 rounded-lg border border-dark-600 bg-alpine-50 px-2.5 py-1 text-xs font-medium text-alpine-900 hover:bg-dark-700'
                    >
                      <RefreshCw size={12} aria-hidden='true' />
                      <span>{t('chrome.liveHaltStop.refreshStatus')}</span>
                    </button>
                  </div>
                )}
              </div>
            )}
            <div className='flex flex-col-reverse gap-2 border-t border-dark-600 pt-4 sm:flex-row'>
              <button
                type='button'
                onClick={handleClose}
                disabled={isSubmitting}
                className='min-h-10 flex-1 rounded-lg border border-dark-600 bg-alpine-50 px-4 py-2 text-sm font-medium text-alpine-900 transition-colors hover:bg-dark-700 focus:outline-hidden focus:ring-2 focus:ring-brand-500 disabled:cursor-not-allowed disabled:opacity-50'
              >
                {t('cancel')}
              </button>
              <button
                type='submit'
                data-testid='confirm-stop-live-trading'
                disabled={!canSubmit}
                className='min-h-10 flex-1 rounded-lg bg-loss-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-loss-700 focus:outline-hidden focus:ring-2 focus:ring-loss-500 disabled:cursor-not-allowed disabled:opacity-50'
              >
                {isSubmitting
                  ? t('chrome.liveHaltStop.submitting')
                  : t('chrome.liveHaltStop.confirm')}
              </button>
            </div>
          </form>
        ) : (
          <div className='space-y-4 text-sm' data-testid='stop-live-trading-result'>
            <section
              className='space-y-2'
              data-testid='stop-live-status'
              data-status={latch.status}
            >
              <h4 className='text-xs font-semibold uppercase tracking-wide text-muted-600'>
                {t('chrome.liveHaltStop.result.liveStatusHeading')}
              </h4>
              {latch.status === 'latched' && (
                <>
                  <div className='space-y-2 rounded-xl border border-loss-200 bg-loss-50 p-3 text-loss-800'>
                    <div className='flex items-center gap-2 font-semibold'>
                      <ShieldOff size={16} aria-hidden='true' className='shrink-0' />
                      <span>{t('chrome.liveHaltStop.result.latchedHeading')}</span>
                    </div>
                    <p className='text-xs'>{t('chrome.liveHaltStop.result.notProofNote')}</p>
                  </div>
                  <SweepReportDetails report={latch.report} testIdPrefix='stop-live' />
                </>
              )}
              {latch.status === 'released' && (
                <div
                  role='alert'
                  className='space-y-1.5 rounded-xl border border-warning-200 bg-warning-50 p-3 text-warning-800'
                >
                  <div className='flex items-center gap-2 font-semibold'>
                    <ShieldAlert size={16} aria-hidden='true' className='shrink-0' />
                    <span>{t('chrome.liveHaltStop.result.liveReleasedHeading')}</span>
                  </div>
                  <p className='text-xs'>{t('chrome.liveHaltStop.result.liveReleasedNote')}</p>
                </div>
              )}
              {latch.status === 'unknown' && (
                <div className='space-y-1.5 rounded-xl border border-muted-300 bg-muted-100 p-3 text-muted-700'>
                  <div className='flex items-center gap-2 font-semibold text-alpine-900'>
                    <HelpCircle size={16} aria-hidden='true' className='shrink-0' />
                    <span>{t('chrome.liveHaltStop.result.liveUnknownHeading')}</span>
                  </div>
                  <p className='text-xs'>
                    {t(`chrome.tradingSafety.freshness.${latch.unknownReason}`)}
                  </p>
                </div>
              )}
            </section>
            <section
              className='space-y-2 border-t border-dark-600 pt-3'
              data-testid='stop-post-receipt'
            >
              <h4 className='text-xs font-semibold uppercase tracking-wide text-muted-600'>
                {t('chrome.liveHaltStop.result.receiptHeading')}
              </h4>
              <div
                className={
                  result.state.latched
                    ? 'space-y-1.5 rounded-xl border border-loss-200 bg-loss-50 p-3 text-loss-800'
                    : 'space-y-1.5 rounded-xl border border-warning-200 bg-warning-50 p-3 text-warning-800'
                }
              >
                <div className='flex items-center gap-2 font-semibold'>
                  <ShieldOff size={16} aria-hidden='true' className='shrink-0' />
                  <span data-testid='stop-result-latch-status'>
                    {result.state.latched
                      ? t('chrome.liveHaltStop.result.latchedHeading')
                      : t('chrome.liveHaltStop.result.notLatchedHeading')}
                  </span>
                </div>
                {result.already_latched && (
                  <p className='text-xs'>{t('chrome.liveHaltStop.result.alreadyLatchedNote')}</p>
                )}
              </div>
              <SweepReportDetails report={result} testIdPrefix='stop-result' />
            </section>
            <div className='flex flex-col-reverse gap-2 border-t border-dark-600 pt-4 sm:flex-row'>
              <button
                type='button'
                onClick={onRefreshStatus}
                className='inline-flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-lg border border-dark-600 bg-alpine-50 px-4 py-2 text-sm font-medium text-alpine-900 transition-colors hover:bg-dark-700'
              >
                <RefreshCw size={14} aria-hidden='true' />
                <span>{t('chrome.liveHaltStop.refreshStatus')}</span>
              </button>
              <button
                type='button'
                onClick={handleClose}
                className='min-h-10 flex-1 rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-brand-700'
              >
                {t('close')}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </>
  )
}
