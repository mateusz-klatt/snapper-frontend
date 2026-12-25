import React, { useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { LockOpen, RefreshCw } from 'lucide-react'
import { useReleaseLiveStop } from '../hooks/queries/live-safety'
import { useUsers } from '../hooks/queries/users'
import { useIsReadOnly } from '../hooks/useIsReadOnly'
import { LIVE_HALT_STOP_REASON_MAX_LENGTH } from '../lib/api/live-safety'
import { formatDateTime, formatTime } from '../lib/dateFormat'
import {
  canReleaseLiveStop,
  classifyReleaseLiveStopError,
  deriveHaltProtectionWarning,
  type HaltLatchDisplayState,
  type ReleaseLiveStopErrorKind,
  type TradingModeDisplayState,
} from '../lib/liveSafetyTruth'
import { formatQuantity, intlLocaleFromLanguage } from '../lib/numberFormat'
import { useAppStore } from '../stores/app'
import { useAuth } from '../stores/auth'
import type { LiveHaltState, LiveHaltSweepReport } from '../types/api'
import { SweepReportDetails } from './SweepReportDetails'
import { Modal } from './ui/Modal'

type KnownLatch = Extract<HaltLatchDisplayState, { readonly report: LiveHaltSweepReport }>

interface ReleaseFormProps {
  readonly mode: TradingModeDisplayState
  readonly latch: HaltLatchDisplayState
  readonly onRefreshStatus: () => void
  readonly sendingRef: React.RefObject<boolean>
  readonly onClose: () => void
}

interface ReleaseLiveStopControlProps {
  readonly mode: TradingModeDisplayState
  readonly latch: HaltLatchDisplayState
  readonly onRefreshStatus: () => void
  readonly onReviewOpen: () => void
  readonly returnFocusRef: React.RefObject<HTMLElement | null>
}

const byText = (left: string, right: string): number => left.localeCompare(right)

/**
 * What an administrator confirms, as one text: the stop, its orders and the open
 * positions. The lists are sorted, because the server doesn't promise an order.
 */
const describeReview = (report: LiveHaltSweepReport): string =>
  JSON.stringify([
    report.state.episode_id,
    Boolean(report.sweep_error),
    deriveHaltProtectionWarning(report),
    report.results.map(item => `${item.target_command_public_id}:${item.outcome}`).sort(byText),
    report.protection.open_positions?.map(position => JSON.stringify(position)).sort(byText),
  ])

/**
 * Who set the stop. A person who used the browser is stored by ID and shown by name.
 */
const StopActor: React.FC<{ readonly state: LiveHaltState }> = ({ state }) => {
  const { t } = useTranslation('common')
  const { data } = useUsers(true)

  if (state.actor_kind === 'system') {
    return t('chrome.liveHaltRelease.actorSystem', { name: state.actor })
  }

  if (state.actor_kind === 'operator') {
    return t('chrome.liveHaltRelease.actorOperator', { name: state.actor })
  }

  return data?.payload.find(profile => profile.public_id === state.actor)?.username ?? state.actor
}

/**
 * Open live positions that Snapper knows. A stop doesn't close them.
 */
const OpenPositions: React.FC<{ readonly report: LiveHaltSweepReport }> = ({ report }) => {
  const { t, i18n } = useTranslation('common')
  const locale = intlLocaleFromLanguage(i18n.language)
  const positions = report.protection.open_positions

  if (positions === undefined || positions === null) {
    return (
      <p role='alert' className='text-warning-700'>
        {t('chrome.liveHaltRelease.positionsUnknown')}
      </p>
    )
  }

  if (positions.length === 0) {
    return <p>{t('chrome.liveHaltRelease.positionsNone')}</p>
  }

  return (
    <>
      <p className='font-semibold text-alpine-900'>
        {t('chrome.liveHaltRelease.positionsHeading')}
      </p>
      <ul className='space-y-1.5' data-testid='release-live-positions'>
        {positions.map(position => (
          <li
            key={`${position.wallet_public_id}:${position.instrument}:${position.side}`}
            className='flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dark-600 bg-alpine-50 px-2.5 py-1.5'
          >
            <span className='font-medium text-alpine-900'>{position.instrument}</span>
            <span className='tabular-nums text-muted-600'>
              {
                formatQuantity(
                  position.side === 'short'
                    ? -Math.abs(position.quantity)
                    : Math.abs(position.quantity),
                  { locale, signDisplay: 'always' }
                ).text
              }
            </span>
          </li>
        ))}
      </ul>
    </>
  )
}

/**
 * Everything an administrator has to look at before releasing the stop.
 */
const StopReview: React.FC<{ readonly latch: KnownLatch }> = ({ latch }) => {
  const { t } = useTranslation('common')
  const locale = useAppStore(s => s.locale)
  const { report, fetchedAt } = latch
  const { state } = report
  const setAt = state.latched_at ?? state.changed_at

  return (
    <section className='space-y-2' data-testid='release-live-review'>
      <dl className='grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 rounded-xl border border-dark-600 bg-dark-700 p-3 text-xs'>
        <dt className='text-muted-600'>{t('chrome.liveHaltRelease.setAt')}</dt>
        <dd className='tabular-nums text-alpine-900'>{formatDateTime(new Date(setAt), locale)}</dd>
        <dt className='text-muted-600'>{t('chrome.liveHaltRelease.setBy')}</dt>
        <dd className='break-words text-alpine-900'>
          <StopActor state={state} />
        </dd>
        <dt className='text-muted-600'>{t('chrome.liveHaltStop.reasonLabel')}</dt>
        <dd className='break-words text-alpine-900'>{state.reason}</dd>
      </dl>
      <SweepReportDetails report={report} testIdPrefix='release-live' />
      <div className='space-y-2 rounded-xl border border-dark-600 bg-dark-700 p-3 text-xs text-muted-700'>
        <OpenPositions report={report} />
      </div>
      <p className='text-xs tabular-nums text-muted-600'>
        {t('chrome.tradingSafety.freshness.checkedAt', {
          time: formatTime(new Date(fetchedAt), locale),
        })}
      </p>
    </section>
  )
}

/**
 * What the dialog shows while there is no stop to review: none is set, or its state is
 * being read again.
 */
const StopNotShown: React.FC<{
  readonly latch: HaltLatchDisplayState
  readonly onRefreshStatus: () => void
}> = ({ latch, onRefreshStatus }) => {
  const { t } = useTranslation('common')

  return (
    <div
      role='status'
      data-testid='release-live-not-shown'
      className='flex flex-wrap items-center justify-between gap-2 rounded-xl border border-muted-300 bg-muted-100 p-3 text-xs text-muted-700'
    >
      <span>
        {latch.unknownReason === null
          ? t('chrome.liveHaltRelease.errors.not_latched')
          : `${t('chrome.liveHaltStop.result.liveUnknownHeading')} · ${t(`chrome.tradingSafety.freshness.${latch.unknownReason}`)}`}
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
  )
}

/**
 * What a release does not do, the current trading mode, and the server's rule about it
 * while the mode breaks that rule.
 */
const ModeNote: React.FC<{
  readonly mode: TradingModeDisplayState
  readonly isRuleShown: boolean
}> = ({ mode, isRuleShown }) => {
  const { t } = useTranslation('common')

  return (
    <div className='space-y-1.5 rounded-xl border border-warning-200 bg-warning-50 p-3 text-xs leading-relaxed text-warning-800'>
      <p className='font-semibold'>{t('chrome.liveHaltRelease.modeNote')}</p>
      <p data-testid='release-live-mode'>
        {t('chrome.tradingSafety.modeDetailHeading')}:{' '}
        {t(`chrome.tradingSafety.modeValues.${mode.status}`)}
      </p>
      {isRuleShown && (mode.status === 'enabled' || mode.status === 'reduce_only') && (
        <p role='alert'>
          {t('chrome.liveHaltRelease.errors.mode_not_halted', {
            halted: t('chrome.tradingSafety.modeValues.halted'),
          })}
        </p>
      )}
    </div>
  )
}

/**
 * Whether a newer reading has overtaken the last answer of the server.
 */
const isErrorOutdated = (
  errorKind: ReleaseLiveStopErrorKind,
  mode: TradingModeDisplayState,
  latch: HaltLatchDisplayState
): boolean =>
  latch.status === 'released' || (errorKind === 'mode_not_halted' && mode.status === 'halted')

/**
 * The answer after a release. It takes the focus, because the form that had it is gone.
 */
const ReleaseResult: React.FC<{
  readonly mode: TradingModeDisplayState
  readonly onClose: () => void
}> = ({ mode, onClose }) => {
  const { t } = useTranslation('common')
  const answerRef = useRef<HTMLParagraphElement>(null)

  useEffect(() => {
    answerRef.current?.focus()
  }, [])

  return (
    <div className='space-y-4 text-sm' data-testid='release-live-result'>
      <p
        ref={answerRef}
        tabIndex={-1}
        className='font-semibold text-alpine-900 focus:outline-hidden'
      >
        {t('chrome.liveHaltStop.result.liveReleasedHeading')}
      </p>
      <ModeNote mode={mode} isRuleShown={false} />
      <button
        type='button'
        onClick={onClose}
        className='min-h-10 w-full rounded-lg bg-primary-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-primary-700'
      >
        {t('close')}
      </button>
    </div>
  )
}

/**
 * Review, reason, confirmation and answer of one release.
 *
 * The confirmation covers everything that was on the screen. When any of it changes, the
 * box is empty again and the new state has to be reviewed. The reviewed stop stays on the
 * screen until the server answers. A stop that is set after the release brings the form
 * back, so the dialog never calls it released.
 */
const ReleaseForm: React.FC<ReleaseFormProps> = ({
  mode,
  latch,
  onRefreshStatus,
  sendingRef,
  onClose,
}) => {
  const { t } = useTranslation('common')
  const releaseMutation = useReleaseLiveStop()
  const reasonId = useId()
  const reasonCountId = useId()
  const [reason, setReason] = useState('')
  const [confirmedReview, setConfirmedReview] = useState<string | null>(null)
  const [sentLatch, setSentLatch] = useState<KnownLatch | null>(null)
  const [isReleased, setIsReleased] = useState(false)
  const [lastError, setLastError] = useState<ReleaseLiveStopErrorKind | null>(null)

  if (isReleased && latch.status === 'latched') {
    setIsReleased(false)
  }

  const isSending = sentLatch !== null
  const shownLatch = sentLatch ?? (latch.status === 'latched' ? latch : null)
  const episodeId = shownLatch?.report.state.episode_id ?? null
  const review = shownLatch === null ? null : describeReview(shownLatch.report)
  const isConfirmed = episodeId !== null && confirmedReview === review
  const trimmedReason = reason.trim()
  const canSend = isConfirmed && trimmedReason.length > 0 && !isSending
  const errorKind =
    lastError !== null && !isErrorOutdated(lastError, mode, latch) ? lastError : null
  const isReviewChanged =
    review !== null &&
    confirmedReview !== null &&
    confirmedReview !== review &&
    errorKind !== 'episode_mismatch'

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()

    if (!canSend || sendingRef.current) {
      return
    }

    sendingRef.current = true
    setSentLatch(shownLatch)
    setLastError(null)

    try {
      await releaseMutation.mutateAsync({ episodeId, reason: trimmedReason })
      setIsReleased(true)
      setReason('')
    } catch (error) {
      setLastError(classifyReleaseLiveStopError(error))
    } finally {
      sendingRef.current = false
      setSentLatch(null)
    }
  }

  if (isReleased) {
    return <ReleaseResult mode={mode} onClose={onClose} />
  }

  return (
    <form
      onSubmit={event => {
        void handleSubmit(event)
      }}
      className='space-y-4 text-sm'
      data-testid='release-live-form'
    >
      <ModeNote mode={mode} isRuleShown={errorKind !== 'mode_not_halted'} />
      {shownLatch === null ? (
        <StopNotShown latch={latch} onRefreshStatus={onRefreshStatus} />
      ) : (
        <StopReview latch={shownLatch} />
      )}
      <div className='space-y-1.5'>
        <div className='flex items-center justify-between gap-2'>
          <label htmlFor={reasonId} className='text-xs font-semibold text-alpine-900'>
            {t('chrome.liveHaltRelease.reasonLabel')}
          </label>
          <span id={reasonCountId} className='text-xs tabular-nums text-muted-600'>
            {t('chrome.liveHaltStop.reasonCount', {
              count: trimmedReason.length,
              max: LIVE_HALT_STOP_REASON_MAX_LENGTH,
            })}
          </span>
        </div>
        <textarea
          id={reasonId}
          name='live-halt-release-reason'
          aria-describedby={reasonCountId}
          rows={2}
          required
          maxLength={LIVE_HALT_STOP_REASON_MAX_LENGTH}
          value={reason}
          onChange={event => setReason(event.target.value)}
          disabled={isSending}
          placeholder={t('chrome.liveHaltRelease.reasonPlaceholder')}
          className='input text-sm disabled:cursor-not-allowed disabled:opacity-60'
        />
      </div>
      <label className='flex items-start gap-2 text-sm text-alpine-900'>
        <input
          type='checkbox'
          name='live-halt-release-confirm'
          checked={isConfirmed}
          disabled={episodeId === null || isSending}
          onChange={event => setConfirmedReview(event.target.checked ? review : null)}
          className='mt-0.5 h-4 w-4 shrink-0 accent-brand-500'
        />
        <span>{t('chrome.liveHaltRelease.confirmLabel')}</span>
      </label>
      {isReviewChanged && (
        <p
          role='alert'
          data-testid='release-live-changed'
          className='rounded-xl border border-warning-200 bg-warning-50 p-3 text-xs font-medium text-warning-800'
        >
          {t('chrome.liveHaltRelease.reviewChanged')}
        </p>
      )}
      {errorKind !== null && (
        <p
          role='alert'
          data-testid='release-live-error'
          data-error-kind={errorKind}
          className='rounded-xl border border-loss-200 bg-loss-50 p-3 text-xs font-medium text-loss-800'
        >
          {t(`chrome.liveHaltRelease.errors.${errorKind}`, {
            halted: t('chrome.tradingSafety.modeValues.halted'),
          })}
        </p>
      )}
      <div className='flex flex-col-reverse gap-2 border-t border-dark-600 pt-4 sm:flex-row'>
        <button
          type='button'
          onClick={onClose}
          disabled={isSending}
          className='min-h-10 flex-1 rounded-lg border border-dark-600 bg-alpine-50 px-4 py-2 text-sm font-medium text-alpine-900 transition-colors hover:bg-dark-700 focus:outline-hidden focus:ring-2 focus:ring-brand-500 disabled:cursor-not-allowed disabled:opacity-50'
        >
          {t('cancel')}
        </button>
        <button
          type='submit'
          data-testid='confirm-release-live-stop'
          disabled={!canSend}
          className='min-h-10 flex-1 rounded-lg bg-primary-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-primary-700 focus:outline-hidden focus:ring-2 focus:ring-brand-500 disabled:cursor-not-allowed disabled:opacity-50'
        >
          {isSending ? t('chrome.liveHaltRelease.submitting') : t('chrome.liveHaltRelease.trigger')}
        </button>
      </div>
    </form>
  )
}

