import { apiClient, APIError } from '../apiClient'
import { getLiveHaltFenceEpoch, getLiveTradingModeFenceEpoch } from '../liveSafetyFence'
import { validateResponse } from '../schemas/api'
import {
  LiveHaltResetRequestSchema,
  LiveHaltStateSchema,
  LiveHaltStopRequestSchema,
  LiveHaltSweepReportSchema,
  SettingListResponseSchema,
} from '../schemas/api.generated.zod'
import type { LiveHaltState, LiveHaltSweepReport } from '../../types/api'

export const LIVE_HALT_STOP_REASON_MAX_LENGTH = 256

export type LiveTradingModeValue = 'halted' | 'reduce_only' | 'enabled'

export interface LiveTradingModeReadResult {
  readonly mode: LiveTradingModeValue | null
  readonly updatedAt: string | null
  readonly readStartedAt: number
  readonly epoch: number
}

export interface LiveHaltStatusReadResult {
  readonly report: LiveHaltSweepReport
  readonly readStartedAt: number
  readonly epoch: number
}

/**
 * Maximum total wall-clock budget for a live-safety request (HTTP response
 * headers plus JSON body consumption) so delayed reads and stop attempts fail
 * closed instead of landing stale responses as fresh or hanging indefinitely.
 */
export const LIVE_SAFETY_REQUEST_TIMEOUT_MS = 15_000

/**
 * One reviewed stop that an administrator releases, and why.
 */
export interface LiveStopRelease {
  readonly episodeId: string
  readonly reason: string
}

/**
 * Explicit fail-closed error thrown before sending ``POST /api/live-halt/stop``
 * or ``POST /api/live-halt/reset`` when the browser reports it is offline so
 * neither action is queued and replayed later without fresh confirmation.
 */
export class OfflineLiveStopError extends Error {
  public constructor(message = 'Cannot change the live trading stop while offline') {
    super(message)
    this.name = 'OfflineLiveStopError'
  }
}

/**
 * Return true when the runtime explicitly reports the browser is offline.
 */
export const isBrowserOffline = (): boolean =>
  typeof navigator !== 'undefined' && navigator.onLine === false

export const LIVE_TRADING_MODE_SETTING_KEY = 'live_trading_mode'

const VALID_LIVE_TRADING_MODES: ReadonlySet<string> = new Set<LiveTradingModeValue>([
  'halted',
  'reduce_only',
  'enabled',
])

const parseLiveTradingModeValue = (raw: string): LiveTradingModeValue | null => {
  if (VALID_LIVE_TRADING_MODES.has(raw)) {
    return raw as LiveTradingModeValue
  }

  return null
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

interface SafetyRequestFailure {
  readonly message: string
  readonly details: unknown
}

const extractFailure = async (
  response: Response,
  signal: AbortSignal
): Promise<SafetyRequestFailure> => {
  const fallback = `HTTP ${response.status}: ${response.statusText}`

  try {
    const { detail } = (await raceWithAbortSignal(response.json(), signal)) as {
      detail?: unknown
    }

    return {
      message: typeof detail === 'string' && detail.length > 0 ? detail : fallback,
      details: detail,
    }
  } catch {
    return { message: fallback, details: undefined }
  }
}

interface BoundedSafetyRequestOptions {
  readonly method: 'GET' | 'POST'
  readonly body?: string
  readonly skipRetry?: boolean
  readonly signal?: AbortSignal | undefined
}

async function requestBoundedSafetyJSON(
  url: string,
  options: BoundedSafetyRequestOptions
): Promise<{ readonly data: unknown; readonly readStartedAt: number }> {
  const readStartedAt = Date.now()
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
    controller.abort(new DOMException('Live safety request timed out', 'TimeoutError'))
  }, LIVE_SAFETY_REQUEST_TIMEOUT_MS)

  const requestOptions: {
    method: 'GET' | 'POST'
    signal: AbortSignal
    body?: string
    skipRetry?: boolean
  } = {
    method: options.method,
    signal: controller.signal,
  }

  if (options.body !== undefined) {
    requestOptions.body = options.body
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

    const data = await raceWithAbortSignal(response.json(), controller.signal)

    return { data, readStartedAt }
  } finally {
    clearTimeout(timer)
    detachExternal?.()
  }
}

