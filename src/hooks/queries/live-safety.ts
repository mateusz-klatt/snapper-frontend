import { useRef } from 'react'
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import {
  OfflineLiveStopError,
  getLiveHaltStatus,
  getLiveTradingMode,
  isBrowserOffline,
  releaseLiveStop,
  stopLiveTrading,
  type LiveStopRelease,
} from '../../lib/api/live-safety'
import {
  fenceLiveHaltReads,
  fenceLiveTradingModeReads,
  useLiveHaltFenceStore,
  useLiveTradingModeFenceStore,
} from '../../lib/liveSafetyFence'
import {
  LIVE_SAFETY_POLL_INTERVAL_MS,
  LIVE_SAFETY_UNCONFIRMED_POLL_INTERVAL_MS,
  LIVE_SAFETY_UNCONFIRMED_POLL_WINDOW_MS,
} from '../../lib/liveSafetyTruth'
import { useAuth } from '../../stores/auth'
import type { LiveHaltState, LiveHaltSweepReport } from '../../types/api'
import { Permission } from '../../types/permissions.generated'
import { queryKeys } from './keys'

const hasEffectivePermission = (
  permissions: readonly Permission[] | undefined,
  permission: Permission
): boolean => permissions?.includes(permission) === true

/**
 * Poll the global ``live_trading_mode`` risk setting when the active principal
 * holds settings read or configuration permission.
 */
export const useLiveTradingMode = () => {
  const { isAuthenticated, user } = useAuth()
  const queryEpoch = useLiveTradingModeFenceStore(s => s.queryEpoch)
  const permissions = user?.effective_permissions
  const authorized =
    isAuthenticated &&
    (hasEffectivePermission(permissions, Permission.READ_SYSTEM_SETTINGS) ||
      hasEffectivePermission(permissions, Permission.CONFIGURE_SYSTEM))

  const query = useQuery({
    queryKey: queryKeys.liveTradingModeForEpoch(queryEpoch),
    queryFn: ({ signal }) => getLiveTradingMode(signal),
    enabled: authorized,
    networkMode: 'always',
    refetchInterval: authorized ? LIVE_SAFETY_POLL_INTERVAL_MS : false,
    retry: false,
    throwOnError: false,
  })

  return {
    ...query,
    authorized,
  }
}

const isUnconfirmedLatchedReport = (report: Readonly<LiveHaltSweepReport> | undefined): boolean =>
  Boolean(report?.state.latched && report.protection.protective_cancels_state !== 'known')

/**
 * Resolve the polling cadence for ``GET /api/live-halt/status``.
 *
 * When a stop is latched and protective cancel outcomes are still unconfirmed
 * (``pending`` or ``unknown``), re-poll quickly for up to 5 minutes of a
 * continuous unconfirmed streak so a transient interactive sub-read timeout
 * recovers in seconds without leaving an open browser polling every 3 s
 * indefinitely.
 */
export const resolveLiveHaltPollInterval = (
  authorized: boolean,
  report: Readonly<LiveHaltSweepReport> | undefined,
  unconfirmedSinceMs: number | null,
  nowMs: number
): number | false => {
  if (!authorized) {
    return false
  }

  if (
    isUnconfirmedLatchedReport(report) &&
    unconfirmedSinceMs !== null &&
    nowMs - unconfirmedSinceMs < LIVE_SAFETY_UNCONFIRMED_POLL_WINDOW_MS
  ) {
    return LIVE_SAFETY_UNCONFIRMED_POLL_INTERVAL_MS
  }

  return LIVE_SAFETY_POLL_INTERVAL_MS
}

/**
 * Poll the account-wide durable live halt latch status when the active principal
 * holds ``stop:live_trading`` permission.
 */
export const useLiveHaltStatus = () => {
  const { isAuthenticated, user } = useAuth()
  const queryEpoch = useLiveHaltFenceStore(s => s.queryEpoch)
  const unconfirmedSinceRef = useRef<number | null>(null)
  const authorized =
    isAuthenticated &&
    hasEffectivePermission(user?.effective_permissions, Permission.STOP_LIVE_TRADING)

  const query = useQuery({
    queryKey: queryKeys.liveHaltStatusForEpoch(queryEpoch),
    queryFn: ({ signal }) => getLiveHaltStatus(signal),
    enabled: authorized,
    networkMode: 'always',
    refetchInterval: queryState => {
      const report = queryState.state.data?.report
      const nowMs = Date.now()

      if (authorized && isUnconfirmedLatchedReport(report)) {
        unconfirmedSinceRef.current ??= nowMs
      } else {
        unconfirmedSinceRef.current = null
      }

      return resolveLiveHaltPollInterval(authorized, report, unconfirmedSinceRef.current, nowMs)
    },
    retry: false,
    throwOnError: false,
  })

  return {
    ...query,
    authorized,
  }
}

/**
 * Send one change of the stop and fence every older read of it.
 *
 * Refuses while offline, before the fence moves. Advances the live-halt epoch
 * fence before sending (demoting any pre-attempt snapshot to ``unknown`` and
 * cancelling in-flight reads) and advances+refetches after settlement so a
 * fresh post-event ``GET /api/live-halt/status`` confirms durable state on both
 * success and failure.
 */
const sendFenced = async <T>(queryClient: QueryClient, send: () => Promise<T>): Promise<T> => {
  if (isBrowserOffline()) {
    throw new OfflineLiveStopError()
  }

  fenceLiveHaltReads(queryClient, { refetch: false })

  try {
    return await send()
  } finally {
    fenceLiveHaltReads(queryClient, { refetch: true })
  }
}

/**
 * Trigger ``POST /api/live-halt/stop`` with strict fail-closed fencing.
 *
 * Uses ``networkMode: 'always'`` and ``retry: false`` so offline clicks fail
 * immediately without queueing a deferred replay on reconnect.
 */
export const useStopLiveTrading = () => {
  const queryClient = useQueryClient()

  return useMutation<LiveHaltSweepReport, unknown, string>({
    networkMode: 'always',
    retry: false,
    mutationFn: reason => sendFenced(queryClient, () => stopLiveTrading(reason)),
  })
}

/**
 * Trigger ``POST /api/live-halt/reset`` for one reviewed stop, fenced like the stop.
 *
 * The server also checks ``live_trading_mode``, so every answer makes the screen read
 * the mode again.
 */
export const useReleaseLiveStop = () => {
  const queryClient = useQueryClient()

  return useMutation<LiveHaltState, unknown, LiveStopRelease>({
    networkMode: 'always',
    retry: false,
    mutationFn: release =>
      sendFenced(queryClient, async () => {
        try {
          return await releaseLiveStop(release)
        } finally {
          fenceLiveTradingModeReads(queryClient, { refetch: true })
        }
      }),
  })
}
