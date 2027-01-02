import { apiClient, APIError } from '../apiClient'
import { isBrowserOffline } from './live-safety'
import { validateResponse } from '../schemas/api'
import {
  FuturesKeeperConfirmationSchema,
  FuturesKeeperLiveCloseBodySchema,
  FuturesKeeperLiveCloseTermsSchema,
  FuturesKeeperLiveOpenBodySchema,
  FuturesKeeperLiveOpenTermsSchema,
  FuturesKeeperOwnerStateResponseSchema,
  FuturesKeeperRequestReceiptResponseSchema,
} from '../schemas/api.generated.zod'
import type {
  FuturesKeeperConfirmation,
  FuturesKeeperLiveCloseBody,
  FuturesKeeperLiveCloseTerms,
  FuturesKeeperLiveOpenBody,
  FuturesKeeperLiveOpenTerms,
  FuturesKeeperOwnerStateResponse,
  FuturesKeeperRequestReceiptResponse,
  FuturesKeeperRequestView,
} from '../../types/api'

/**
 * Maximum wall-clock budget for owner futures keeper HTTP requests before
 * failing closed with a timeout error.
 */
export const FUTURES_KEEPER_REQUEST_TIMEOUT_MS = 15_000

const TERMINAL_REQUEST_STATUSES: ReadonlySet<FuturesKeeperRequestView['status']> = new Set([
  'closed',
  'expired',
  'refused',
])

/**
 * Return whether a durable live manual futures keeper request has reached a
 * terminal lifecycle state and no longer requires active polling.
 */
export const isTerminalFuturesKeeperStatus = (
  status: FuturesKeeperRequestView['status']
): boolean => TERMINAL_REQUEST_STATUSES.has(status)

/**
 * Fail-closed error raised before sending ``POST /api/futures-keeper/live/open``
 * or ``POST /api/futures-keeper/live/close`` while the browser reports offline.
 */
export class OfflineFuturesKeeperError extends Error {
  public constructor(message = 'Cannot submit live futures keeper actions while offline') {
    super(message)
    this.name = 'OfflineFuturesKeeperError'
  }
}

const raceWithAbortSignal = <T>(promise: Promise<T>, signal: AbortSignal): Promise<T> => {
  if (signal.aborted) {
    return Promise.reject(signal.reason)
  }

  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      reject(signal.reason)
    }

    signal.addEventListener('abort', onAbort, { once: true })
    promise.then(
      value => {
        signal.removeEventListener('abort', onAbort)
        resolve(value)
      },
      error => {
        signal.removeEventListener('abort', onAbort)
        reject(error)
      }
    )
  })
}

interface KeeperFailureDetail {
  readonly message: string
  readonly details: unknown
}

const extractFailure = async (
  response: Response,
  signal: AbortSignal
): Promise<KeeperFailureDetail> => {
  const fallback = `HTTP ${response.status}: ${response.statusText}`

  try {
    const { detail } = (await raceWithAbortSignal(response.json(), signal)) as {
      detail?: unknown
    }

    if (typeof detail === 'string' && detail.length > 0) {
      return { message: detail, details: detail }
    }

    if (
      typeof detail === 'object' &&
      detail !== null &&
      'message' in detail &&
      typeof (detail as { message?: unknown }).message === 'string' &&
      (detail as { message: string }).message.length > 0
    ) {
      return { message: (detail as { message: string }).message, details: detail }
    }

    return { message: fallback, details: detail }
  } catch {
    return { message: fallback, details: undefined }
  }
}

interface BoundedKeeperRequestOptions {
  readonly method: 'GET' | 'POST'
  readonly body?: string
  readonly headers?: Record<string, string>
  readonly skipRetry?: boolean
  readonly signal?: AbortSignal | undefined
}