/**
 * Read the current global ``live_trading_mode`` setting without exposing any
 * sibling risk settings or arbitrary unvalidated strings.
 *
 * Uses a bounded read so wallet, operator, and historical ``as_of`` query
 * parameters are never attached, captures the pre-request mode fence epoch,
 * and ages the snapshot from read-start time rather than completion time.
 */
export async function getLiveTradingMode(signal?: AbortSignal): Promise<LiveTradingModeReadResult> {
  const epoch = getLiveTradingModeFenceEpoch()
  const { data, readStartedAt } = await requestBoundedSafetyJSON('/api/settings?category=risk', {
    method: 'GET',
    signal,
  })
  const parsed = validateResponse(data, SettingListResponseSchema, '/settings?category=risk')
  const entry = parsed.payload.find(item => item.key === LIVE_TRADING_MODE_SETTING_KEY)

  if (entry === undefined) {
    return { mode: null, updatedAt: null, readStartedAt, epoch }
  }

  const mode = parseLiveTradingModeValue(entry.value)

  if (mode === null) {
    return { mode: null, updatedAt: null, readStartedAt, epoch }
  }

  return { mode, updatedAt: entry.updated_at, readStartedAt, epoch }
}

/**
 * Read the current account-wide durable live halt latch and cancel-sweep status,
 * capturing both read-start time and the live-halt epoch fence prior to the GET.
 */
export async function getLiveHaltStatus(signal?: AbortSignal): Promise<LiveHaltStatusReadResult> {
  const epoch = getLiveHaltFenceEpoch()
  const { data, readStartedAt } = await requestBoundedSafetyJSON('/api/live-halt/status', {
    method: 'GET',
    signal,
  })
  const report = validateResponse(data, LiveHaltSweepReportSchema, '/live-halt/status')

  return { report, readStartedAt, epoch }
}

/**
 * Commit the account-wide durable live halt latch and run the cancel sweep.
 *
 * Rejects immediately while offline, disables generic auth/CSRF retries
 * (``skipRetry: true``), enforces a bounded request+body deadline, and posts
 * the strict ``{ reason }`` JSON body with CSRF protection and without wrapping
 * in a provenance envelope (``LiveHaltStopRequest`` uses ``extra="forbid"``).
 */
export async function stopLiveTrading(reason: string): Promise<LiveHaltSweepReport> {
  if (isBrowserOffline()) {
    throw new OfflineLiveStopError()
  }

  const payload = LiveHaltStopRequestSchema.parse({ reason: reason.trim() })
  const { data } = await requestBoundedSafetyJSON('/api/live-halt/stop', {
    method: 'POST',
    body: JSON.stringify(payload),
    skipRetry: true,
  })

  return validateResponse(data, LiveHaltSweepReportSchema, '/live-halt/stop')
}

/**
 * Release one reviewed stop while ``live_trading_mode`` stays ``halted``.
 *
 * Sends the reviewed ``episode_id``, so the server refuses when another stop
 * has happened since. Never overrides unresolved orders and never closes a loss
 * budget: both need a request by hand. Bounded and offline-refusing, like the
 * stop. Unlike the stop, an expired session or CSRF token is renewed once,
 * because the server refused that request before it did anything. An answer that
 * doesn't say that the stop is released is an error.
 */
export async function releaseLiveStop(release: LiveStopRelease): Promise<LiveHaltState> {
  if (isBrowserOffline()) {
    throw new OfflineLiveStopError()
  }

  const payload = LiveHaltResetRequestSchema.parse({
    reason: release.reason.trim(),
    episode_id: release.episodeId,
    override_unresolved: false,
  })
  const { data } = await requestBoundedSafetyJSON('/api/live-halt/reset', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
  const state = validateResponse(data, LiveHaltStateSchema, '/live-halt/reset')

  if (state.latched) {
    throw new Error('The answer to the release still shows a stop')
  }

  return state
}
