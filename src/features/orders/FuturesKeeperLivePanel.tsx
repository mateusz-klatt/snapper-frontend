import React, { useMemo, useState } from 'react'
import clsx from 'clsx'
import { RefreshCw, ShieldAlert } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { v4 as uuidv4 } from 'uuid'
import {
  useFuturesKeeperLiveRequest,
  useFuturesKeeperOwnerState,
  useSubmitFuturesKeeperLiveClose,
  useSubmitFuturesKeeperLiveOpen,
} from '../../hooks/queries/futures-keeper'
import { useIsReadOnly } from '../../hooks/useIsReadOnly'
import {
  classifyFuturesKeeperError,
  type ClassifiedFuturesKeeperError,
} from '../../lib/api/futures-keeper'
import { formatDateTime } from '../../lib/dateFormat'
import { LABEL_TONES } from '../../lib/labelTones'
import { canOperateFuturesKeeperLive } from '../../lib/liveSafetyTruth'
import { useAuth } from '../../stores/auth'
import type { AppLocale } from '../../i18n/types'
import type {
  FuturesKeeperBindingView,
  FuturesKeeperContractPreview,
  FuturesKeeperRequestView,
} from '../../types/api'

type KeeperInstrument = FuturesKeeperContractPreview['instrument']
type KeeperSide = 'buy' | 'sell'

const POSITIVE_DECIMAL_RE = /^(?:\d+(?:\.\d+)?|\.\d+)$/

const parsePositiveDecimal = (raw: string): number | null => {
  const trimmed = raw.trim()

  if (!POSITIVE_DECIMAL_RE.test(trimmed)) {
    return null
  }

  const parsed = Number(trimmed)

  return Number.isFinite(parsed) && parsed > 0 ? parsed : null
}

const bindingKey = (binding: FuturesKeeperBindingView | null | undefined): string =>
  binding === null || binding === undefined
    ? 'none'
    : `${binding.wallet_public_id}:${binding.credential_public_id}:${binding.credential_timestamp}:${binding.identity_proof_public_id}`

const statusTone = (status: FuturesKeeperRequestView['status']): string => {
  switch (status) {
    case 'closed':
      return LABEL_TONES.success
    case 'open':
    case 'queued':
    case 'claimed':
      return LABEL_TONES.info
    case 'closing':
    case 'venue_unknown':
      return LABEL_TONES.warning
    case 'refused':
      return LABEL_TONES.danger
    case 'expired':
      return LABEL_TONES.neutral
  }
}

const formatActionError = (
  classified: ClassifiedFuturesKeeperError,
  t: ReturnType<typeof useTranslation<'orders'>>['t']
): string => {
  if (classified.kind === 'refused') {
    return t('futuresKeeper.errors.refused', {
      code: classified.errorCode ?? t('futuresKeeper.errors.unknownCode'),
    })
  }

  return t(`futuresKeeper.errors.${classified.kind}`)
}

const BindingSummary: React.FC<{
  readonly binding: FuturesKeeperBindingView | null | undefined
  readonly bindingError: string | null | undefined
  readonly walletResultUsd: string | null | undefined
}> = ({ binding, bindingError, walletResultUsd }) => {
  const { t, i18n } = useTranslation('orders')

  if (binding === null || binding === undefined) {
    return (
      <div
        role='alert'
        className='rounded-xl border border-loss-500/40 bg-loss-900/10 p-3 text-xs text-loss-700'
      >
        {bindingError ?? t('futuresKeeper.binding.unavailable')}
      </div>
    )
  }

  return (
    <dl className='grid grid-cols-1 gap-2 rounded-xl border border-dark-600 bg-dark-700/40 p-3 text-xs sm:grid-cols-2 lg:grid-cols-3'>
      <div>
        <dt className='text-muted-500'>{t('futuresKeeper.binding.environment')}</dt>
        <dd className='font-mono font-medium text-alpine-900'>{binding.environment}</dd>
      </div>
      <div>
        <dt className='text-muted-500'>{t('futuresKeeper.binding.nativeAccount')}</dt>
        <dd className='font-mono text-alpine-900 break-all'>{binding.native_account_id}</dd>
      </div>
      <div>
        <dt className='text-muted-500'>{t('futuresKeeper.binding.wallet')}</dt>
        <dd className='font-mono text-alpine-900 break-all'>{binding.wallet_public_id}</dd>
      </div>
      <div>
        <dt className='text-muted-500'>{t('futuresKeeper.binding.credentialRevision')}</dt>
        <dd className='text-alpine-900'>
          {formatDateTime(new Date(binding.credential_timestamp), i18n.language as AppLocale)}
        </dd>
      </div>
      <div>
        <dt className='text-muted-500'>{t('futuresKeeper.binding.identityProof')}</dt>
        <dd className='font-mono text-alpine-900 break-all'>{binding.identity_proof_public_id}</dd>
      </div>
      <div>
        <dt className='text-muted-500'>{t('futuresKeeper.binding.walletResult')}</dt>
        <dd className='font-mono font-medium text-alpine-900'>
          {walletResultUsd === null || walletResultUsd === undefined
            ? t('futuresKeeper.common.none')
            : `${walletResultUsd} USD`}
        </dd>
      </div>
    </dl>
  )
}

