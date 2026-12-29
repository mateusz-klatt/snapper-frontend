import { APIError } from './api/error'
import {
  OfflineLiveStopError,
  type LiveHaltStatusReadResult,
  type LiveTradingModeReadResult,
  type LiveTradingModeValue,
} from './api/live-safety'
import type { LiveHaltSweepReport, UserProfile } from '../types/api'
import { Permission } from '../types/permissions.generated'

/**
 * Safety-net polling cadence for account-wide trading mode and halt latch reads.
 */
export const LIVE_SAFETY_POLL_INTERVAL_MS = 30_000

/**
 * Faster polling cadence while a live halt is latched and protective cancel
 * outcomes are still ``pending`` or ``unknown``, so transient interactive
 * timeout fallbacks resolve within seconds instead of waiting 30 s.
 */
export const LIVE_SAFETY_UNCONFIRMED_POLL_INTERVAL_MS = 3_000

/**
 * Maximum duration of a continuous unconfirmed latched streak during which
 * ``useLiveHaltStatus`` uses the fast 3 s cadence, so an open browser never
 * polls every 3 s indefinitely if an outcome stays unconfirmed.
 */
export const LIVE_SAFETY_UNCONFIRMED_POLL_WINDOW_MS = 5 * 60 * 1_000

/**
 * Maximum age of a successful read (measured from read-start time) before
 * client wall-clock time demotes it to ``unknown`` (stale). Set to three missed
 * polls so transient hiccups do not flap the indicator while prolonged delays
 * or disconnection fail closed.
 */
export const LIVE_SAFETY_STALENESS_MS = 90_000

/**
 * Wall-clock tick cadence for client-side freshness checks.
 */
export const LIVE_SAFETY_CLOCK_TICK_MS = 1_000

/**
 * Sub-tick tolerance for future-timestamp checks because ``useNow`` ticks once
 * per second while requests capture ``readStartedAt`` immediately on send.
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
  readonly isFetching: boolean
  readonly data: T | undefined
  readonly error: unknown
}

export interface HaltCancelSummary {
  readonly total: number
  readonly pendingCount: number
  readonly failedCount: number
}

export type HaltProtectionWarningKind = 'unconfirmed' | 'cancelled_with_open_positions' | null

const isPermissionDeniedError = (error: unknown): boolean =>
  error instanceof APIError && (error.status === 401 || error.status === 403)

const normalizeFetchedAt = (readStartedAt: number): number | null =>
  Number.isFinite(readStartedAt) && readStartedAt > 0 ? readStartedAt : null

/**
 * Determine whether a previously fetched safety snapshot has expired or carries
 * an implausible clock value relative to ``now`` using its read-start timestamp.
 */
export const isLiveSafetyFetchStale = (readStartedAt: number, now: number): boolean =>
  !Number.isFinite(now) ||
  !Number.isFinite(readStartedAt) ||
  readStartedAt <= 0 ||
  readStartedAt > now + LIVE_SAFETY_CLOCK_SKEW_TOLERANCE_MS ||
  now - readStartedAt > LIVE_SAFETY_STALENESS_MS

/**
 * Derive the fail-closed display state for the global ``live_trading_mode`` setting.
 *
 * Any snapshot predating ``minEpoch`` (from a ``live_trading_mode`` write or
 * delete), or any missing, restricted, failed, loading, or stale read (aged
 * from read-start time) collapses to ``unknown`` until a fresh post-write read
 * completes.
 */
export const deriveTradingModeDisplay = (
  input: Readonly<LiveSafetyQueryInput<LiveTradingModeReadResult>>,
  now: number,
  minEpoch: number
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

  if (input.data.epoch < minEpoch) {
    return {
      status: 'unknown',
      unknownReason: input.isFetching ? 'loading' : 'stale',
      fetchedAt: null,
      updatedAt: null,
    }
  }

  if (isLiveSafetyFetchStale(input.data.readStartedAt, now)) {
    return {
      status: 'unknown',
      unknownReason: 'stale',
      fetchedAt: normalizeFetchedAt(input.data.readStartedAt),
      updatedAt: null,
    }
  }

  return {
    status: input.data.mode,
    unknownReason: null,
    fetchedAt: input.data.readStartedAt,
    updatedAt: input.data.updatedAt,
  }
}

/**
 * Derive the fail-closed display state for the durable live halt latch.
 *
 * Independent of ``live_trading_mode``: a released latch alone never establishes
 * that live trading is enabled. Any snapshot predating ``minEpoch`` (from a
 * ``live_halt_latched`` alert or stop attempt), or any missing, restricted,
 * failed, loading, or stale read (aged from read-start time) displays as
 * ``unknown`` until a fresh post-event read completes.
 */
