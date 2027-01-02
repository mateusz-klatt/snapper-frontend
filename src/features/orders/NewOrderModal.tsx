import React, { useCallback, useState, useEffect, useMemo, useRef } from 'react'
import { v7 as uuid7 } from 'uuid'
import { useTranslation } from 'react-i18next'
import { Modal } from '../../components/ui/Modal'
import { NativeSelect } from '../../components/NativeSelect'
import { MarketDataOnlyBadge } from '../../components/MarketDataOnlyBadge'
import { parseInstrument } from '../../components/InstrumentIcon/parseInstrument'
import { useExchanges, useExchangeInstrumentsDetail } from '../../hooks/queries/market'
import { useCreateOrder } from '../../hooks/queries/orders'
import { useWallets } from '../../hooks/queries/wallets'
import { APIError } from '../../lib/apiClient'
import { formatNumber } from '../../lib/utils'
import { lookupOrderErrorMessageKey } from './errorMessages'
import { LiveHaltNotice } from './LiveHaltNotice'
import { OrderValueRow } from './OrderValueRow'
import { useAppStore } from '../../stores/app'
import { useAuth } from '../../stores/auth'
import { useIsReadOnly } from '../../hooks/useIsReadOnly'
import type { InstrumentDetailData, WalletInfo } from '../../types/api'
import { Permission } from '../../types/permissions.generated'
import { formatQuoted } from '../positions/instrumentQuote'

export interface NewOrderPrefill {
  readonly exchange: string
  readonly instrumentSymbol: string
  readonly instrumentPublicId?: string | undefined
  readonly walletPublicId?: string | undefined
  readonly side: 'buy' | 'sell'
  readonly orderType: 'market' | 'limit' | 'stop' | 'stop_limit'
  readonly quantity: string
  readonly maxQuantity?: number | undefined
  readonly positionIdentity?: string | undefined
  readonly leverage?: 2 | null | undefined
  readonly reduceOnly?: boolean | undefined
  readonly closingPosition?: boolean | undefined
  readonly positionUnavailable?: boolean | undefined
}

interface NewOrderModalProps {
  open: boolean
  onClose: () => void
  initialValues?: NewOrderPrefill | null
}

function resolveCloseWalletId(
  wallets: readonly WalletInfo[],
  preferredWalletPublicId: string | undefined
): string {
  if (!preferredWalletPublicId) {
    return ''
  }

  const preferred = wallets.find(w => w.public_id === preferredWalletPublicId && !w.is_paper)

  return preferred?.public_id ?? ''
}

function resolveDefaultWalletId(
  wallets: readonly WalletInfo[],
  currentWalletPublicId: string | null,
  preferredWalletPublicId: string | undefined,
  preferLive: boolean
): string {
  if (preferredWalletPublicId) {
    const preferred = wallets.find(w => w.public_id === preferredWalletPublicId)

    if (preferred !== undefined) {
      return preferred.public_id
    }
  }

  const activeWallet =
    currentWalletPublicId === null
      ? undefined
      : wallets.find(w => w.public_id === currentWalletPublicId)

  if (activeWallet !== undefined && (!preferLive || !activeWallet.is_paper)) {
    return activeWallet.public_id
  }

  if (preferLive) {
    const liveWallet = wallets.find(w => !w.is_paper)

    if (liveWallet !== undefined) {
      return liveWallet.public_id
    }
  }

  const paperWallet = wallets.find(w => w.is_paper)

  return paperWallet?.public_id ?? ''
}