interface ScopedCloseCardProps {
  readonly openRequest: FuturesKeeperRequestView
  readonly binding: FuturesKeeperBindingView | null
  readonly webEnabled: boolean
  readonly hasActiveCloseChild: boolean
  readonly onSubmitted: (request: FuturesKeeperRequestView) => void
}

const ScopedCloseCard: React.FC<ScopedCloseCardProps> = ({
  openRequest,
  binding,
  webEnabled,
  hasActiveCloseChild,
  onSubmitted,
}) => {
  const { t } = useTranslation('orders')
  const closeMutation = useSubmitFuturesKeeperLiveClose()
  const pinSignature = `${bindingKey(binding)}:${openRequest.public_id}`
  const [confirmSignature, setConfirmSignature] = useState<string | null>(null)
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => uuidv4())
  const [feedback, setFeedback] = useState<{
    readonly tone: 'status' | 'alert'
    readonly text: string
  } | null>(null)

  const confirmedClose = confirmSignature === pinSignature
  const activeBinding =
    webEnabled &&
    binding !== null &&
    !hasActiveCloseChild &&
    confirmedClose &&
    !closeMutation.isPending
      ? binding
      : null

  const handleCloseSubmit = async (pinnedBinding: FuturesKeeperBindingView) => {
    setFeedback(null)

    try {
      const receipt = await closeMutation.mutateAsync({
        wallet_public_id: pinnedBinding.wallet_public_id,
        credential_public_id: pinnedBinding.credential_public_id,
        credential_timestamp: pinnedBinding.credential_timestamp,
        identity_proof_public_id: pinnedBinding.identity_proof_public_id,
        parent_open_public_id: openRequest.public_id,
        idempotency_key: idempotencyKey,
        confirmed_close: true,
      })

      setConfirmSignature(null)
      setIdempotencyKey(uuidv4())
      setFeedback({
        tone: 'status',
        text: t('futuresKeeper.close.accepted', {
          id: receipt.request.public_id,
          status: t(`futuresKeeper.status.${receipt.request.status}`),
        }),
      })
      onSubmitted(receipt.request)
    } catch (error: unknown) {
      const classified = classifyFuturesKeeperError(error)

      if (classified.kind !== 'unknown_outcome') {
        setIdempotencyKey(uuidv4())
      }

      setConfirmSignature(null)
      setFeedback({
        tone: 'alert',
        text: formatActionError(classified, t),
      })
    }
  }

  return (
    <div className='mt-3 space-y-2 rounded-lg border border-dark-600 bg-alpine-50 p-3'>
      {hasActiveCloseChild ? (
        <p className='text-xs text-muted-500'>{t('futuresKeeper.close.alreadyClosing')}</p>
      ) : (
        <>
          <label className='flex items-start gap-2 text-xs text-alpine-900'>
            <input
              type='checkbox'
              checked={confirmedClose}
              disabled={!webEnabled || binding === null || closeMutation.isPending}
              onChange={event => setConfirmSignature(event.target.checked ? pinSignature : null)}
              className='mt-0.5'
            />
            <span>
              {t('futuresKeeper.close.confirmLabel', {
                instrument: openRequest.instrument,
                id: openRequest.public_id,
              })}
            </span>
          </label>
          <button
            type='button'
            disabled={activeBinding === null}
            onClick={
              activeBinding === null ? undefined : () => void handleCloseSubmit(activeBinding)
            }
            data-testid={`futures-keeper-close-${openRequest.public_id}`}
            className='rounded-lg border border-loss-500 px-3 py-1.5 text-xs font-medium text-loss-700 transition-colors hover:bg-loss-900/20 disabled:cursor-not-allowed disabled:opacity-50'
          >
            {closeMutation.isPending
              ? t('futuresKeeper.close.submitting')
              : t('futuresKeeper.close.submit')}
          </button>
        </>
      )}
      {feedback !== null && (
        <p
          role={feedback.tone}
          className={clsx(
            'text-xs font-medium',
            feedback.tone === 'alert' ? 'text-loss-700' : 'text-alpine-900'
          )}
        >
          {feedback.text}
        </p>
      )}
    </div>
  )
}