async function requestBoundedKeeperJSON(
  url: string,
  options: BoundedKeeperRequestOptions
): Promise<unknown> {
  const controller = new AbortController()
  let detachExternal: (() => void) | null = null

  if (options.signal !== undefined) {
    const externalSignal = options.signal

    if (externalSignal.aborted) {
      controller.abort(externalSignal.reason)
    } else {
      const onExternalAbort = () => {
        controller.abort(externalSignal.reason)
      }

      externalSignal.addEventListener('abort', onExternalAbort, { once: true })

      detachExternal = () => {
        externalSignal.removeEventListener('abort', onExternalAbort)
      }
    }
  }

  const timer = setTimeout(() => {
    controller.abort(new DOMException('Futures keeper request timed out', 'TimeoutError'))
  }, FUTURES_KEEPER_REQUEST_TIMEOUT_MS)

  const requestOptions: {
    method: 'GET' | 'POST'
    signal: AbortSignal
    body?: string
    headers?: Record<string, string>
    skipRetry?: boolean
  } = {
    method: options.method,
    signal: controller.signal,
  }

  if (options.body !== undefined) {
    requestOptions.body = options.body
  }

  if (options.headers !== undefined) {
    requestOptions.headers = options.headers
  }

  if (options.skipRetry !== undefined) {
    requestOptions.skipRetry = options.skipRetry
  }

  try {
    const response = await raceWithAbortSignal(
      apiClient.request(url, requestOptions),
      controller.signal
    )

    if (!response.ok) {
      const { message, details } = await extractFailure(response, controller.signal)

      throw new APIError(message, response.status, response.statusText, details)
    }

    return await raceWithAbortSignal(response.json(), controller.signal)
  } finally {
    clearTimeout(timer)
    detachExternal?.()
  }
}

/**
 * Fetch owner readiness, verified live account binding, per-contract sizing
 * previews, and active durable requests for live manual futures keeper actions.
 */
export async function getFuturesKeeperOwnerState(
  walletPublicId?: string | null,
  signal?: AbortSignal
): Promise<FuturesKeeperOwnerStateResponse> {
  const query =
    walletPublicId !== undefined && walletPublicId !== null && walletPublicId.length > 0
      ? `?wallet_public_id=${encodeURIComponent(walletPublicId)}`
      : ''
  const data = await requestBoundedKeeperJSON(`/api/futures-keeper/live/state${query}`, {
    method: 'GET',
    signal,
  })

  return validateResponse(data, FuturesKeeperOwnerStateResponseSchema, '/futures-keeper/live/state')
}

/**
 * Poll the current durable lifecycle state of one live manual futures keeper
 * request by its canonical UUID handle.
 */
export async function getFuturesKeeperLiveRequest(
  requestPublicId: string,
  signal?: AbortSignal
): Promise<FuturesKeeperRequestReceiptResponse> {
  const data = await requestBoundedKeeperJSON(
    `/api/futures-keeper/live/requests/${encodeURIComponent(requestPublicId)}`,
    {
      method: 'GET',
      signal,
    }
  )

  return validateResponse(
    data,
    FuturesKeeperRequestReceiptResponseSchema,
    `/futures-keeper/live/requests/${requestPublicId}`
  )
}

const requestConfirmation = async (
  action: 'open' | 'close',
  terms: FuturesKeeperLiveOpenTerms | FuturesKeeperLiveCloseTerms
): Promise<FuturesKeeperConfirmation> => {
  if (isBrowserOffline()) throw new OfflineFuturesKeeperError()

  const url = `/api/futures-keeper/live/${action}/confirmation`
  const data = await requestBoundedKeeperJSON(url, {
    method: 'POST',
    body: JSON.stringify(terms),
    skipRetry: true,
  })

  return validateResponse(data, FuturesKeeperConfirmationSchema, url)
}

export const prepareFuturesKeeperLiveOpen = (terms: FuturesKeeperLiveOpenTerms) =>
  requestConfirmation('open', FuturesKeeperLiveOpenTermsSchema.parse(terms))

