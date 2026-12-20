import { APIError } from './api/error'
import type { LiveTradingModeReadResult, LiveTradingModeValue } from './api/live-safety'
import type { LiveHaltSweepReport, UserProfile } from '../types/api'
import { Permission } from '../types/permissions.generated'

/**
 * Safety-net polling cadence for account-wide trading mode and halt latch reads.
 */
export const LIVE_SAFETY_POLL_INTERVAL_MS = 30_000

/**
 * Maximum age of a successful read before client wall-clock time demotes it to
 * ``unknown`` (stale). Set to three missed polls so transient hiccups do not
 * flap the indicator while prolonged disconnection fails closed.
 */
export const LIVE_SAFETY_STALENESS_MS = 90_000

/**
 * Wall-clock tick cadence for client-side freshness checks.
 */
export const LIVE_SAFETY_CLOCK_TICK_MS = 1_000

/**
 * Sub-tick tolerance for future-timestamp checks because ``useNow`` ticks once
 * per second while React Query records ``dataUpdatedAt`` immediately on fetch.
 */
export const LIVE_SAFETY_CLOCK_SKEW_TOLERANCE_MS = 2_000

type LiveSafetyUnknownReason = 'restricted' | 'loading' | 'failed' | 'missing' | 'stale'

export type TradingModeDisplayState =
  | {
      readonly status: LiveTradingModeValue
      readonly unknownReason: null
      readonly fetchedAt: number
      readonly updatedAt: string | null
    }
  | {
      readonly status: 'unknown'
      readonly unknownReason: LiveSafetyUnknownReason
      readonly fetchedAt: number | null
      readonly updatedAt: null
    }

export type HaltLatchDisplayState =
  | {
      readonly status: 'latched' | 'released'
      readonly unknownReason: null
      readonly fetchedAt: number
      readonly report: LiveHaltSweepReport
    }
  | {
      readonly status: 'unknown'
      readonly unknownReason: LiveSafetyUnknownReason
      readonly fetchedAt: number | null
      readonly report: null
    }

export interface LiveSafetyQueryInput<T> {
  readonly authorized: boolean
  readonly isPending: boolean
  readonly data: T | undefined
  readonly error: unknown
  readonly dataUpdatedAt: number
}

export interface HaltCancelSummary {
  readonly total: number
  readonly pendingCount: number
  readonly failedCount: number
}

const isPermissionDeniedError = (error: unknown): boolean =>
  error instanceof APIError && (error.status === 401 || error.status === 403)

const normalizeFetchedAt = (dataUpdatedAt: number): number | null =>
  Number.isFinite(dataUpdatedAt) && dataUpdatedAt > 0 ? dataUpdatedAt : null

/**
 * Determine whether a previously fetched safety snapshot has expired or carries
 * an implausible clock value relative to ``now``.
 */
export const isLiveSafetyFetchStale = (dataUpdatedAt: number, now: number): boolean =>
  !Number.isFinite(now) ||
  !Number.isFinite(dataUpdatedAt) ||
  dataUpdatedAt <= 0 ||
  dataUpdatedAt > now + LIVE_SAFETY_CLOCK_SKEW_TOLERANCE_MS ||
  now - dataUpdatedAt > LIVE_SAFETY_STALENESS_MS

/**
 * Derive the fail-closed display state for the global ``live_trading_mode`` setting.
 *
 * Any missing, restricted, failed, loading, or stale read collapses to ``unknown``.
 * A failed background refetch overrides stale cached data so the header never keeps
 * showing a superseded mode after reads start failing.
 */
export const deriveTradingModeDisplay = (
  input: Readonly<LiveSafetyQueryInput<LiveTradingModeReadResult>>,
  now: number
): TradingModeDisplayState => {
  if (!input.authorized) {
    return { status: 'unknown', unknownReason: 'restricted', fetchedAt: null, updatedAt: null }
  }

  if (input.error !== null && input.error !== undefined) {
    return {
      status: 'unknown',
      unknownReason: isPermissionDeniedError(input.error) ? 'restricted' : 'failed',
      fetchedAt: null,
      updatedAt: null,
    }
  }

  if (input.isPending && input.data === undefined) {
    return { status: 'unknown', unknownReason: 'loading', fetchedAt: null, updatedAt: null }
  }

  if (input.data === undefined || input.data.mode === null) {
    return { status: 'unknown', unknownReason: 'missing', fetchedAt: null, updatedAt: null }
  }

  if (isLiveSafetyFetchStale(input.dataUpdatedAt, now)) {
    return {
      status: 'unknown',
      unknownReason: 'stale',
      fetchedAt: normalizeFetchedAt(input.dataUpdatedAt),
      updatedAt: null,
    }
  }

  return {
    status: input.data.mode,
    unknownReason: null,
    fetchedAt: input.dataUpdatedAt,
    updatedAt: input.data.updatedAt,
  }
}

