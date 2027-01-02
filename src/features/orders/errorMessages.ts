/**
 * User-facing error-code map for order-entry submit responses.
 *
 * Maps backend ``error_code`` strings returned by the order-submit capability
 * guard and REST handlers to i18n key suffixes under
 * ``orders:newOrderModal.errorCodes``. Consumed by ``NewOrderModal`` +
 * bracket/trailing-stop dialogs when they branch on
 * ``APIError.details.error_code``.
 *
 * Keys must stay in sync with the backend capability guard and the
 * ``idempotency_key_reused`` 409 from order creation. Unknown
 * codes fall back to ``APIError.message`` which already carries the
 * ``reason`` from the structured 422 detail.
 */
export const ORDER_ERROR_CODE_KEYS = {
  instrument_market_data_only: 'instrumentMarketDataOnly',
  unknown_instrument: 'unknownInstrument',
  caps_violation: 'capsViolation',
  idempotency_key_reused: 'idempotencyKeyReused',
  order_flags_unsupported: 'orderFlagsUnsupported',
  leverage_not_an_order_parameter: 'leverageNotAnOrderParameter',
  post_only_order_type_unsupported: 'postOnlyOrderTypeUnsupported',
  reduce_only_requires_margin: 'reduceOnlyRequiresMargin',
  tokenized_cash_order_only: 'tokenizedCashOrderOnly',
  order_quantity_below_minimum: 'orderQuantityBelowMinimum',
  live_order_quantity_below_minimum: 'orderQuantityBelowMinimum',
  order_notional_below_minimum: 'orderNotionalBelowMinimum',
} as const

type OrderErrorCode = keyof typeof ORDER_ERROR_CODE_KEYS

export type OrderErrorMessageKey = (typeof ORDER_ERROR_CODE_KEYS)[OrderErrorCode]

const ORDER_ERROR_CODE_SET: ReadonlySet<string> = new Set(Object.keys(ORDER_ERROR_CODE_KEYS))

const CAP_TYPE_ERROR_MESSAGE_KEYS: ReadonlyMap<string, OrderErrorMessageKey> = new Map([
  ['live_order_quantity_below_minimum', ORDER_ERROR_CODE_KEYS.live_order_quantity_below_minimum],
  ['order_quantity_below_minimum', ORDER_ERROR_CODE_KEYS.order_quantity_below_minimum],
  ['order_notional_below_minimum', ORDER_ERROR_CODE_KEYS.order_notional_below_minimum],
])

const isOrderErrorCode = (code: string): code is OrderErrorCode => ORDER_ERROR_CODE_SET.has(code)

/**
 * Extract the ``error_code`` from an ``APIError.details`` object, if present.
 *
 * Returns ``null`` when ``details`` is absent, not a structured object, or
 * lacks an ``error_code`` string — matches the non-guard 422 paths
 * (Pydantic validation errors, plain-string 500s) without crashing.
 */
export function extractErrorCode(details: unknown): string | null {
  if (details === null || typeof details !== 'object') {
    return null
  }

  const code = (details as { error_code?: unknown }).error_code

  return typeof code === 'string' ? code : null
}

/**
 * Map an ``APIError``'s ``details.error_code`` (and ``details.cap_type`` for
 * ``caps_violation``) to a translation key suffix under
 * ``orders:newOrderModal.errorCodes``.
 *
 * Returns ``null`` when the code is unknown so the caller can fall back to
 * ``APIError.message``.
 */
export function lookupOrderErrorMessageKey(details: unknown): OrderErrorMessageKey | null {
  const code = extractErrorCode(details)

  if (code === null) {
    return null
  }

  if (code === 'caps_violation') {
    const capType = (details as { cap_type?: unknown }).cap_type

    if (typeof capType === 'string') {
      const capKey = CAP_TYPE_ERROR_MESSAGE_KEYS.get(capType)

      if (capKey !== undefined) {
        return capKey
      }
    }

    return ORDER_ERROR_CODE_KEYS.caps_violation
  }

  return isOrderErrorCode(code) ? ORDER_ERROR_CODE_KEYS[code] : null
}