export const prepareFuturesKeeperLiveClose = (terms: FuturesKeeperLiveCloseTerms) =>
  requestConfirmation('close', FuturesKeeperLiveCloseTermsSchema.parse(terms))

export async function recoverFuturesKeeperReceipt(
  walletPublicId: string,
  idempotencyKey: string
): Promise<FuturesKeeperRequestReceiptResponse> {
  const path = '/api/futures-keeper/live/requests/by-idempotency-key'
  const data = await requestBoundedKeeperJSON(
    `${path}?wallet_public_id=${encodeURIComponent(walletPublicId)}`,
    {
      method: 'GET',
      headers: { 'Idempotency-Key': idempotencyKey },
      skipRetry: true,
    }
  )

  return validateResponse(data, FuturesKeeperRequestReceiptResponseSchema, path)
}

/**
 * Durably enqueue an owner-confirmed live manual futures open request bound to
 * the previewed account binding and credential revision.
 */
export async function submitFuturesKeeperLiveOpen(
  body: FuturesKeeperLiveOpenBody
): Promise<FuturesKeeperRequestReceiptResponse> {
  if (isBrowserOffline()) {
    throw new OfflineFuturesKeeperError()
  }

  const payload = FuturesKeeperLiveOpenBodySchema.parse(body)
  const data = await requestBoundedKeeperJSON('/api/futures-keeper/live/open', {
    method: 'POST',
    body: JSON.stringify(payload),
    skipRetry: true,
  })

  return validateResponse(
    data,
    FuturesKeeperRequestReceiptResponseSchema,
    '/futures-keeper/live/open'
  )
}

/**
 * Durably enqueue an owner-confirmed scoped reduce-only live close against an
 * originating manual open request handle.
 */
export async function submitFuturesKeeperLiveClose(
  body: FuturesKeeperLiveCloseBody
): Promise<FuturesKeeperRequestReceiptResponse> {
  if (isBrowserOffline()) {
    throw new OfflineFuturesKeeperError()
  }

  const payload = FuturesKeeperLiveCloseBodySchema.parse(body)
  const data = await requestBoundedKeeperJSON('/api/futures-keeper/live/close', {
    method: 'POST',
    body: JSON.stringify(payload),
    skipRetry: true,
  })

  return validateResponse(
    data,
    FuturesKeeperRequestReceiptResponseSchema,
    '/futures-keeper/live/close'
  )
}

export type FuturesKeeperActionErrorKind =
  | 'offline'
  | 'web_disabled'
  | 'denied'
  | 'validation'
  | 'binding_stale'
  | 'live_halt_active'
  | 'switch_off'
  | 'live_trading_disabled'
  | 'bad_settings'
  | 'strategy_conflict'
  | 'loss_limit_reached'
  | 'loss_account_mismatch'
  | 'loss_foreign_position'
  | 'loss_result_unknown'
  | 'instructions_unreadable'
  | 'stale_reference_price'
  | 'reference_price_unavailable'
  | 'reference_price_out_of_range'
  | 'idempotency_conflict'
  | 'refused'
  | 'never_accepted'
  | 'unknown_outcome'

export interface ClassifiedFuturesKeeperError {
  readonly kind: FuturesKeeperActionErrorKind
  readonly errorCode: string | null
}

const CONFLICT_CODES: ReadonlyMap<string, FuturesKeeperActionErrorKind> = new Map([
  ['binding_stale', 'binding_stale'],
  ['live_halt_latched', 'live_halt_active'],
  ['switch_off', 'switch_off'],
  ['live_trading_disabled', 'live_trading_disabled'],
  ['bad_settings', 'bad_settings'],
  ['strategy_conflict', 'strategy_conflict'],
  ['loss_limit_reached', 'loss_limit_reached'],
  ['loss_account_mismatch', 'loss_account_mismatch'],
  ['loss_foreign_position', 'loss_foreign_position'],
  ['loss_result_unknown', 'loss_result_unknown'],
  ['instructions_unreadable', 'instructions_unreadable'],
  ['stale_reference_price', 'stale_reference_price'],
  ['reference_price_unavailable', 'reference_price_unavailable'],
  ['reference_price_out_of_range', 'reference_price_out_of_range'],
  ['request_idempotency_conflict', 'idempotency_conflict'],
])

