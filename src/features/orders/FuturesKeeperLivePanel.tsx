import React, { useMemo, useRef, useState } from 'react'
import clsx from 'clsx'
import { RefreshCw, ShieldAlert } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import {
  useFuturesKeeperLiveRequest,
  useFuturesKeeperOwnerState,
  useSubmitFuturesKeeperLiveClose,
  useSubmitFuturesKeeperLiveOpen,
} from '../../hooks/queries/futures-keeper'
import { useIsReadOnly } from '../../hooks/useIsReadOnly'
import {
  classifyFuturesKeeperError,
  classifyFuturesKeeperObstacle,
  endsFuturesKeeperAttempt,
  prepareFuturesKeeperLiveClose,
  prepareFuturesKeeperLiveOpen,
  readFuturesKeeperErrorMessage,
  recoverFuturesKeeperReceipt,
  type ClassifiedFuturesKeeperError,
} from '../../lib/api/futures-keeper'
import { formatDateTime } from '../../lib/dateFormat'
import {
  matchesKeeperAccount,
  useFuturesKeeperCloseAttempt,
  useFuturesKeeperOpenAttempt,
  type FuturesKeeperOpenAttempt,
} from '../../lib/futuresKeeperAttempt'
import { LABEL_TONES } from '../../lib/labelTones'
import { canOperateFuturesKeeperLive } from '../../lib/liveSafetyTruth'
import { useAppStore } from '../../stores/app'
import { useAuth, useAuthStore } from '../../stores/auth'
import type { AppLocale } from '../../i18n/types'
import type {
  FuturesKeeperBindingView,
  FuturesKeeperContractPreview,
  FuturesKeeperRequestView,
} from '../../types/api'

type KeeperInstrument = FuturesKeeperContractPreview['instrument']
type KeeperSide = 'buy' | 'sell'

interface OpenDraft {
  readonly instrument: KeeperInstrument
  readonly side: KeeperSide
  readonly size: string | null
  readonly price: string
  readonly priceEnteredAt: string | null
  readonly validForSeconds: string
}

const MAX_REFERENCE_AGE_MS = 5 * 60 * 1000
const FINAL_ANSWER_DELAY_MS = 60 * 1000
const POSITIVE_DECIMAL_RE = /^(?:\d+(?:\.\d+)?|\.\d+)$/
const EMPTY_DRAFT: OpenDraft = {
  instrument: 'BTC-USD-PERP',
  side: 'buy',
  size: null,
  price: '',
  priceEnteredAt: null,
  validForSeconds: '300',
}

const draftOf = ({ body }: FuturesKeeperOpenAttempt): OpenDraft => ({
  instrument: body.instrument,
  side: body.side,
  size: body.size,
  price: body.reference_price,
  priceEnteredAt: body.reference_price_at,
  validForSeconds: String(body.valid_for_seconds),
})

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

const ownerStillCurrent = (ownerId: string): boolean => {
  const { isAuthenticated, user } = useAuthStore.getState()

  return user?.public_id === ownerId && canOperateFuturesKeeperLive(isAuthenticated, user)
}

const formatUsdLimit = (
  value: string | null | undefined,
  noneLabel: string,
  suffix = ''
): string => (value !== null && value !== undefined ? `$${value}${suffix}` : noneLabel)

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

const formatRefusedLabel = (
  errorCode: string | null,
  detailMessage: string | null,
  t: ReturnType<typeof useTranslation<'orders'>>['t']
): string => {
  const label = t('futuresKeeper.errors.refused', {
    code: errorCode ?? t('futuresKeeper.errors.unknownCode'),
  })

  return detailMessage === null ? label : `${label} ${detailMessage}`
}

const formatActionError = (
  classified: ClassifiedFuturesKeeperError,
  t: ReturnType<typeof useTranslation<'orders'>>['t'],
  detailMessage: string | null
): string =>
  classified.kind === 'refused'
    ? formatRefusedLabel(classified.errorCode, detailMessage, t)
    : t(`futuresKeeper.errors.${classified.kind}`)