/**
 * Release of the durable live halt latch, for active human administrators
 * (``reset:live_halt``), on phones and desktops.
 *
 * The button appears only while a stop is set, and not in time travel, where the web app
 * sends no changes. The dialog reads the stop again when it opens, shows it, asks for a
 * reason and a confirmation, and sends the reviewed episode to
 * ``POST /api/live-halt/reset``. It never changes ``live_trading_mode``, never overrides
 * unresolved orders and never closes a loss budget.
 *
 * After a release the button is gone, so the focus goes to ``returnFocusRef``.
 */
export const ReleaseLiveStopControl: React.FC<ReleaseLiveStopControlProps> = ({
  mode,
  latch,
  onRefreshStatus,
  onReviewOpen,
  returnFocusRef,
}) => {
  const { t } = useTranslation('common')
  const { isAuthenticated, user } = useAuth()
  const isTimeTraveling = useIsReadOnly()
  const sendingRef = useRef(false)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    if (!open) {
      return
    }

    const returnFocus = returnFocusRef.current

    return () => {
      if (document.activeElement === document.body) {
        returnFocus?.focus()
      }
    }
  }, [open, returnFocusRef])

  if (isTimeTraveling || !canReleaseLiveStop(isAuthenticated, user)) {
    return null
  }

  const handleOpen = () => {
    setOpen(true)
    onReviewOpen()
  }

  const handleClose = () => {
    if (!sendingRef.current) {
      setOpen(false)
    }
  }

  return (
    <>
      {latch.status === 'latched' && (
        <button
          type='button'
          data-testid='release-live-stop-button'
          onClick={handleOpen}
          className='inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg border border-dark-600 bg-alpine-50 px-3 py-1.5 text-xs font-semibold text-alpine-900 transition-colors hover:bg-dark-700 focus:outline-hidden focus:ring-2 focus:ring-brand-500'
        >
          <LockOpen size={14} aria-hidden='true' className='shrink-0' />
          <span>{t('chrome.liveHaltRelease.trigger')}</span>
        </button>
      )}
      <Modal
        open={open}
        onClose={handleClose}
        title={t('chrome.liveHaltRelease.trigger')}
        size='md'
      >
        <ReleaseForm
          mode={mode}
          latch={latch}
          onRefreshStatus={onRefreshStatus}
          sendingRef={sendingRef}
          onClose={handleClose}
        />
      </Modal>
    </>
  )
}