/**
 * Derive the fail-closed display state for the durable live halt latch.
 *
 * Independent of ``live_trading_mode``: a released latch alone never establishes
 * that live trading is enabled, and any missing, restricted, failed, loading, or
 * stale read displays as ``unknown``.
 */
export const deriveHaltLatchDisplay = (
  input: Readonly<LiveSafetyQueryInput<LiveHaltSweepReport>>,
  now: number
): HaltLatchDisplayState => {
  if (!input.authorized) {
    return { status: 'unknown', unknownReason: 'restricted', fetchedAt: null, report: null }
  }

  if (input.error !== null && input.error !== undefined) {
    return {
      status: 'unknown',
      unknownReason: isPermissionDeniedError(input.error) ? 'restricted' : 'failed',
      fetchedAt: null,
      report: null,
    }
  }

  if (input.isPending && input.data === undefined) {
    return { status: 'unknown', unknownReason: 'loading', fetchedAt: null, report: null }
  }

  if (input.data === undefined) {
    return { status: 'unknown', unknownReason: 'missing', fetchedAt: null, report: null }
  }

  if (isLiveSafetyFetchStale(input.dataUpdatedAt, now)) {
    return {
      status: 'unknown',
      unknownReason: 'stale',
      fetchedAt: normalizeFetchedAt(input.dataUpdatedAt),
      report: null,
    }
  }

  return {
    status: input.data.state.latched ? 'latched' : 'released',
    unknownReason: null,
    fetchedAt: input.dataUpdatedAt,
    report: input.data,
  }
}

/**
 * Summarize unresolved working live order cancel outcomes from a sweep report.
 */
export const summarizeHaltCancels = (report: Readonly<LiveHaltSweepReport>): HaltCancelSummary => {
  let pendingCount = 0
  let failedCount = 0

  for (const item of report.results) {
    if (item.outcome === 'failed' || item.outcome === 'unrequested') {
      failedCount += 1
    } else {
      pendingCount += 1
    }
  }

  return {
    total: report.results.length,
    pendingCount,
    failedCount,
  }
}

const AI_PRINCIPAL_ROLES: ReadonlySet<UserProfile['role']> = new Set([
  'ai_researcher',
  'ai_reviewer',
  'ai_delegate',
])

/**
 * Determine whether the active authenticated principal is an active human
 * holding the backend ``stop:live_trading`` permission.
 */
export const canStopLiveTrading = (
  isAuthenticated: boolean,
  user: Readonly<UserProfile> | null
): boolean =>
  isAuthenticated &&
  user !== null &&
  user.is_active &&
  (user.delegate_public_id === undefined || user.delegate_public_id === null) &&
  !AI_PRINCIPAL_ROLES.has(user.role) &&
  user.effective_permissions.includes(Permission.STOP_LIVE_TRADING)

export type StopLiveTradingErrorKind = 'denied' | 'invalid_reason' | 'unknown_outcome'

/**
 * Classify a failed ``POST /api/live-halt/stop`` attempt fail-closed.
 *
 * Explicit 401/403 and 422 responses confirm rejection before commit; every
 * other error (503, 5xx, timeout, network drop, malformed body) is treated as
 * an unknown outcome until ``GET /api/live-halt/status`` confirms the latch.
 */
export const classifyStopLiveTradingError = (error: unknown): StopLiveTradingErrorKind => {
  if (error instanceof APIError) {
    if (error.status === 401 || error.status === 403) {
      return 'denied'
    }

    if (error.status === 422) {
      return 'invalid_reason'
    }
  }

  return 'unknown_outcome'
}