const formatFailedSubmitError = (
  classified: ClassifiedFuturesKeeperError,
  dispatched: boolean,
  t: ReturnType<typeof useTranslation<'orders'>>['t'],
  detailMessage: string | null
): string =>
  !dispatched && classified.kind === 'unknown_outcome'
    ? formatRefusedLabel(classified.errorCode, detailMessage, t)
    : formatActionError(classified, t, detailMessage)

const bindingFromRequest = (request: FuturesKeeperRequestView): FuturesKeeperBindingView => ({
  wallet_public_id: request.wallet_public_id,
  native_account_id: request.native_account_id,
  environment: request.environment,
  credential_public_id: request.credential_public_id,
  credential_timestamp: request.credential_timestamp,
  identity_proof_public_id: request.identity_proof_public_id,
})

const resolveCloseBinding = (
  openRequest: FuturesKeeperRequestView,
  binding: FuturesKeeperBindingView | null,
  walletPublicId: string | null,
  hasBlockedCloseChild: boolean
): FuturesKeeperBindingView | null => {
  if (binding !== null) {
    return matchesKeeperAccount(openRequest, binding) ? binding : null
  }

  if (walletPublicId === null && openRequest.close_blocked !== true && !hasBlockedCloseChild) {
    return bindingFromRequest(openRequest)
  }

  return null
}

const FinalAnswerTime: React.FC<{ readonly expiresAt: string }> = ({ expiresAt }) => {
  const { t, i18n } = useTranslation('orders')

  return (
    <p className='text-xs text-muted-500'>
      {t('futuresKeeper.requests.finalAnswerAfter', {
        time: formatDateTime(
          new Date(Date.parse(expiresAt) + FINAL_ANSWER_DELAY_MS),
          i18n.language as AppLocale,
          { dateStyle: 'medium', timeStyle: 'medium' }
        ),
      })}
    </p>
  )
}