export const deriveHaltLatchDisplay = (
  input: Readonly<LiveSafetyQueryInput<LiveHaltStatusReadResult>>,
  now: number,
  minEpoch: number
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

  if (input.data.epoch < minEpoch) {
    return {
      status: 'unknown',
      unknownReason: input.isFetching ? 'loading' : 'stale',
      fetchedAt: null,
      report: null,
    }
  }

  if (isLiveSafetyFetchStale(input.data.readStartedAt, now)) {
    return {
      status: 'unknown',
      unknownReason: 'stale',
      fetchedAt: normalizeFetchedAt(input.data.readStartedAt),
      report: null,
    }
  }

  return {
    status: input.data.report.state.latched ? 'latched' : 'released',
    unknownReason: null,
    fetchedAt: input.data.readStartedAt,
    report: input.data.report,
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

/**
 * Evaluate whether a sweep report requires a protective-order warning.
 *
 * Alerts both when protective cancel state is not yet ``known`` and when
 * ``known`` reports confirmed protective cancellations alongside open positions.
 */
export const deriveHaltProtectionWarning = (
  report: Readonly<LiveHaltSweepReport>
): HaltProtectionWarningKind => {
  if (report.protection.protective_cancels_state !== 'known') {
    return 'unconfirmed'
  }

  const cancelledCount = report.protection.cancelled_protective_orders?.length ?? 0
  const openPositionCount = report.protection.open_positions?.length ?? 0

  if (cancelledCount > 0 && openPositionCount > 0) {
    return 'cancelled_with_open_positions'
  }

  return null
}

const AI_PRINCIPAL_ROLES: ReadonlySet<UserProfile['role']> = new Set([
  'ai_researcher',
  'ai_reviewer',
  'ai_delegate',
])

const isActiveHumanWith = (
  permission: Permission,
  isAuthenticated: boolean,
  user: Readonly<UserProfile> | null
): boolean =>
  isAuthenticated &&
  user !== null &&
  user.is_active &&
  (user.delegate_public_id === undefined || user.delegate_public_id === null) &&
  !AI_PRINCIPAL_ROLES.has(user.role) &&
  user.effective_permissions.includes(permission)

/**
 * Determine whether the active authenticated principal is an active human
 * holding the backend ``stop:live_trading`` permission.
 */
export const canStopLiveTrading = (
  isAuthenticated: boolean,
  user: Readonly<UserProfile> | null
): boolean => isActiveHumanWith(Permission.STOP_LIVE_TRADING, isAuthenticated, user)

/**
 * Determine whether the active authenticated principal is an active human
 * holding the backend ``reset:live_halt`` permission, which only an
 * administrator has. A delegate acting for an administrator never qualifies.
 */
export const canReleaseLiveStop = (
  isAuthenticated: boolean,
  user: Readonly<UserProfile> | null
): boolean => isActiveHumanWith(Permission.RESET_LIVE_HALT, isAuthenticated, user)

/**
 * Determine whether the active authenticated principal is an active human
 * owner holding ``operate:futures_keeper_live``. Delegates and non-admin roles
 * never qualify.
 */
export const canOperateFuturesKeeperLive = (
  isAuthenticated: boolean,
  user: Readonly<UserProfile> | null
): boolean =>
  user?.role === 'admin' &&
  isActiveHumanWith(Permission.OPERATE_FUTURES_KEEPER_LIVE, isAuthenticated, user)

export type StopLiveTradingErrorKind = 'offline' | 'denied' | 'invalid_reason' | 'unknown_outcome'

/**
 * Classify a failed ``POST /api/live-halt/stop`` attempt fail-closed.
 *
 * Explicit offline refusal, 401/403, and 422 responses confirm no commit
 * occurred; every other error (503, 5xx, timeout, network drop, malformed body)
 * is treated as an unknown outcome until ``GET /api/live-halt/status`` confirms
 * the latch.
 */
export const classifyStopLiveTradingError = (error: unknown): StopLiveTradingErrorKind => {
  if (error instanceof OfflineLiveStopError) {
    return 'offline'
  }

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

/**
 * Every reason why a stop wasn't released, or may not have been.
 */
export type ReleaseLiveStopErrorKind =
  | Exclude<StopLiveTradingErrorKind, 'invalid_reason'>
  | 'episode_mismatch'
  | 'not_latched'
  | 'mode_not_halted'
  | 'unresolved_orders'
  | 'loss_limit_reached'
  | 'loss_sample_stale'
  | 'budget_displaced'
  | 'refused'

const RELEASE_REFUSALS: ReadonlyMap<unknown, ReleaseLiveStopErrorKind> = new Map([
  ['live_halt_episode_mismatch', 'episode_mismatch'],
  ['live_halt_not_latched', 'not_latched'],
  ['live_halt_reset_requires_halted_mode', 'mode_not_halted'],
  ['live_halt_unresolved_orders', 'unresolved_orders'],
  ['live_loss_limit_reached', 'loss_limit_reached'],
  ['live_loss_sample_stale', 'loss_sample_stale'],
  ['live_loss_budget_displaced', 'budget_displaced'],
])

const readErrorCode = (details: unknown): unknown =>
  typeof details === 'object' && details !== null && 'error_code' in details
    ? details.error_code
    : null

/**
 * Classify a failed ``POST /api/live-halt/reset`` attempt fail-closed.
 *
 * A 409 confirms that this request released nothing, and its ``error_code`` says
 * why. Everything that isn't a confirmed refusal stays an unknown outcome until
 * ``GET /api/live-halt/status`` confirms the latch, like for the stop.
 */
export const classifyReleaseLiveStopError = (error: unknown): ReleaseLiveStopErrorKind => {
  if (error instanceof APIError && error.status === 409) {
    return RELEASE_REFUSALS.get(readErrorCode(error.details)) ?? 'refused'
  }

  const kind = classifyStopLiveTradingError(error)

  return kind === 'invalid_reason' ? 'refused' : kind
}