const RequestRowCard: React.FC<{
  readonly request: FuturesKeeperRequestView
  readonly binding: FuturesKeeperBindingView | null
  readonly webEnabled: boolean
  readonly activeCloseParents: ReadonlySet<string>
  readonly onTrack: (publicId: string) => void
  readonly onSubmitted: (request: FuturesKeeperRequestView) => void
}> = ({ request, binding, webEnabled, activeCloseParents, onTrack, onSubmitted }) => {
  const { t, i18n } = useTranslation('orders')
  const locale = i18n.language as AppLocale

  return (
    <li className='rounded-xl border border-dark-600 bg-dark-700/30 p-3 text-xs'>
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <div className='flex flex-wrap items-center gap-2'>
          <span className='font-semibold text-alpine-900'>{request.instrument}</span>
          <span className='uppercase text-muted-500'>
            {t(`futuresKeeper.actions.${request.action}`)}
          </span>
          {request.side !== null && request.side !== undefined && (
            <span
              className={
                request.side === 'buy'
                  ? 'font-medium text-rising-700'
                  : 'font-medium text-falling-700'
              }
            >
              {t(`newOrderModal.sideOptions.${request.side}`)}
            </span>
          )}
          {request.size !== null && request.size !== undefined && (
            <span className='font-mono text-alpine-900'>{request.size}</span>
          )}
        </div>
        <div className='flex items-center gap-2'>
          <span
            className={clsx(
              'rounded-full px-2 py-0.5 text-xs font-medium',
              statusTone(request.status)
            )}
          >
            {t(`futuresKeeper.status.${request.status}`)}
          </span>
          <button
            type='button'
            onClick={() => onTrack(request.public_id)}
            className='rounded-md border border-dark-600 px-2 py-0.5 text-xs text-alpine-900 hover:bg-muted-200'
          >
            {t('futuresKeeper.requests.checkStatus')}
          </button>
        </div>
      </div>
      <div className='mt-2 flex flex-wrap gap-x-4 gap-y-1 text-muted-500'>
        <span className='font-mono'>{request.public_id}</span>
        <span>
          {t('futuresKeeper.requests.created', {
            time: formatDateTime(new Date(request.created_at), locale),
          })}
        </span>
        {request.refusal_code !== null && request.refusal_code !== undefined && (
          <span className='font-medium text-loss-700'>
            {t('futuresKeeper.requests.refusalReason', { code: request.refusal_code })}
          </span>
        )}
      </div>
      {request.action === 'open' && request.status === 'open' && (
        <ScopedCloseCard
          openRequest={request}
          binding={binding}
          webEnabled={webEnabled}
          hasActiveCloseChild={activeCloseParents.has(request.public_id)}
          onSubmitted={onSubmitted}
        />
      )}
    </li>
  )
}

/**
 * Owner-only live manual Kraken Futures keeper controls rendered on the Orders
 * view exclusively for an active human owner outside time travel.
 */