const readErrorCode = (details: unknown): string | null => {
  if (typeof details !== 'object' || details === null || !('error_code' in details)) {
    return null
  }

  const raw = (details as { error_code?: unknown }).error_code

  return typeof raw === 'string' && raw.length > 0 ? raw : null
}

/**
 * Return the server-supplied human explanation inside an ``APIError`` detail
 * payload when present, so raw refusal codes keep their actionable reason.
 */
export const readFuturesKeeperErrorMessage = (error: unknown): string | null => {
  if (!(error instanceof APIError)) {
    return null
  }

  const { details } = error

  if (typeof details !== 'object' || details === null || !('message' in details)) {
    return null
  }

  const raw = (details as { message?: unknown }).message

  if (typeof raw !== 'string') {
    return null
  }

  const trimmed = raw.trim()

  return trimmed.length > 0 ? trimmed : null
}

const classifyConflict = (errorCode: string | null): ClassifiedFuturesKeeperError => ({
  kind: errorCode === null ? 'refused' : (CONFLICT_CODES.get(errorCode) ?? 'refused'),
  errorCode,
})

/**
 * Name what blocks every live opening of the wallet now, or return null when
 * nothing does. The server uses the same codes as for a refused opening.
 */
export const classifyFuturesKeeperObstacle = (
  state: Pick<FuturesKeeperOwnerStateResponse, 'live_obstacle' | 'live_obstacle_code'>
): ClassifiedFuturesKeeperError | null => {
  const errorCode = state.live_obstacle_code ?? null

  return errorCode === null && (state.live_obstacle ?? null) === null
    ? null
    : classifyConflict(errorCode)
}

/**
 * Classify a failed live futures keeper open or close submission fail-closed.
 *
 * Confirmed pre-commit refusals (offline, 401/403, 409, 422) map to explicit
 * refusal kinds. HTTP 410 ``request_never_accepted`` is the server's final
 * answer that no request with this key exists or can still arrive. A plain 404,
 * HTTP 503 ``request_outcome_unknown``, other 5xx, timeouts, and transport
 * failures always classify as ``unknown_outcome`` so the UI never falsely
 * claims a request was refused.
 */
export const classifyFuturesKeeperError = (error: unknown): ClassifiedFuturesKeeperError => {
  if (error instanceof OfflineFuturesKeeperError) {
    return { kind: 'offline', errorCode: null }
  }

  if (error instanceof APIError) {
    const errorCode = readErrorCode(error.details)

    if (error.status === 403 && errorCode === 'owner_web_disabled') {
      return { kind: 'web_disabled', errorCode }
    }

    if (error.status === 401 || error.status === 403) {
      return { kind: 'denied', errorCode }
    }

    if (error.status === 422) {
      return { kind: 'validation', errorCode }
    }

    if (error.status === 409) {
      return classifyConflict(errorCode)
    }

    if (error.status === 410 && errorCode === 'request_never_accepted') {
      return { kind: 'never_accepted', errorCode }
    }

    return { kind: 'unknown_outcome', errorCode }
  }

  return { kind: 'unknown_outcome', errorCode: null }
}

/**
 * Tell whether a failure ends an attempt for good, so the owner may start a new one.
 *
 * A refused submission was not stored. A later lookup that is refused or finds
 * nothing says nothing about the submission, which may still arrive. So there
 * only the server's explicit final answer ends the attempt.
 */
export const endsFuturesKeeperAttempt = (
  { kind }: ClassifiedFuturesKeeperError,
  recovering: boolean
): boolean => (recovering ? kind === 'never_accepted' : kind !== 'unknown_outcome')