const BindingSummary: React.FC<{
  readonly binding: FuturesKeeperBindingView | null | undefined
  readonly walletResultUsd: string | null | undefined
}> = ({ binding, walletResultUsd }) => {
  const { t, i18n } = useTranslation('orders')

  if (binding === null || binding === undefined) {
    return (
      <div
        role='alert'
        className='rounded-xl border border-loss-500/40 bg-loss-900/10 p-3 text-xs text-loss-700'
      >
        {t('futuresKeeper.binding.unavailable')}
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
  readonly ownerId: string
  readonly walletPublicId: string | null
  readonly openRequest: FuturesKeeperRequestView
  readonly binding: FuturesKeeperBindingView | null
  readonly hasActiveCloseChild: boolean
  readonly hasBlockedCloseChild: boolean
  readonly onSubmitted: (request: FuturesKeeperRequestView) => void
}

const ScopedCloseCard: React.FC<ScopedCloseCardProps> = ({
  ownerId,
  walletPublicId,
  openRequest,
  binding,
  hasActiveCloseChild,
  hasBlockedCloseChild,
  onSubmitted,
}) => {
  const { t } = useTranslation('orders')
  const closeMutation = useSubmitFuturesKeeperLiveClose()
  const closeJournal = useFuturesKeeperCloseAttempt(ownerId, openRequest.public_id)
  const effectiveBinding = resolveCloseBinding(
    openRequest,
    binding,
    walletPublicId,
    hasBlockedCloseChild
  )
  const pinSignature = `${bindingKey(effectiveBinding)}:${openRequest.public_id}`
  const [confirmSignature, setConfirmSignature] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<{
    readonly tone: 'status' | 'alert'
    readonly text: string
  } | null>(null)

  const doingClose = useRef(false)
  const [closeBusy, setCloseBusy] = useState(false)
  const confirmedClose = confirmSignature === pinSignature
  const matchingBinding = effectiveBinding
  const pendingClose = closeJournal.attempt
  const canConfirmClose =
    matchingBinding !== null && pendingClose === null && openRequest.status === 'open' && !closeBusy
  const activeBinding =
    canConfirmClose && !hasActiveCloseChild && confirmedClose ? matchingBinding : null

  const handleCloseSubmit = async (
    command: NonNullable<typeof pendingClose> | FuturesKeeperBindingView
  ) => {
    if (doingClose.current) return

    doingClose.current = true
    setCloseBusy(true)
    setFeedback(null)
    let started: typeof pendingClose = null
    let dispatched = false
    let resolved = false

    try {
      if ('body' in command) {
        if (!closeJournal.begin(command)) return
        started = command
        dispatched = true
        const receipt = await recoverFuturesKeeperReceipt(
          command.body.wallet_public_id,
          command.body.idempotency_key
        )

        onSubmitted(receipt.request)
      } else {
        const terms = {
          wallet_public_id: command.wallet_public_id,
          parent_open_public_id: openRequest.public_id,
        }
        const activeWalletId = useAppStore.getState().currentWalletPublicId
        const { idempotency_key, confirmation_proof, expires_at } =
          await prepareFuturesKeeperLiveClose(terms)

        if (
          !ownerStillCurrent(ownerId) ||
          useAppStore.getState().currentWalletPublicId !== activeWalletId
        )
          return

        const attempt = {
          binding: command,
          body: { ...terms, idempotency_key, confirmed_close: true as const },
          expires_at,
        }

        if (closeJournal.available) {
          const outcome = closeJournal.attemptWrite(attempt)

          if (outcome === 'conflict') return
          if (outcome === 'started') started = attempt
        }

        dispatched = true
        const receipt = await closeMutation.mutateAsync({ ...attempt.body, confirmation_proof })

        onSubmitted(receipt.request)
        setFeedback({
          tone: 'status',
          text: t('futuresKeeper.close.accepted', {
            id: receipt.request.public_id,
            status: t(`futuresKeeper.status.${receipt.request.status}`),
          }),
        })
      }

      resolved = true
    } catch (error: unknown) {
      const classified = classifyFuturesKeeperError(error)

      resolved = endsFuturesKeeperAttempt(classified, pendingClose !== null)
      setFeedback({
        tone: 'alert',
        text: formatFailedSubmitError(
          classified,
          dispatched,
          t,
          readFuturesKeeperErrorMessage(error)
        ),
      })
    } finally {
      if (started !== null) closeJournal.end(started, resolved)
      setConfirmSignature(null)
      setCloseBusy(false)
      doingClose.current = false
    }
  }

  const closeFeedback =
    feedback ??
    (closeJournal.attempt !== null && !closeBusy
      ? { tone: 'alert' as const, text: t('futuresKeeper.errors.unknown_outcome') }
      : null)

  return (
    <div className='mt-3 space-y-2 rounded-lg border border-dark-600 bg-alpine-50 p-3'>
      {(matchingBinding === null || openRequest.close_blocked === true) && (
        <p role='alert' className='text-xs font-medium text-loss-700'>
          {t('futuresKeeper.close.restoreBinding')}
        </p>
      )}
      {pendingClose !== null ? (
        <button
          type='button'
          data-testid={`futures-keeper-recover-close-${openRequest.public_id}`}
          disabled={closeBusy}
          onClick={() => void handleCloseSubmit(pendingClose)}
          className='rounded-md border border-dark-600 px-2 py-0.5 text-xs text-alpine-900 hover:bg-muted-200'
        >
          {t('futuresKeeper.requests.checkStatus')}
        </button>
      ) : hasActiveCloseChild ? (
        <p className='text-xs text-muted-500'>{t('futuresKeeper.close.alreadyClosing')}</p>
      ) : (
        <>
          <label className='flex items-start gap-2 text-xs text-alpine-900'>
            <input
              type='checkbox'
              checked={confirmedClose}
              disabled={!canConfirmClose}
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
            {closeBusy ? t('futuresKeeper.close.submitting') : t('futuresKeeper.close.submit')}
          </button>
        </>
      )}
      {closeFeedback !== null && (
        <p
          role={closeFeedback.tone}
          className={clsx(
            'text-xs font-medium',
            closeFeedback.tone === 'alert' ? 'text-loss-700' : 'text-alpine-900'
          )}
        >
          {closeFeedback.text}
        </p>
      )}
      {pendingClose !== null && !closeBusy && (
        <FinalAnswerTime expiresAt={pendingClose.expires_at} />
      )}
    </div>
  )
}

const RequestRowCard: React.FC<{
  readonly ownerId: string
  readonly walletPublicId: string | null
  readonly request: FuturesKeeperRequestView
  readonly binding: FuturesKeeperBindingView | null
  readonly activeCloseParents: ReadonlySet<string>
  readonly activeCloseBlockedParents: ReadonlySet<string>
  readonly onTrack: (publicId: string) => void
  readonly onSubmitted: (request: FuturesKeeperRequestView) => void
}> = ({
  ownerId,
  walletPublicId,
  request,
  binding,
  activeCloseParents,
  activeCloseBlockedParents,
  onTrack,
  onSubmitted,
}) => {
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
          {request.filled_size !== null && request.filled_size !== undefined && (
            <span className='font-mono text-muted-500'>
              {t('futuresKeeper.requests.filledSize', { size: request.filled_size })}
            </span>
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
      {request.action === 'close' && request.close_blocked === true && (
        <p role='alert' className='mt-2 text-xs font-medium text-loss-700'>
          {t('futuresKeeper.close.restoreBinding')}
        </p>
      )}
      {request.action === 'open' && (request.status === 'open' || request.status === 'closing') && (
        <ScopedCloseCard
          ownerId={ownerId}
          walletPublicId={walletPublicId}
          openRequest={request}
          binding={binding}
          hasActiveCloseChild={activeCloseParents.has(request.public_id)}
          hasBlockedCloseChild={activeCloseBlockedParents.has(request.public_id)}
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
  const { isAuthenticated, user } = useAuth()
  const readOnly = useIsReadOnly()
  const walletPublicId = useAppStore(state => state.currentWalletPublicId)

  if (readOnly || user === null || !canOperateFuturesKeeperLive(isAuthenticated, user)) {
    return null
  }

  return (
    <OwnerPanel
      key={`${user.public_id}:${walletPublicId ?? 'auto'}`}
      ownerId={user.public_id}
      walletPublicId={walletPublicId}
    />
  )
}

const OwnerPanel: React.FC<{
  readonly ownerId: string
  readonly walletPublicId: string | null
}> = ({ ownerId, walletPublicId }) => {
  const { t, i18n } = useTranslation('orders')
  const stateQuery = useFuturesKeeperOwnerState(walletPublicId)
  const openMutation = useSubmitFuturesKeeperLiveOpen()
  const openJournal = useFuturesKeeperOpenAttempt(ownerId)
  const pendingOpen = openJournal.attempt
  const scopedPendingOpen =
    walletPublicId === null || pendingOpen?.binding.wallet_public_id === walletPublicId
      ? pendingOpen
      : null
  const [trackedRequestId, setTrackedRequestId] = useState<string | null>(null)
  const trackedQuery = useFuturesKeeperLiveRequest(trackedRequestId)

  const pendingDraft = scopedPendingOpen === null ? null : draftOf(scopedPendingOpen)
  const [ownDraft, setOwnDraft] = useState(pendingDraft ?? EMPTY_DRAFT)
  const draft = pendingDraft ?? ownDraft
  const [confirmSignature, setConfirmSignature] = useState<string | null>(null)
  const [openFeedback, setOpenFeedback] = useState<{
    readonly tone: 'status' | 'alert'
    readonly text: string
  } | null>(null)

  const returnedState = stateQuery.data
  const returnedBinding = returnedState?.binding ?? null
  const state =
    walletPublicId !== null &&
    returnedBinding !== null &&
    returnedBinding.wallet_public_id !== walletPublicId
      ? undefined
      : returnedState
  const obstacle = state === undefined ? null : classifyFuturesKeeperObstacle(state)
  const contracts = state?.contracts ?? []
  const selectedContract =
    contracts.find(item => item.instrument === draft.instrument) ?? contracts[0] ?? null
  const directions =
    pendingDraft === null ? (selectedContract?.allowable_directions ?? []) : [pendingDraft.side]
  const sideOffered = directions.includes(draft.side)
  const binding = state?.binding ?? null
  const effectiveSize = draft.size ?? selectedContract?.step_size ?? ''
  const parsedSize = parsePositiveDecimal(effectiveSize)
  const parsedPrice = parsePositiveDecimal(draft.price)
  const parsedValidFor = Number(draft.validForSeconds)
  const validForOk =
    Number.isInteger(parsedValidFor) &&
    parsedValidFor >= 15 &&
    parsedValidFor <= (selectedContract?.max_valid_seconds ?? 300)
  const estimatedNotional =
    parsedSize !== null && parsedPrice !== null ? parsedSize * parsedPrice : null
  const contractMaxSize =
    selectedContract !== null ? Number(selectedContract.max_size) : Number.POSITIVE_INFINITY
  const planMaxSizeValue = selectedContract?.plan_max_size ?? null
  const planMaxSize =
    planMaxSizeValue !== null ? Number(planMaxSizeValue) : Number.POSITIVE_INFINITY
  const usesPlanMaxSize = planMaxSizeValue !== null && planMaxSize < contractMaxSize
  const effectiveMaxSize = Math.min(contractMaxSize, planMaxSize)
  const effectiveMaxSizeText = usesPlanMaxSize
    ? planMaxSizeValue
    : (selectedContract?.max_size ?? '')
  const sizeExceedsMax = parsedSize !== null && parsedSize > effectiveMaxSize
  const hardNotionalCap =
    selectedContract !== null ? Number(selectedContract.max_notional_usd) : Number.POSITIVE_INFINITY
  const planValueText = selectedContract?.plan_value_usd ?? null
  const planNotionalCap = planValueText !== null ? Number(planValueText) : Number.POSITIVE_INFINITY
  const usesPlanNotionalCap = planValueText !== null && planNotionalCap < hardNotionalCap
  const effectiveNotionalCap = Math.min(hardNotionalCap, planNotionalCap)
  const effectiveNotionalCapText = usesPlanNotionalCap
    ? planValueText
    : (selectedContract?.max_notional_usd ?? '')
  const notionalExceedsCap = estimatedNotional !== null && estimatedNotional > effectiveNotionalCap
  const stepSize = selectedContract !== null ? Number(selectedContract.step_size) : 0
  const planBelowOneStep =
    selectedContract !== null &&
    parsedPrice !== null &&
    stepSize * parsedPrice > effectiveNotionalCap
  const storedMarketPriceText = selectedContract?.stored_reference_price ?? null
  const storedMarketPrice =
    storedMarketPriceText !== null ? parsePositiveDecimal(storedMarketPriceText) : null
  const maxDeviationPct =
    selectedContract !== null ? Number(selectedContract.reference_price_max_deviation_pct) : 5
  const priceDeviatesFromMarket =
    parsedPrice !== null &&
    storedMarketPrice !== null &&
    Math.abs(parsedPrice - storedMarketPrice) > storedMarketPrice * (maxDeviationPct / 100)

  const openSignature = `${bindingKey(binding)}:${selectedContract?.instrument ?? draft.instrument}:${draft.side}:${effectiveSize.trim()}:${draft.price.trim()}:${draft.priceEnteredAt}:${draft.validForSeconds.trim()}`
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

  const { activeCloseParents, activeCloseBlockedParents } = useMemo(() => {
    const active = new Set<string>()
    const blocked = new Set<string>()

    for (const item of state?.active_requests ?? []) {
      if (
        item.action === 'close' &&
        item.parent_open_public_id !== null &&
        item.parent_open_public_id !== undefined
      ) {
        active.add(item.parent_open_public_id)

        if (item.close_blocked === true) {
          blocked.add(item.parent_open_public_id)
        }
      }
    }

    return { activeCloseParents: active, activeCloseBlockedParents: blocked }
  }, [state])

  const openStateReady = stateQuery.isSuccess && stateQuery.fetchStatus === 'idle'
  const doingOpen = useRef(false)
  const [openBusy, setOpenBusy] = useState(false)
  const openEditable = openJournal.available && pendingOpen === null && !openBusy
  const recoverableOpen = openBusy ? null : scopedPendingOpen
  const openBlockedByContract =
    selectedContract === null ||
    !selectedContract.configured ||
    selectedContract.strategy_window_active ||
    selectedContract.has_open_round ||
    selectedContract.loss_limit_reached
  const activeOpenBinding =
    openEditable &&
    openStateReady &&
    state !== undefined &&
    state.web_enabled &&
    state.switch === 'on' &&
    obstacle === null &&
    binding !== null &&
    !openBlockedByContract &&
    sideOffered &&
    parsedSize !== null &&
    !sizeExceedsMax &&
    parsedPrice !== null &&
    draft.priceEnteredAt !== null &&
    !notionalExceedsCap &&
    !planBelowOneStep &&
    !priceDeviatesFromMarket &&
    validForOk &&
    confirmedRealMoney
      ? { binding, contract: selectedContract, priceEnteredAt: draft.priceEnteredAt }
      : null

  const editDraft = (changes: Partial<OpenDraft>) => {
    if (!openEditable) return

    setOwnDraft(current => ({ ...current, ...changes }))
    setConfirmSignature(null)
    setOpenFeedback(null)
  }

  const handleOpenSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()

    const command = recoverableOpen ?? activeOpenBinding

    if (doingOpen.current || command === null) return

    doingOpen.current = true
    setOpenBusy(true)
    setOpenFeedback(null)
    let started: typeof pendingOpen = null
    let dispatched = false
    let resolved = false

    try {
      let receipt

      if ('body' in command) {
        if (!openJournal.begin(command)) return
        started = command
        dispatched = true
        receipt = await recoverFuturesKeeperReceipt(
          command.body.wallet_public_id,
          command.body.idempotency_key
        )
      } else {
        const pin = command.binding
        const terms = {
          wallet_public_id: pin.wallet_public_id,
          credential_public_id: pin.credential_public_id,
          credential_timestamp: pin.credential_timestamp,
          identity_proof_public_id: pin.identity_proof_public_id,
          instrument: command.contract.instrument,
          side: draft.side,
          size: effectiveSize.trim(),
          reference_price: draft.price.trim(),
          reference_price_at: command.priceEnteredAt,
          valid_for_seconds: parsedValidFor,
        }

        if (Date.now() - Date.parse(terms.reference_price_at) > MAX_REFERENCE_AGE_MS) {
          setOpenFeedback({ tone: 'alert', text: t('futuresKeeper.errors.stale_reference_price') })

          return
        }

        const { idempotency_key, confirmation_proof, expires_at } =
          await prepareFuturesKeeperLiveOpen(terms)

        if (
          !ownerStillCurrent(ownerId) ||
          useAppStore.getState().currentWalletPublicId !== walletPublicId
        )
          return

        const attempt = {
          binding: pin,
          body: { ...terms, idempotency_key, confirmed_real_money: true as const },
          expires_at,
        }

        if (!openJournal.begin(attempt)) return
        started = attempt
        dispatched = true
        receipt = await openMutation.mutateAsync({ ...attempt.body, confirmation_proof })
      }

      resolved = true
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

      resolved = endsFuturesKeeperAttempt(classified, recoverableOpen !== null)
      setOpenFeedback({
        tone: 'alert',
        text: formatFailedSubmitError(
          classified,
          dispatched,
          t,
          readFuturesKeeperErrorMessage(error)
        ),
      })
    } finally {
      if (started !== null) openJournal.end(started, resolved)
      setConfirmSignature(null)
      setOpenBusy(false)
      doingOpen.current = false
    }
  }

  const visibleOpenFeedback =
    openFeedback ??
    ((!openJournal.available || pendingOpen !== null) && !openBusy
      ? { tone: 'alert' as const, text: t('futuresKeeper.errors.unknown_outcome') }
      : null)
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
          {formatActionError(
            classifyFuturesKeeperError(stateQuery.error),
            t,
            readFuturesKeeperErrorMessage(stateQuery.error)
          )}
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

          {obstacle !== null && (
            <div
              role='alert'
              data-testid='futures-keeper-obstacle'
              className='rounded-xl border border-loss-500/40 bg-loss-900/10 p-3 text-xs text-loss-700'
            >
              {formatActionError(obstacle, t, state.live_obstacle?.trim() || null)}
            </div>
          )}

          <BindingSummary binding={binding} walletResultUsd={state.wallet_result_usd} />

          {selectedContract !== null && (
            <div className='space-y-3 rounded-xl border border-dark-600 p-4'>
              <div className='grid grid-cols-2 gap-3 text-xs sm:grid-cols-4'>
                <div>
                  <div className='text-muted-500'>{t('futuresKeeper.preview.stepSize')}</div>
                  <div className='font-mono text-alpine-900'>{selectedContract.step_size}</div>
                </div>
                <div>
                  <div className='text-muted-500'>
                    {usesPlanMaxSize
                      ? t('futuresKeeper.preview.planMaxSize')
                      : t('futuresKeeper.preview.maxSize')}
                  </div>
                  <div className='font-mono text-alpine-900'>{effectiveMaxSizeText}</div>
                </div>
                <div>
                  <div className='text-muted-500'>
                    {usesPlanNotionalCap
                      ? t('futuresKeeper.preview.planLimit')
                      : t('futuresKeeper.preview.maxNotional')}
                  </div>
                  <div className='font-mono text-alpine-900'>${effectiveNotionalCapText}</div>
                </div>
                <div>
                  <div className='text-muted-500'>{t('futuresKeeper.preview.maxHold')}</div>
                  <div className='font-mono text-alpine-900'>
                    {t('futuresKeeper.preview.minutesValue', {
                      minutes: selectedContract.max_hold_minutes,
                    })}
                  </div>
                </div>
                <div>
                  <div className='text-muted-500'>
                    {t('futuresKeeper.preview.storedMarketPrice')}
                  </div>
                  <div className='font-mono text-alpine-900'>
                    {formatUsdLimit(
                      selectedContract.stored_reference_price,
                      t('futuresKeeper.common.none')
                    )}
                  </div>
                </div>
                <div>
                  <div className='text-muted-500'>{t('futuresKeeper.preview.lossLimit')}</div>
                  <div className='font-mono text-alpine-900'>
                    {formatUsdLimit(
                      selectedContract.loss_limit_usd,
                      t('futuresKeeper.common.none')
                    )}
                  </div>
                </div>
                <div>
                  <div className='text-muted-500'>{t('futuresKeeper.preview.equityFloor')}</div>
                  <div className='font-mono text-alpine-900'>
                    {formatUsdLimit(
                      selectedContract.equity_floor_usd,
                      t('futuresKeeper.common.none')
                    )}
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
                    {t('futuresKeeper.errors.bad_settings')}
                  </p>
                )}

              <form onSubmit={event => void handleOpenSubmit(event)} className='space-y-3 pt-1'>
                <fieldset
                  disabled={!openEditable}
                  className='grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5'
                >
                  <label className='space-y-1 text-xs'>
                    <span className='block text-muted-500'>{t('futuresKeeper.open.contract')}</span>
                    <select
                      value={selectedContract.instrument}
                      onChange={event =>
                        editDraft({
                          instrument: event.target.value as KeeperInstrument,
                          size: null,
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
                      value={sideOffered ? draft.side : ''}
                      onChange={event => editDraft({ side: event.target.value as KeeperSide })}
                      className='w-full rounded-lg border border-dark-600 bg-alpine-50 px-2.5 py-1.5 text-xs text-alpine-900'
                    >
                      {!sideOffered && (
                        <option value='' disabled>
                          {t('futuresKeeper.common.none')}
                        </option>
                      )}
                      {directions.map(direction => (
                        <option key={direction} value={direction}>
                          {t(`newOrderModal.sideOptions.${direction}`)}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className='space-y-1 text-xs'>
                    <span className='block text-muted-500'>{t('futuresKeeper.open.size')}</span>
                    <input
                      type='text'
                      inputMode='decimal'
                      value={effectiveSize}
                      onChange={event => editDraft({ size: event.target.value })}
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
                      value={draft.price}
                      onChange={event =>
                        editDraft({
                          price: event.target.value,
                          priceEnteredAt: new Date(Date.now()).toISOString(),
                        })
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
                      value={draft.validForSeconds}
                      onChange={event => editDraft({ validForSeconds: event.target.value })}
                      className='w-full rounded-lg border border-dark-600 bg-alpine-50 px-2.5 py-1.5 font-mono text-xs text-alpine-900'
                    />
                  </label>
                </fieldset>

                {sizeExceedsMax && (
                  <p role='alert' className='text-xs font-medium text-loss-700'>
                    {t('futuresKeeper.open.sizeExceedsMax', {
                      size: effectiveSize.trim(),
                      max: effectiveMaxSizeText,
                    })}
                  </p>
                )}

                {planBelowOneStep && (
                  <p role='alert' className='text-xs font-medium text-loss-700'>
                    {t('futuresKeeper.open.planBelowOneStep', {
                      cap: effectiveNotionalCapText,
                      step: selectedContract.step_size,
                      price: draft.price.trim(),
                    })}
                  </p>
                )}

                {priceDeviatesFromMarket && (
                  <p role='alert' className='text-xs font-medium text-loss-700'>
                    {t('futuresKeeper.open.priceDeviatesFromMarket', {
                      price: draft.price.trim(),
                      pct: selectedContract.reference_price_max_deviation_pct,
                      market: storedMarketPriceText,
                    })}
                  </p>
                )}

                {selectedContract.stored_reference_price === null && (
                  <p
                    data-testid='futures-keeper-stored-price-unavailable'
                    className='text-xs font-medium text-warning-700'
                  >
                    {t('futuresKeeper.open.storedPriceUnavailable')}
                  </p>
                )}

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
                          cap: effectiveNotionalCapText,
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
                      !openEditable || !openStateReady || !state.web_enabled || binding === null
                    }
                    onChange={event =>
                      setConfirmSignature(event.target.checked ? openSignature : null)
                    }
                    className='mt-0.5'
                  />
                  <span>
                    {t('futuresKeeper.open.confirmRealMoney', {
                      lossLimit: formatUsdLimit(
                        selectedContract.loss_limit_usd,
                        t('futuresKeeper.common.none'),
                        ' USD'
                      ),
                      equityFloor: formatUsdLimit(
                        selectedContract.equity_floor_usd,
                        t('futuresKeeper.common.none'),
                        ' USD'
                      ),
                    })}
                  </span>
                </label>

                <button
                  type='submit'
                  disabled={activeOpenBinding === null && recoverableOpen === null}
                  data-testid='futures-keeper-open-submit'
                  className='rounded-lg bg-primary-600 px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-primary-700 disabled:cursor-not-allowed disabled:opacity-50'
                >
                  {openBusy
                    ? t('futuresKeeper.open.submitting')
                    : pendingOpen === null
                      ? t('futuresKeeper.open.submit')
                      : t('futuresKeeper.requests.checkStatus')}
                </button>

                {visibleOpenFeedback !== null && (
                  <p
                    role={visibleOpenFeedback.tone}
                    className={clsx(
                      'text-xs font-medium',
                      visibleOpenFeedback.tone === 'alert' ? 'text-loss-700' : 'text-alpine-900'
                    )}
                  >
                    {visibleOpenFeedback.text}
                  </p>
                )}
                {recoverableOpen !== null && (
                  <FinalAnswerTime expiresAt={recoverableOpen.expires_at} />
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
                    ownerId={ownerId}
                    walletPublicId={walletPublicId}
                    request={item}
                    binding={binding}
                    activeCloseParents={activeCloseParents}
                    activeCloseBlockedParents={activeCloseBlockedParents}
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