export const FuturesKeeperLivePanel: React.FC = () => {
  const { t, i18n } = useTranslation('orders')
  const { isAuthenticated, user } = useAuth()
  const readOnly = useIsReadOnly()
  const canOperate = !readOnly && canOperateFuturesKeeperLive(isAuthenticated, user)

  const stateQuery = useFuturesKeeperOwnerState()
  const openMutation = useSubmitFuturesKeeperLiveOpen()
  const [trackedRequestId, setTrackedRequestId] = useState<string | null>(null)
  const trackedQuery = useFuturesKeeperLiveRequest(trackedRequestId)

  const [selectedInstrument, setSelectedInstrument] = useState<KeeperInstrument>('BTC-USD-PERP')
  const [side, setSide] = useState<KeeperSide>('buy')
  const [sizeText, setSizeText] = useState<string | null>(null)
  const [referencePriceText, setReferencePriceText] = useState<string>('')
  const [validForSecondsText, setValidForSecondsText] = useState<string>('300')
  const [confirmSignature, setConfirmSignature] = useState<string | null>(null)
  const [openIdempotencyKey, setOpenIdempotencyKey] = useState<string>(() => uuidv4())
  const [openFeedback, setOpenFeedback] = useState<{
    readonly tone: 'status' | 'alert'
    readonly text: string
  } | null>(null)

  const state = stateQuery.data
  const contracts = state?.contracts ?? []
  const selectedContract =
    contracts.find(item => item.instrument === selectedInstrument) ?? contracts[0] ?? null
  const binding = state?.binding ?? null
  const effectiveSize = sizeText ?? selectedContract?.step_size ?? ''
  const parsedSize = parsePositiveDecimal(effectiveSize)
  const parsedPrice = parsePositiveDecimal(referencePriceText)
  const parsedValidFor = Number(validForSecondsText)
  const validForOk =
    Number.isInteger(parsedValidFor) &&
    parsedValidFor >= 15 &&
    parsedValidFor <= (selectedContract?.max_valid_seconds ?? 300)
  const estimatedNotional =
    parsedSize !== null && parsedPrice !== null ? parsedSize * parsedPrice : null
  const maxSize =
    selectedContract !== null ? Number(selectedContract.max_size) : Number.POSITIVE_INFINITY
  const sizeExceedsMax = parsedSize !== null && parsedSize > maxSize
  const maxNotional =
    selectedContract !== null ? Number(selectedContract.max_notional_usd) : Number.POSITIVE_INFINITY
  const notionalExceedsCap = estimatedNotional !== null && estimatedNotional > maxNotional

  const openSignature = `${bindingKey(binding)}:${selectedContract?.instrument ?? selectedInstrument}:${side}:${effectiveSize.trim()}:${referencePriceText.trim()}:${validForSecondsText.trim()}`
  const confirmedRealMoney = confirmSignature === openSignature

  const displayedRequests = useMemo(() => {
    if (state === undefined) {
      return []
    }

    const list = [...state.active_requests]

    if (
      state.latest_request !== null &&
      state.latest_request !== undefined &&
      !list.some(item => item.public_id === state.latest_request?.public_id)
    ) {
      list.push(state.latest_request)
    }

    return list
  }, [state])

  const activeCloseParents = useMemo(() => {
    const ids = new Set<string>()

    for (const item of state?.active_requests ?? []) {
      if (
        item.action === 'close' &&
        item.parent_open_public_id !== null &&
        item.parent_open_public_id !== undefined
      ) {
        ids.add(item.parent_open_public_id)
      }
    }

    return ids
  }, [state])

  if (!canOperate) {
    return null
  }

  const openStateReady = stateQuery.isSuccess && stateQuery.fetchStatus === 'idle'
  const openBlockedByContract =
    selectedContract === null ||
    !selectedContract.configured ||
    selectedContract.strategy_window_active ||
    selectedContract.has_open_round ||
    selectedContract.loss_limit_reached
  const activeOpenBinding =
    openStateReady &&
    state !== undefined &&
    state.web_enabled &&
    state.switch === 'on' &&
    (state.live_obstacle === null || state.live_obstacle === undefined) &&
    binding !== null &&
    !openBlockedByContract &&
    parsedSize !== null &&
    !sizeExceedsMax &&
    parsedPrice !== null &&
    !notionalExceedsCap &&
    validForOk &&
    confirmedRealMoney &&
    !openMutation.isPending
      ? { binding, contract: selectedContract }
      : null

  const onEditOpenPayload = (apply: () => void) => {
    apply()
    setConfirmSignature(null)
    setOpenIdempotencyKey(uuidv4())
    setOpenFeedback(null)
  }

  const handleOpenSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()

    if (activeOpenBinding === null) {
      return
    }

    setOpenFeedback(null)

    try {
      const receipt = await openMutation.mutateAsync({
        wallet_public_id: activeOpenBinding.binding.wallet_public_id,
        credential_public_id: activeOpenBinding.binding.credential_public_id,
        credential_timestamp: activeOpenBinding.binding.credential_timestamp,
        identity_proof_public_id: activeOpenBinding.binding.identity_proof_public_id,
        instrument: activeOpenBinding.contract.instrument,
        side,
        size: effectiveSize.trim(),
        reference_price: referencePriceText.trim(),
        reference_price_at: new Date().toISOString(),
        idempotency_key: openIdempotencyKey,
        valid_for_seconds: parsedValidFor,
        confirmed_real_money: true,
      })

      setConfirmSignature(null)
      setOpenIdempotencyKey(uuidv4())
      setTrackedRequestId(receipt.request.public_id)
      setOpenFeedback({
        tone: 'status',
        text: t('futuresKeeper.open.accepted', {
          id: receipt.request.public_id,
          status: t(`futuresKeeper.status.${receipt.request.status}`),
        }),
      })
    } catch (error: unknown) {
      const classified = classifyFuturesKeeperError(error)

      if (classified.kind !== 'unknown_outcome') {
        setOpenIdempotencyKey(uuidv4())
      }

      setConfirmSignature(null)
      setOpenFeedback({
        tone: 'alert',
        text: formatActionError(classified, t),
      })
    }
  }

  const locale = i18n.language as AppLocale

  return (
    <section
      aria-labelledby='futures-keeper-live-title'
      data-testid='futures-keeper-live-panel'
      className='space-y-4 rounded-2xl border border-dark-600 bg-alpine-50 p-5'
    >
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <div>
          <h3 id='futures-keeper-live-title' className='text-base font-semibold text-alpine-900'>
            {t('futuresKeeper.title')}
          </h3>
          <p className='text-xs text-muted-500'>{t('futuresKeeper.subtitle')}</p>
        </div>
        <div className='flex items-center gap-2'>
          {state !== undefined && (
            <span
              className={clsx(
                'rounded-full px-2.5 py-0.5 text-xs font-medium',
                state.switch === 'on' ? LABEL_TONES.success : LABEL_TONES.warning
              )}
            >
              {t(`futuresKeeper.switch.${state.switch}`)}
            </span>
          )}
          <button
            type='button'
            onClick={() => void stateQuery.refetch()}
            disabled={stateQuery.isFetching}
            className='flex items-center gap-1 rounded-lg border border-dark-600 px-2.5 py-1 text-xs font-medium text-alpine-900 hover:bg-muted-200 disabled:opacity-50'
          >
            <RefreshCw size={12} />
            {t('futuresKeeper.refresh')}
          </button>
        </div>
      </div>

      {stateQuery.isPending && (
        <p className='text-xs text-muted-500'>{t('futuresKeeper.loading')}</p>
      )}

      {stateQuery.isError && (
        <p role='alert' className='text-xs font-medium text-loss-700'>
          {formatActionError(classifyFuturesKeeperError(stateQuery.error), t)}
        </p>
      )}

      {state !== undefined && (
        <>
          {!state.web_enabled && (
            <div
              role='status'
              data-testid='futures-keeper-web-disabled'
              className='flex items-start gap-2 rounded-xl border border-warning-500/40 bg-warning-900/10 p-3 text-xs text-warning-700'
            >
              <ShieldAlert size={16} className='mt-0.5 shrink-0' />
              <span>{t('futuresKeeper.webDisabledBanner')}</span>
            </div>
          )}

          {state.live_obstacle !== null && state.live_obstacle !== undefined && (
            <div
              role='alert'
              data-testid='futures-keeper-obstacle'
              className='rounded-xl border border-loss-500/40 bg-loss-900/10 p-3 text-xs text-loss-700'
            >
              {t('futuresKeeper.liveObstacleBanner', { obstacle: state.live_obstacle })}
            </div>
          )}

          <BindingSummary
            binding={binding}
            bindingError={state.binding_error}
            walletResultUsd={state.wallet_result_usd}
          />

          {selectedContract !== null && (
            <div className='space-y-3 rounded-xl border border-dark-600 p-4'>
              <div className='grid grid-cols-2 gap-3 text-xs sm:grid-cols-4'>
                <div>
                  <div className='text-muted-500'>{t('futuresKeeper.preview.stepSize')}</div>
                  <div className='font-mono text-alpine-900'>{selectedContract.step_size}</div>
                </div>
                <div>
                  <div className='text-muted-500'>{t('futuresKeeper.preview.maxSize')}</div>
                  <div className='font-mono text-alpine-900'>{selectedContract.max_size}</div>
                </div>
                <div>
                  <div className='text-muted-500'>{t('futuresKeeper.preview.maxNotional')}</div>
                  <div className='font-mono text-alpine-900'>
                    ${selectedContract.max_notional_usd}
                  </div>
                </div>
                <div>
                  <div className='text-muted-500'>{t('futuresKeeper.preview.maxHold')}</div>
                  <div className='font-mono text-alpine-900'>
                    {t('futuresKeeper.preview.minutesValue', {
                      minutes: selectedContract.max_hold_minutes,
                    })}
                  </div>
                </div>
              </div>

              {selectedContract.strategy_window_active && (
                <p role='status' className='text-xs font-medium text-warning-700'>
                  {t('futuresKeeper.preview.strategyWindowActive')}
                </p>
              )}
              {selectedContract.next_strategy_reservation_at !== null &&
                selectedContract.next_strategy_reservation_at !== undefined && (
                  <p className='text-xs text-muted-500'>
                    {t('futuresKeeper.preview.nextStrategyReservation', {
                      time: formatDateTime(
                        new Date(selectedContract.next_strategy_reservation_at),
                        locale
                      ),
                    })}
                  </p>
                )}
              {selectedContract.loss_limit_reached && (
                <p role='alert' className='text-xs font-medium text-loss-700'>
                  {t('futuresKeeper.preview.lossLimitReached')}
                </p>
              )}
              {selectedContract.has_open_round && (
                <p role='status' className='text-xs font-medium text-warning-700'>
                  {t('futuresKeeper.preview.hasOpenRound')}
                </p>
              )}
              {selectedContract.target_error !== null &&
                selectedContract.target_error !== undefined && (
                  <p role='alert' className='text-xs font-medium text-loss-700'>
                    {selectedContract.target_error}
                  </p>
                )}

              <form onSubmit={event => void handleOpenSubmit(event)} className='space-y-3 pt-1'>
                <div className='grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5'>
                  <label className='space-y-1 text-xs'>
                    <span className='block text-muted-500'>{t('futuresKeeper.open.contract')}</span>
                    <select
                      value={selectedContract.instrument}
                      onChange={event =>
                        onEditOpenPayload(() => {
                          setSelectedInstrument(event.target.value as KeeperInstrument)
                          setSizeText(null)
                        })
                      }
                      className='w-full rounded-lg border border-dark-600 bg-alpine-50 px-2.5 py-1.5 text-xs text-alpine-900'
                    >
                      {contracts.map(contract => (
                        <option key={contract.instrument} value={contract.instrument}>
                          {contract.instrument}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className='space-y-1 text-xs'>
                    <span className='block text-muted-500'>{t('futuresKeeper.open.side')}</span>
                    <select
                      value={side}
                      onChange={event =>
                        onEditOpenPayload(() => setSide(event.target.value as KeeperSide))
                      }
                      className='w-full rounded-lg border border-dark-600 bg-alpine-50 px-2.5 py-1.5 text-xs text-alpine-900'
                    >
                      <option value='buy'>{t('newOrderModal.sideOptions.buy')}</option>
                      <option value='sell'>{t('newOrderModal.sideOptions.sell')}</option>
                    </select>
                  </label>

                  <label className='space-y-1 text-xs'>
                    <span className='block text-muted-500'>{t('futuresKeeper.open.size')}</span>
                    <input
                      type='text'
                      inputMode='decimal'
                      value={effectiveSize}
                      onChange={event => onEditOpenPayload(() => setSizeText(event.target.value))}
                      className='w-full rounded-lg border border-dark-600 bg-alpine-50 px-2.5 py-1.5 font-mono text-xs text-alpine-900'
                    />
                  </label>

                  <label className='space-y-1 text-xs'>
                    <span className='block text-muted-500'>
                      {t('futuresKeeper.open.referencePrice')}
                    </span>
                    <input
                      type='text'
                      inputMode='decimal'
                      value={referencePriceText}
                      onChange={event =>
                        onEditOpenPayload(() => setReferencePriceText(event.target.value))
                      }
                      className='w-full rounded-lg border border-dark-600 bg-alpine-50 px-2.5 py-1.5 font-mono text-xs text-alpine-900'
                    />
                  </label>

                  <label className='space-y-1 text-xs'>
                    <span className='block text-muted-500'>
                      {t('futuresKeeper.open.validForSeconds')}
                    </span>
                    <input
                      type='number'
                      min={15}
                      max={selectedContract.max_valid_seconds}
                      value={validForSecondsText}
                      onChange={event =>
                        onEditOpenPayload(() => setValidForSecondsText(event.target.value))
                      }
                      className='w-full rounded-lg border border-dark-600 bg-alpine-50 px-2.5 py-1.5 font-mono text-xs text-alpine-900'
                    />
                  </label>
                </div>

                {estimatedNotional !== null && (
                  <p
                    className={clsx(
                      'text-xs font-mono',
                      notionalExceedsCap ? 'font-medium text-loss-700' : 'text-muted-500'
                    )}
                  >
                    {notionalExceedsCap
                      ? t('futuresKeeper.open.notionalExceedsCap', {
                          notional: estimatedNotional.toFixed(2),
                          cap: selectedContract.max_notional_usd,
                        })
                      : t('futuresKeeper.open.estimatedNotional', {
                          notional: estimatedNotional.toFixed(2),
                        })}
                  </p>
                )}

                <label className='flex items-start gap-2 text-xs text-alpine-900'>
                  <input
                    type='checkbox'
                    checked={confirmedRealMoney}
                    disabled={
                      !openStateReady ||
                      !state.web_enabled ||
                      binding === null ||
                      openMutation.isPending
                    }
                    onChange={event =>
                      setConfirmSignature(event.target.checked ? openSignature : null)
                    }
                    className='mt-0.5'
                  />
                  <span>{t('futuresKeeper.open.confirmRealMoney')}</span>
                </label>

                <button
                  type='submit'
                  disabled={activeOpenBinding === null}
                  data-testid='futures-keeper-open-submit'
                  className='rounded-lg bg-primary-600 px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-primary-700 disabled:cursor-not-allowed disabled:opacity-50'
                >
                  {openMutation.isPending
                    ? t('futuresKeeper.open.submitting')
                    : t('futuresKeeper.open.submit')}
                </button>

                {openFeedback !== null && (
                  <p
                    role={openFeedback.tone}
                    className={clsx(
                      'text-xs font-medium',
                      openFeedback.tone === 'alert' ? 'text-loss-700' : 'text-alpine-900'
                    )}
                  >
                    {openFeedback.text}
                  </p>
                )}
              </form>
            </div>
          )}

          {trackedRequestId !== null && trackedQuery.data !== undefined && (
            <div
              role='status'
              data-testid='futures-keeper-tracked-status'
              className='rounded-xl border border-dark-600 bg-dark-700/30 p-3 text-xs text-alpine-900'
            >
              {t('futuresKeeper.requests.trackedSummary', {
                id: trackedQuery.data.request.public_id,
                status: t(`futuresKeeper.status.${trackedQuery.data.request.status}`),
              })}
            </div>
          )}

          {displayedRequests.length > 0 && (
            <div className='space-y-2'>
              <h4 className='text-xs font-semibold uppercase tracking-wide text-muted-500'>
                {t('futuresKeeper.requests.title')}
              </h4>
              <ul className='space-y-2'>
                {displayedRequests.map(item => (
                  <RequestRowCard
                    key={item.public_id}
                    request={item}
                    binding={binding}
                    webEnabled={state.web_enabled}
                    activeCloseParents={activeCloseParents}
                    onTrack={setTrackedRequestId}
                    onSubmitted={submitted => setTrackedRequestId(submitted.public_id)}
                  />
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </section>
  )
}
