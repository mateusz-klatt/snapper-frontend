import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { getLiveHaltStatus, getLiveTradingMode, stopLiveTrading } from '../../lib/api/live-safety'
import { LIVE_SAFETY_POLL_INTERVAL_MS } from '../../lib/liveSafetyTruth'
import { useAuth } from '../../stores/auth'
import type { LiveHaltSweepReport } from '../../types/api'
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
  const permissions = user?.effective_permissions
  const authorized =
    isAuthenticated &&
    (hasEffectivePermission(permissions, Permission.READ_SYSTEM_SETTINGS) ||
      hasEffectivePermission(permissions, Permission.CONFIGURE_SYSTEM))

  const query = useQuery({
    queryKey: queryKeys.liveTradingMode,
    queryFn: getLiveTradingMode,
    enabled: authorized,
    refetchInterval: authorized ? LIVE_SAFETY_POLL_INTERVAL_MS : false,
    retry: false,
    throwOnError: false,
  })

  return {
    ...query,
    authorized,
  }
}

/**
 * Poll the account-wide durable live halt latch status when the active principal
 * holds ``stop:live_trading`` permission.
 */
export const useLiveHaltStatus = () => {
  const { isAuthenticated, user } = useAuth()
  const authorized =
    isAuthenticated &&
    hasEffectivePermission(user?.effective_permissions, Permission.STOP_LIVE_TRADING)

  const query = useQuery({
    queryKey: queryKeys.liveHaltStatus,
    queryFn: getLiveHaltStatus,
    enabled: authorized,
    refetchInterval: authorized ? LIVE_SAFETY_POLL_INTERVAL_MS : false,
    retry: false,
    throwOnError: false,
  })

  return {
    ...query,
    authorized,
  }
}

/**
 * Trigger ``POST /api/live-halt/stop`` and always refresh ``GET /api/live-halt/status``
 * when the request settles (whether confirmed or lost/failed).
 */
export const useStopLiveTrading = () => {
  const queryClient = useQueryClient()

  return useMutation<LiveHaltSweepReport, unknown, string>({
    mutationFn: reason => stopLiveTrading(reason),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.liveHaltStatus })
    },
  })
}
