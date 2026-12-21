import { apiClient, APIError } from '../apiClient'
import { getLiveHaltFenceEpoch, getLiveTradingModeFenceEpoch } from '../liveSafetyFence'
import { validateResponse } from '../schemas/api'
import { LiveHaltSweepReportSchema, SettingListResponseSchema } from '../schemas/api.generated.zod'
import type { LiveHaltSweepReport } from '../../types/api'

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
 * Maximum total wall-clock budget for a live-safety read (HTTP response headers
 * plus JSON body consumption) so delayed reads fail closed instead of landing
 * stale responses as fresh.
 */
export const LIVE_SAFETY_REQUEST_TIMEOUT_MS = 15_000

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

const extractFailureMessage = async (response: Response, signal: AbortSignal): Promise<string> => {
  const fallback = `HTTP ${response.status}: ${response.statusText}`

  try {
    const body = (await raceWithAbortSignal(response.json(), signal)) as {
      detail?: unknown
    }

    if (typeof body.detail === 'string' && body.detail.length > 0) {
      return body.detail
    }
  } catch {
    return fallback
  }

  return fallback
}

async function readBoundedSafetyJSON(
  url: string,
  signal?: AbortSignal
): Promise<{ readonly data: unknown; readonly readStartedAt: number }> {
  const readStartedAt = Date.now()
  const controller = new AbortController()
  let detachExternal: (() => void) | null = null

  if (signal !== undefined) {
    if (signal.aborted) {
      controller.abort(signal.reason)
    } else {
      const onExternalAbort = () => {
        controller.abort(signal.reason)
      }

      signal.addEventListener('abort', onExternalAbort, { once: true })

      detachExternal = () => {
        signal.removeEventListener('abort', onExternalAbort)
      }
    }
  }

  const timer = setTimeout(() => {
    controller.abort(new DOMException('Live safety request timed out', 'TimeoutError'))
  }, LIVE_SAFETY_REQUEST_TIMEOUT_MS)

  try {
    const response = await raceWithAbortSignal(
      apiClient.request(url, { method: 'GET', signal: controller.signal }),
      controller.signal
    )

    if (!response.ok) {
      const message = await extractFailureMessage(response, controller.signal)

      throw new APIError(message, response.status, response.statusText)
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
  const { data, readStartedAt } = await readBoundedSafetyJSON('/api/settings?category=risk', signal)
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
  const { data, readStartedAt } = await readBoundedSafetyJSON('/api/live-halt/status', signal)
  const report = validateResponse(data, LiveHaltSweepReportSchema, '/live-halt/status')

  return { report, readStartedAt, epoch }
}