export const NewOrderModal: React.FC<NewOrderModalProps> = ({ open, onClose, initialValues }) => {
  const { t } = useTranslation(['orders', 'admin'])
  const { hasPermission } = useAuth()
  const readOnly = useIsReadOnly()
  const canCreateOrders = hasPermission(Permission.CREATE_ORDERS) && !readOnly
  const currentWalletPublicId = useAppStore(s => s.currentWalletPublicId)
  const exchangeSelectId = 'new-order-exchange'
  const instrumentSelectId = 'new-order-instrument'
  const sideSelectId = 'new-order-side'
  const orderTypeSelectId = 'new-order-type'
  const quantityInputId = 'new-order-quantity'
  const priceInputId = 'new-order-price'
  const stopPriceInputId = 'new-order-stop-price'
  const leverageSelectId = 'new-order-leverage'
  const walletSelectId = 'new-order-wallet'
  const { data: exchanges } = useExchanges()
  const { data: walletsResponse } = useWallets()
  const createOrder = useCreateOrder()

  const SIDE_OPTIONS = useMemo(
    () => [
      { value: 'buy', label: t('newOrderModal.sideOptions.buy') },
      { value: 'sell', label: t('newOrderModal.sideOptions.sell') },
    ],
    [t]
  )

  const ORDER_TYPE_OPTIONS = useMemo(
    () => [
      { value: 'market', label: t('newOrderModal.orderTypeOptions.market') },
      { value: 'limit', label: t('newOrderModal.orderTypeOptions.limit') },
      { value: 'stop', label: t('newOrderModal.orderTypeOptions.stop') },
      { value: 'stop_limit', label: t('newOrderModal.orderTypeOptions.stopLimit') },
    ],
    [t]
  )

  const LEVERAGE_OPTIONS = useMemo(
    () => [
      { value: '', label: t('newOrderModal.leverageOptions.none') },
      { value: '2', label: t('orderCard.leverageValue', { leverage: 2 }) },
    ],
    [t]
  )

  const [exchange, setExchange] = useState('')
  const [instrument, setInstrument] = useState<InstrumentDetailData | null>()
  const [side, setSide] = useState('buy')
  const [orderType, setOrderType] = useState('limit')
  const [quantity, setQuantity] = useState('')
  const [price, setPrice] = useState('')
  const [stopPrice, setStopPrice] = useState('')
  const [leverage, setLeverage] = useState<2 | null>(null)
  const [postOnly, setPostOnly] = useState(false)
  const [reduceOnly, setReduceOnly] = useState(false)
  const [walletPublicId, setWalletPublicId] = useState('')
  const [lastResolvedWallet, setLastResolvedWallet] = useState<{
    publicId: string
    isPaper: boolean
  } | null>(null)
  const [error, setError] = useState('')
  const [closeSizeChanged, setCloseSizeChanged] = useState(false)
  const [review, setReview] = useState<{ fingerprint: string; instrumentValid: boolean } | null>(
    null
  )
  const confirming = review !== null
  const [isSubmitting, setIsSubmitting] = useState(false)
  const submissionAttempt = useRef<{ fingerprint: string; key: string } | null>(null)
  const catalogResetFingerprint = useRef<string | null>(null)
  const submissionInFlight = useRef(false)
  const ticketGeneration = useRef(0)
  const defaultsApplied = useRef(false)
  const prefillApplied = useRef(false)
  const lastCloseQuantity = useRef<string | null>(null)
  const lastClosePositionIdentity = useRef<string | undefined>(undefined)
  const pendingPrefillInstrument = useRef<{
    symbol: string
    publicId?: string | undefined
  } | null>(null)
  const isClosingPosition = initialValues?.closingPosition === true
  const closePositionUnavailable = isClosingPosition && initialValues.positionUnavailable === true
  const closeMaxQuantity = isClosingPosition ? initialValues.maxQuantity : undefined
  const closePositionIdentity = isClosingPosition ? initialValues.positionIdentity : undefined

  const { data: instruments, isError: catalogFailed } = useExchangeInstrumentsDetail(
    exchange || null
  )
  const catalog = useMemo(
    () => (instruments?.payload ?? []).filter(row => row.exchange === exchange),
    [instruments, exchange]
  )
  const selectedInstrument = catalog.find(
    row =>
      row.symbol === instrument?.symbol &&
      row.instrument_public_id === instrument.instrument_public_id &&
      row.instrument_kind === instrument.instrument_kind
  )
  const selectedIsMarketDataOnly = selectedInstrument?.can_trade === false
  const canUseInstrument =
    !catalogFailed &&
    selectedInstrument?.can_trade === true &&
    selectedInstrument.instrument_resolved &&
    selectedInstrument.instrument_public_id.length > 0

  const clearInstrumentTerms = useCallback(() => {
    setQuantity('')
    setPrice('')
    setStopPrice('')
    setLeverage(null)
    setPostOnly(false)
    setReduceOnly(false)
  }, [])

  const clearInvalidInstrument = useCallback(() => {
    catalogResetFingerprint.current = submissionAttempt.current?.fingerprint ?? null
    setInstrument(null)
    clearInstrumentTerms()
  }, [clearInstrumentTerms])

  useEffect(() => {
    if (!open) {
      prefillApplied.current = false
      pendingPrefillInstrument.current = null
      lastCloseQuantity.current = null
      lastClosePositionIdentity.current = undefined
      setCloseSizeChanged(false)

      return
    }

    if (initialValues == null || prefillApplied.current) return

    prefillApplied.current = true
    lastCloseQuantity.current =
      initialValues.closingPosition === true ? initialValues.quantity : null
    lastClosePositionIdentity.current =
      initialValues.closingPosition === true ? initialValues.positionIdentity : undefined
    pendingPrefillInstrument.current = {
      symbol: initialValues.instrumentSymbol,
      publicId: initialValues.instrumentPublicId,
    }
    setExchange(initialValues.exchange)
    setInstrument(undefined)
    setSide(initialValues.side)
    setOrderType(initialValues.orderType)
    setQuantity(initialValues.quantity)
    setPrice('')
    setStopPrice('')
    setLeverage(initialValues.leverage ?? null)
    setPostOnly(false)
    setReduceOnly(initialValues.reduceOnly === true)
    setError('')
    setCloseSizeChanged(false)
    setReview(null)
  }, [open, initialValues])

  useEffect(() => {
    if (!open || !isClosingPosition || !prefillApplied.current) return

    if (closePositionUnavailable) {
      setQuantity('')
      setReview(null)
      submissionAttempt.current = null
      setCloseSizeChanged(false)
      lastCloseQuantity.current = ''

      return
    }

    const nextQuantity = initialValues.quantity
    const identityChanged = lastClosePositionIdentity.current !== closePositionIdentity

    if (identityChanged || lastCloseQuantity.current !== nextQuantity) {
      lastClosePositionIdentity.current = closePositionIdentity
      lastCloseQuantity.current = nextQuantity
      setQuantity(nextQuantity)
      setReview(null)
      submissionAttempt.current = null
      setCloseSizeChanged(true)
    }
  }, [
    open,
    isClosingPosition,
    closePositionUnavailable,
    closePositionIdentity,
    initialValues?.quantity,
  ])

  useEffect(() => {
    const head = exchanges?.payload?.[0]

    if (head !== undefined && !exchange && initialValues == null) {
      setExchange(head)
    }
  }, [exchanges, exchange, initialValues])

  const walletsPayload = walletsResponse?.payload
  const wallets = useMemo(() => walletsPayload ?? [], [walletsPayload])

  useEffect(() => {
    if (!open || defaultsApplied.current || wallets.length === 0) return

    defaultsApplied.current = true
    setWalletPublicId(
      isClosingPosition
        ? resolveCloseWalletId(wallets, initialValues.walletPublicId)
        : resolveDefaultWalletId(
            wallets,
            currentWalletPublicId,
            initialValues?.walletPublicId,
            initialValues?.leverage === 2
          )
    )
  }, [open, wallets, currentWalletPublicId, initialValues, isClosingPosition])

  useEffect(() => {
    if (catalogFailed || instruments === undefined || confirming || isSubmitting) return

    if (instrument === undefined) {
      const pending = pendingPrefillInstrument.current

      if (pending !== null) {
        const matched = isClosingPosition
          ? pending.publicId
            ? catalog.find(
                row =>
                  row.symbol === pending.symbol && row.instrument_public_id === pending.publicId
              )
            : undefined
          : (catalog.find(
              row =>
                row.symbol === pending.symbol &&
                (pending.publicId === undefined || row.instrument_public_id === pending.publicId)
            ) ?? catalog.find(row => row.symbol === pending.symbol))

        pendingPrefillInstrument.current = null
        setInstrument(matched ?? null)
      } else {
        const first = catalog[0]

        if (first !== undefined) setInstrument(first)
      }
    } else if (!isClosingPosition && instrument !== null && selectedInstrument === undefined) {
      clearInvalidInstrument()
    }
  }, [
    catalog,
    catalogFailed,
    clearInvalidInstrument,
    confirming,
    instrument,
    instruments,
    isClosingPosition,
    isSubmitting,
    selectedInstrument,
  ])

  const exchangeOptions = (exchanges?.payload ?? []).map(e => ({ value: e, label: e }))
  const instrumentOptions = [
    { value: '', label: t('admin:scopeGrants.form.fields.instrumentSelectPlaceholder') },
    ...catalog.map(row => ({
      value: row.symbol,
      label: row.can_trade
        ? row.symbol
        : t('newOrderModal.instrumentMarketDataOnlySuffix', { symbol: row.symbol }),
    })),
  ]
  const instrumentNotice = selectedIsMarketDataOnly
    ? t('newOrderModal.errorCodes.instrumentMarketDataOnly')
    : catalogFailed ||
        instrument === null ||
        (instrument !== undefined && !canUseInstrument) ||
        review?.instrumentValid === false
      ? t('newOrderModal.errorCodes.unknownInstrument')
      : null
  const walletOptions = [
    { value: '', label: t('newOrderModal.placeholders.wallet') },
    ...wallets.map(w => ({
      value: w.public_id,
      label: w.is_paper ? t('newOrderModal.walletPaperSuffix', { label: w.label }) : w.label,
    })),
  ]
  const selectedWallet = wallets.find(w => w.public_id === walletPublicId)
  const selectedWalletIsPaper = selectedWallet?.is_paper
  const isPaper =
    selectedWalletIsPaper ??
    (lastResolvedWallet?.publicId === walletPublicId ? lastResolvedWallet.isPaper : true)
  const mode = isPaper ? 'paper' : 'live'
  const confirmedWalletLabel =
    selectedWallet === undefined
      ? walletPublicId
      : t('newOrderModal.walletWithMode', {
          label: selectedWallet.label,
          mode: t(`newOrderModal.modeOptions.${mode}`),
        })

  const needsPrice = orderType === 'limit' || orderType === 'stop_limit'
  const needsStopPrice = orderType === 'stop' || orderType === 'stop_limit'
  const pricedBy = needsPrice ? price : stopPrice
  const orderPrice = orderType === 'market' ? null : Number.parseFloat(pricedBy)
  const parsedQuantity = Number.parseFloat(quantity)
  const closeExceedsPosition =
    isClosingPosition &&
    closeMaxQuantity !== undefined &&
    Number.isFinite(parsedQuantity) &&
    parsedQuantity > closeMaxQuantity
  const closeWalletMissing =
    isClosingPosition &&
    walletsResponse !== undefined &&
    (selectedWallet === undefined || selectedWallet.is_paper)
  const canCloseSafely = !closeWalletMissing && !closePositionUnavailable
  const modeExchangeSupportsLeverage = mode === 'live' && exchange === 'kraken'
  const instrumentSupportsMargin = selectedInstrument?.supports_margin === true
  const modeExchangeSupportsPostOnly =
    mode === 'live' &&
    ((exchange === 'kraken' && needsPrice) ||
      (exchange === 'kraken_futures' && orderType === 'limit'))
  const modeExchangeSupportsReduceOnly =
    mode === 'live' &&
    (exchange === 'kraken_futures' || (modeExchangeSupportsLeverage && leverage === 2))
  const supportsLeverage =
    modeExchangeSupportsLeverage && canUseInstrument && instrumentSupportsMargin
  const effectiveLeverage = supportsLeverage && leverage === 2 ? 2 : null
  const supportsPostOnly = modeExchangeSupportsPostOnly && canUseInstrument
  const supportsReduceOnly =
    mode === 'live' &&
    canUseInstrument &&
    (exchange === 'kraken_futures' || (supportsLeverage && effectiveLeverage === 2))
  const effectivePostOnly = supportsPostOnly && postOnly
  const effectiveReduceOnly = supportsReduceOnly && reduceOnly
  const quote = parseInstrument(instrument?.symbol ?? '', exchange).quote ?? ''
  const orderBody = {
    instrument: instrument?.symbol ?? '',
    instrument_public_id: instrument?.instrument_public_id ?? '',
    exchange,
    mode,
    side,
    order_type: orderType,
    quantity: parsedQuantity,
    price: needsPrice ? Number.parseFloat(price) : null,
    stop_price: needsStopPrice ? Number.parseFloat(stopPrice) : null,
    wallet_public_id: walletPublicId,
    ...(effectiveLeverage !== null ? { leverage: effectiveLeverage } : {}),
    ...(effectivePostOnly ? { post_only: true } : {}),
    ...(effectiveReduceOnly ? { reduce_only: true } : {}),
  }
  const submissionFingerprint = JSON.stringify(
    isClosingPosition ? { ...orderBody, position_identity: closePositionIdentity ?? '' } : orderBody
  )
  const reviewMatchesCurrentOrder =
    canUseInstrument &&
    selectedWallet !== undefined &&
    review?.instrumentValid === true &&
    review.fingerprint === submissionFingerprint

  useEffect(() => {
    if (!canUseInstrument && review?.instrumentValid === true) {
      setReview({ ...review, instrumentValid: false })
    }
  }, [canUseInstrument, review])

  useEffect(() => {
    if (selectedWalletIsPaper !== undefined) {
      setLastResolvedWallet({ publicId: walletPublicId, isPaper: selectedWalletIsPaper })
    }
  }, [selectedWalletIsPaper, walletPublicId])

  useEffect(() => {
    if (catalogResetFingerprint.current === null) {
      submissionAttempt.current = null
    } else if (catalogResetFingerprint.current === submissionFingerprint) {
      catalogResetFingerprint.current = null
    }
  }, [submissionFingerprint])

  useEffect(() => {
    ticketGeneration.current += 1
    catalogResetFingerprint.current = null
    submissionAttempt.current = null
    submissionInFlight.current = false
    setIsSubmitting(false)

    return () => {
      ticketGeneration.current += 1
    }
  }, [open])

  useEffect(() => {
    if (pendingPrefillInstrument.current !== null) return
    if (initialValues != null && !defaultsApplied.current) return
    if (catalogFailed || instruments === undefined) return

    if (postOnly && !modeExchangeSupportsPostOnly) {
      setPostOnly(false)
    }

    if (
      !isClosingPosition &&
      leverage !== null &&
      (!modeExchangeSupportsLeverage || (canUseInstrument && !instrumentSupportsMargin))
    ) {
      setLeverage(null)
    }

    if (
      !isClosingPosition &&
      reduceOnly &&
      (!modeExchangeSupportsReduceOnly ||
        (modeExchangeSupportsLeverage && canUseInstrument && !instrumentSupportsMargin))
    ) {
      setReduceOnly(false)
    }
  }, [
    canUseInstrument,
    catalogFailed,
    initialValues,
    instrumentSupportsMargin,
    instruments,
    isClosingPosition,
    leverage,
    modeExchangeSupportsLeverage,
    modeExchangeSupportsPostOnly,
    modeExchangeSupportsReduceOnly,
    postOnly,
    reduceOnly,
  ])

  const handleExchangeChange = (value: string) => {
    if (isClosingPosition) return
    pendingPrefillInstrument.current = null
    setExchange(value)
    setInstrument(undefined)
    clearInstrumentTerms()
  }

  const handleInstrumentChange = (value: string) => {
    if (isClosingPosition) return
    pendingPrefillInstrument.current = null
    setInstrument(catalog.find(row => row.symbol === value) ?? null)
    clearInstrumentTerms()
  }

  const handleSideChange = (value: string) => {
    if (isClosingPosition) return
    setSide(value)
    setReduceOnly(false)
  }

  const handleWalletChange = (value: string) => {
    if (isClosingPosition) return
    const nextWallet = wallets.find(w => w.public_id === value)
    const leavesLiveWithModifiers =
      !isPaper && (nextWallet?.is_paper ?? true) && (reduceOnly || leverage !== null)

    setWalletPublicId(value)

    if (leavesLiveWithModifiers) {
      clearInstrumentTerms()

      return
    }

    setLeverage(null)
    setReduceOnly(false)
  }

  const handleLeverageChange = (value: string) => {
    if (isClosingPosition) return
    const nextLeverage = value === '2' ? 2 : null

    setLeverage(nextLeverage)

    if (nextLeverage !== 2 && exchange === 'kraken') {
      setReduceOnly(false)
    }
  }

  const handleReduceOnlyChange = (checked: boolean) => {
    if (isClosingPosition) return
    setReduceOnly(checked)
  }

  const translateErrorCode = (details: unknown): string | null => {
    const key = lookupOrderErrorMessageKey(details)

    if (key === null) {
      return null
    }

    return t(`newOrderModal.errorCodes.${key}`)
  }

  const handleSubmit = () => {
    if (
      !hasPermission(Permission.CREATE_ORDERS) ||
      readOnly ||
      !canUseInstrument ||
      !canCloseSafely
    )
      return

    setError('')
    setCloseSizeChanged(false)

    if (!exchange || !quantity || selectedWallet === undefined) {
      setError(t('newOrderModal.errors.missingRequired'))

      return
    }

    const qty = Number.parseFloat(quantity)

    if (!Number.isFinite(qty) || qty <= 0) {
      setError(t('newOrderModal.errors.quantityPositive'))

      return
    }

    if (closeExceedsPosition) {
      setError(t('newOrderModal.errors.closeExceedsPosition'))

      return
    }

    if (needsPrice && !price) {
      setError(t('newOrderModal.errors.priceRequired'))

      return
    }

    if (
      needsPrice &&
      (!Number.isFinite(Number.parseFloat(price)) || Number.parseFloat(price) <= 0)
    ) {
      setError(t('newOrderModal.errors.pricePositive'))

      return
    }

    if (needsStopPrice && !stopPrice) {
      setError(t('newOrderModal.errors.stopPriceRequired'))

      return
    }

    if (
      needsStopPrice &&
      (!Number.isFinite(Number.parseFloat(stopPrice)) || Number.parseFloat(stopPrice) <= 0)
    ) {
      setError(t('newOrderModal.errors.stopPricePositive'))

      return
    }

    setReview({ fingerprint: submissionFingerprint, instrumentValid: true })
  }

  const handleConfirm = async () => {
    if (
      !hasPermission(Permission.CREATE_ORDERS) ||
      readOnly ||
      !canUseInstrument ||
      !canCloseSafely ||
      closeExceedsPosition
    )
      return
    if (!reviewMatchesCurrentOrder || submissionInFlight.current) return

    const attempt = submissionAttempt.current
    const idempotencyKey = attempt?.fingerprint === submissionFingerprint ? attempt.key : uuid7()

    submissionAttempt.current = { fingerprint: submissionFingerprint, key: idempotencyKey }
    catalogResetFingerprint.current = null
    submissionInFlight.current = true
    setIsSubmitting(true)
    const generation = ticketGeneration.current

    try {
      await createOrder.mutateAsync({ ...orderBody, idempotency_key: idempotencyKey })
      if (generation !== ticketGeneration.current) return
      handleClose()
    } catch (err) {
      if (generation !== ticketGeneration.current) return
      setReview(null)

      if (err instanceof APIError) {
        const mapped = translateErrorCode(err.details)

        setError(mapped ?? err.message)

        return
      }

      setError(err instanceof Error ? err.message : t('newOrderModal.errors.createFailed'))
    } finally {
      if (generation === ticketGeneration.current) {
        submissionInFlight.current = false
        setIsSubmitting(false)
      }
    }
  }

  const handleBack = () => {
    setReview(null)
  }

  const handleClose = () => {
    ticketGeneration.current += 1
    submissionInFlight.current = false
    defaultsApplied.current = false
    prefillApplied.current = false
    pendingPrefillInstrument.current = null
    lastCloseQuantity.current = null
    lastClosePositionIdentity.current = undefined
    setIsSubmitting(false)
    setExchange('')
    setInstrument(undefined)
    setSide('buy')
    setOrderType('limit')
    setQuantity('')
    setPrice('')
    setStopPrice('')
    setLeverage(null)
    setPostOnly(false)
    setReduceOnly(false)
    setWalletPublicId('')
    setError('')
    setCloseSizeChanged(false)
    setReview(null)
    catalogResetFingerprint.current = null
    submissionAttempt.current = null
    onClose()
  }

  return (
    <Modal open={open} onClose={handleClose}>
      <div className='p-6 max-w-lg w-full'>
        <h3 className='text-lg font-semibold text-alpine-900 mb-4'>
          {confirming ? t('newOrderModal.titleConfirm') : t('newOrderModal.titleEdit')}
        </h3>

        {error && (
          <div className='mb-4 rounded-lg bg-loss-900/20 border border-loss-600 px-4 py-2 text-sm text-loss-700'>
            {error}
          </div>
        )}

        {instrumentNotice && (confirming || !selectedIsMarketDataOnly) && (
          <p
            role='alert'
            className='mb-4 rounded-lg border border-warning-500/40 bg-warning-500/10 px-3 py-2 text-sm text-warning-700'
          >
            {instrumentNotice}
          </p>
        )}

        {closeWalletMissing && (
          <p
            role='alert'
            data-testid='close-wallet-unavailable'
            className='mb-4 rounded-lg border border-warning-500/40 bg-warning-500/10 px-3 py-2 text-sm text-warning-700'
          >
            {t('newOrderModal.errors.closeWalletUnavailable')}
          </p>
        )}

        {closePositionUnavailable && (
          <p
            role='alert'
            data-testid='close-position-unavailable'
            className='mb-4 rounded-lg border border-warning-500/40 bg-warning-500/10 px-3 py-2 text-sm text-warning-700'
          >
            {t('newOrderModal.errors.closePositionUnavailable')}
          </p>
        )}

        {closeSizeChanged && (
          <p
            role='alert'
            data-testid='close-size-changed'
            className='mb-4 rounded-lg border border-warning-500/40 bg-warning-500/10 px-3 py-2 text-sm text-warning-700'
          >
            {t('newOrderModal.errors.closeSizeChanged')}
          </p>
        )}

        {confirming ? (
          <div className='space-y-3'>
            <div className='rounded-xl border border-dark-600 bg-dark-700 p-4 space-y-2 text-sm'>
              <div className='flex justify-between'>
                <span className='text-muted-500'>{t('newOrderModal.fields.instrument')}</span>
                <span className='text-alpine-900 font-medium'>{instrument?.symbol}</span>
              </div>
              <div className='flex justify-between'>
                <span className='text-muted-500'>{t('newOrderModal.fields.exchange')}</span>
                <span className='text-alpine-900'>{exchange}</span>
              </div>
              <div className='flex justify-between'>
                <span className='text-muted-500'>{t('newOrderModal.fields.side')}</span>
                <span
                  className={
                    side === 'buy' ? 'text-rising-700 font-medium' : 'text-falling-700 font-medium'
                  }
                >
                  {t(`newOrderModal.sideOptions.${side}`, { defaultValue: side.toUpperCase() })}
                </span>
              </div>
              <div className='flex justify-between'>
                <span className='text-muted-500'>{t('newOrderModal.fields.type')}</span>
                <span className='text-alpine-900'>
                  {t(`newOrderModal.orderTypeOptions.${orderType}`, {
                    defaultValue: orderType,
                  })}
                </span>
              </div>
              <div className='flex justify-between'>
                <span className='text-muted-500'>{t('newOrderModal.fields.quantity')}</span>
                <span className='text-alpine-900 font-medium'>
                  {formatNumber(Number.parseFloat(quantity), {
                    maximumFractionDigits: 20,
                    useGrouping: false,
                  })}
                </span>
              </div>
              {needsPrice && (
                <div className='flex justify-between'>
                  <span className='text-muted-500'>{t('newOrderModal.fields.price')}</span>
                  <span className='text-alpine-900'>
                    {formatQuoted(Number.parseFloat(price), quote)}
                  </span>
                </div>
              )}
              {needsStopPrice && (
                <div className='flex justify-between'>
                  <span className='text-muted-500'>{t('newOrderModal.fields.stopPrice')}</span>
                  <span className='text-alpine-900'>
                    {formatQuoted(Number.parseFloat(stopPrice), quote)}
                  </span>
                </div>
              )}
              <OrderValueRow
                quantity={Number.parseFloat(quantity)}
                price={orderPrice}
                quote={quote}
                instrumentKind={instrument?.instrument_kind}
              />
              {effectiveLeverage !== null && (
                <>
                  <div className='flex justify-between'>
                    <span className='text-muted-500'>{t('orderCard.leverage')}</span>
                    <span
                      className='text-alpine-900 font-medium'
                      data-testid='review-order-leverage'
                    >
                      {t('orderCard.leverageValue', { leverage: effectiveLeverage })}
                    </span>
                  </div>
                  <p className='text-xs text-muted-500' data-testid='review-order-full-value-note'>
                    {t('newOrderModal.fullValueLimitNote')}
                  </p>
                </>
              )}
              {effectivePostOnly && (
                <div className='text-alpine-900'>{t('newOrderModal.fields.postOnly')}</div>
              )}
              {effectiveReduceOnly && (
                <div className='text-alpine-900'>{t('csv.orders.reduceOnly')}</div>
              )}
              <div className='flex justify-between'>
                <span className='text-muted-500'>{t('newOrderModal.fields.wallet')}</span>
                <span className='text-alpine-900 font-medium'>{confirmedWalletLabel}</span>
              </div>
              <div className='flex justify-between'>
                <span className='text-muted-500'>{t('newOrderModal.fields.mode')}</span>
                <span
                  className={mode === 'live' ? 'font-medium text-warning-700' : 'text-alpine-900'}
                >
                  {t(`newOrderModal.modeOptions.${mode}`)}
                </span>
              </div>
            </div>
            {mode === 'live' && <LiveHaltNotice />}
            <div className='flex justify-end gap-3 pt-2'>
              <button
                type='button'
                onClick={handleBack}
                disabled={isSubmitting}
                className='px-4 py-2 text-sm text-muted-600 hover:text-alpine-900 disabled:opacity-50 disabled:cursor-not-allowed transition-colors'
              >
                {t('newOrderModal.buttons.back')}
              </button>
              <button
                type='button'
                onClick={handleConfirm}
                disabled={
                  !canCreateOrders ||
                  isSubmitting ||
                  !reviewMatchesCurrentOrder ||
                  !canCloseSafely ||
                  closeExceedsPosition
                }
                className='px-4 py-2 text-sm font-medium rounded-lg bg-primary-600 text-white hover:bg-primary-700 disabled:opacity-50 transition-colors'
              >
                {isSubmitting
                  ? t('newOrderModal.buttons.submitting')
                  : t('newOrderModal.buttons.confirmOrder')}
              </button>
            </div>
          </div>
        ) : (
          <div className='space-y-4'>
            <div className='grid grid-cols-2 gap-4'>
              <div>
                <label htmlFor={exchangeSelectId} className='block text-xs text-muted-500 mb-1'>
                  {t('newOrderModal.fields.exchange')}
                </label>
                <NativeSelect
                  id={exchangeSelectId}
                  value={exchange}
                  onChange={handleExchangeChange}
                  options={exchangeOptions}
                  disabled={isClosingPosition}
                />
              </div>
              <div>
                <label
                  htmlFor={instrumentSelectId}
                  className='flex items-center gap-2 text-xs text-muted-500 mb-1'
                >
                  <span>{t('newOrderModal.fields.instrument')}</span>
                  {selectedIsMarketDataOnly && <MarketDataOnlyBadge size='sm' />}
                </label>
                <NativeSelect
                  id={instrumentSelectId}
                  value={selectedInstrument?.symbol ?? ''}
                  onChange={handleInstrumentChange}
                  options={instrumentOptions}
                  disabled={isClosingPosition}
                />
              </div>
            </div>
            {selectedIsMarketDataOnly && (
              <p
                role='alert'
                className='rounded-lg border border-warning-500/40 bg-warning-500/10 px-3 py-2 text-xs text-warning-700'
              >
                {instrumentNotice}
              </p>
            )}
            <div className='grid grid-cols-2 gap-4'>
              <div>
                <label htmlFor={sideSelectId} className='block text-xs text-muted-500 mb-1'>
                  {t('newOrderModal.fields.side')}
                </label>
                <NativeSelect
                  id={sideSelectId}
                  value={side}
                  onChange={handleSideChange}
                  options={SIDE_OPTIONS}
                  disabled={isClosingPosition}
                />
              </div>
              <div>
                <label htmlFor={orderTypeSelectId} className='block text-xs text-muted-500 mb-1'>
                  {t('newOrderModal.fields.orderType')}
                </label>
                <NativeSelect
                  id={orderTypeSelectId}
                  value={orderType}
                  onChange={setOrderType}
                  options={ORDER_TYPE_OPTIONS}
                />
              </div>
            </div>
            <div>
              <label htmlFor={quantityInputId} className='block text-xs text-muted-500 mb-1'>
                {t('newOrderModal.fields.quantity')}
              </label>
              <input
                id={quantityInputId}
                type='number'
                step='any'
                min='0'
                value={quantity}
                onChange={e => setQuantity(e.target.value)}
                className='w-full rounded-lg border border-dark-600 bg-dark-700 px-3 py-2 text-sm text-alpine-900 focus:border-brand-500 focus:outline-none'
                placeholder={t('newOrderModal.placeholders.quantity')}
              />
            </div>
            {needsPrice && (
              <div>
                <label htmlFor={priceInputId} className='block text-xs text-muted-500 mb-1'>
                  {t('newOrderModal.fields.price')}
                </label>
                <input
                  id={priceInputId}
                  type='number'
                  step='any'
                  min='0'
                  value={price}
                  onChange={e => setPrice(e.target.value)}
                  className='w-full rounded-lg border border-dark-600 bg-dark-700 px-3 py-2 text-sm text-alpine-900 focus:border-brand-500 focus:outline-none'
                  placeholder={t('newOrderModal.placeholders.price')}
                />
              </div>
            )}
            {needsStopPrice && (
              <div>
                <label htmlFor={stopPriceInputId} className='block text-xs text-muted-500 mb-1'>
                  {t('newOrderModal.fields.stopPrice')}
                </label>
                <input
                  id={stopPriceInputId}
                  type='number'
                  step='any'
                  min='0'
                  value={stopPrice}
                  onChange={e => setStopPrice(e.target.value)}
                  className='w-full rounded-lg border border-dark-600 bg-dark-700 px-3 py-2 text-sm text-alpine-900 focus:border-brand-500 focus:outline-none'
                  placeholder={t('newOrderModal.placeholders.stopPrice')}
                />
              </div>
            )}
            <div className='grid grid-cols-2 gap-4'>
              <div>
                <label htmlFor={walletSelectId} className='block text-xs text-muted-500 mb-1'>
                  {t('newOrderModal.fields.wallet')}
                </label>
                <NativeSelect
                  id={walletSelectId}
                  value={walletPublicId}
                  onChange={handleWalletChange}
                  options={walletOptions}
                  disabled={isClosingPosition}
                />
              </div>
              <div>
                <div className='block text-xs text-muted-500 mb-1'>
                  {t('newOrderModal.fields.mode')}
                </div>
                <output
                  data-testid='new-order-mode-display'
                  className={
                    mode === 'live'
                      ? 'flex w-full items-center rounded-xl border border-warning-500/40 bg-warning-500/10 px-3 py-2 text-sm font-medium text-warning-700'
                      : 'flex w-full items-center rounded-xl border border-dark-600 bg-dark-700 px-3 py-2 text-sm text-alpine-900'
                  }
                >
                  {t(`newOrderModal.modeOptions.${mode}`)}
                </output>
              </div>
            </div>
            {initialValues?.closingPosition === true && (
              <p
                className='rounded-lg border border-dark-600 bg-dark-700/60 px-3 py-2 text-xs text-muted-500'
                data-testid='new-order-full-close-note'
              >
                {t('newOrderModal.fullCloseNote')}
              </p>
            )}
            {supportsLeverage && (
              <div>
                <label htmlFor={leverageSelectId} className='block text-xs text-muted-500 mb-1'>
                  {t('orderCard.leverage')}
                </label>
                <NativeSelect
                  id={leverageSelectId}
                  value={leverage === 2 ? '2' : ''}
                  onChange={handleLeverageChange}
                  options={LEVERAGE_OPTIONS}
                  disabled={isClosingPosition}
                />
              </div>
            )}
            {supportsPostOnly && (
              <label className='flex items-center gap-2 text-sm text-alpine-900'>
                <input
                  id='new-order-post-only'
                  name='post_only'
                  type='checkbox'
                  checked={postOnly}
                  onChange={event => setPostOnly(event.target.checked)}
                  className='h-4 w-4 accent-brand-500'
                />
                {t('newOrderModal.fields.postOnly')}
              </label>
            )}
            {supportsReduceOnly && (
              <label className='flex items-center gap-2 text-sm text-alpine-900'>
                <input
                  id='new-order-reduce-only'
                  name='reduce_only'
                  type='checkbox'
                  checked={reduceOnly}
                  disabled={isClosingPosition}
                  onChange={event => handleReduceOnlyChange(event.target.checked)}
                  className='h-4 w-4 accent-brand-500 disabled:cursor-not-allowed disabled:opacity-50'
                />
                {t('csv.orders.reduceOnly')}
              </label>
            )}
            <div className='flex justify-end gap-3 pt-2'>
              <button
                type='button'
                onClick={handleClose}
                className='px-4 py-2 text-sm text-muted-600 hover:text-alpine-900 transition-colors'
              >
                {t('newOrderModal.buttons.cancel')}
              </button>
              <button
                type='button'
                onClick={handleSubmit}
                disabled={!canCreateOrders || !canUseInstrument || !canCloseSafely}
                className='px-4 py-2 text-sm font-medium rounded-lg bg-primary-600 text-white hover:bg-primary-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors'
              >
                {t('newOrderModal.buttons.reviewOrder')}
              </button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  )
}
