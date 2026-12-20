import { apiClient } from '../apiClient'
import { validateResponse } from '../schemas/api'
import {
  LiveHaltStopRequestSchema,
  LiveHaltSweepReportSchema,
  SettingListResponseSchema,
} from '../schemas/api.generated.zod'
import type { LiveHaltSweepReport } from '../../types/api'

export const LIVE_HALT_STOP_REASON_MAX_LENGTH = 256

export type LiveTradingModeValue = 'halted' | 'reduce_only' | 'enabled'

export interface LiveTradingModeReadResult {
  readonly mode: LiveTradingModeValue | null
  readonly updatedAt: string | null
}

const LIVE_TRADING_MODE_KEY = 'live_trading_mode'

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

/**
 * Read the current global ``live_trading_mode`` setting without exposing any
 * sibling risk settings or arbitrary unvalidated strings.
 *
 * Uses ``requestJSON`` directly so wallet, operator, and historical ``as_of``
 * query parameters are never attached to an account-wide live safety read.
 */
export async function getLiveTradingMode(): Promise<LiveTradingModeReadResult> {
  const data = await apiClient.requestJSON('/api/settings?category=risk', { method: 'GET' })
  const parsed = validateResponse(data, SettingListResponseSchema, '/settings?category=risk')
  const entry = parsed.payload.find(item => item.key === LIVE_TRADING_MODE_KEY)

  if (entry === undefined) {
    return { mode: null, updatedAt: null }
  }

  const mode = parseLiveTradingModeValue(entry.value)

  if (mode === null) {
    return { mode: null, updatedAt: null }
  }

  return { mode, updatedAt: entry.updated_at }
}

/**
 * Read the current account-wide durable live halt latch and cancel-sweep status.
 */
export async function getLiveHaltStatus(): Promise<LiveHaltSweepReport> {
  const data = await apiClient.requestJSON('/api/live-halt/status', { method: 'GET' })

  return validateResponse(data, LiveHaltSweepReportSchema, '/live-halt/status')
}

/**
 * Commit the account-wide durable live halt latch and run the cancel sweep.
 *
 * Posts the strict ``{ reason }`` JSON body via ``apiClient.requestJSON`` so
 * authenticated cookies and CSRF headers are attached without wrapping the body
 * in a provenance envelope (``LiveHaltStopRequest`` uses ``extra="forbid"``).
 */
export async function stopLiveTrading(reason: string): Promise<LiveHaltSweepReport> {
  const payload = LiveHaltStopRequestSchema.parse({ reason: reason.trim() })
  const data = await apiClient.requestJSON('/api/live-halt/stop', {
    method: 'POST',
    body: JSON.stringify(payload),
  })

  return validateResponse(data, LiveHaltSweepReportSchema, '/live-halt/stop')
}
