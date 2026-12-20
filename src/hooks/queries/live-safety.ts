import { useQuery } from '@tanstack/react-query'
import { getLiveHaltStatus, getLiveTradingMode } from '../../lib/api/live-safety'
import { useLiveHaltFenceStore, useLiveTradingModeFenceStore } from '../../lib/liveSafetyFence'
import { LIVE_SAFETY_POLL_INTERVAL_MS } from '../../lib/liveSafetyTruth'
import { useAuth } from '../../stores/auth'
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

/**
 * Poll the account-wide durable live halt latch status when the active principal
 * holds ``stop:live_trading`` permission.
 */
export const useLiveHaltStatus = () => {
  const { isAuthenticated, user } = useAuth()
  const queryEpoch = useLiveHaltFenceStore(s => s.queryEpoch)
  const authorized =
    isAuthenticated &&
    hasEffectivePermission(user?.effective_permissions, Permission.STOP_LIVE_TRADING)

  const query = useQuery({
    queryKey: queryKeys.liveHaltStatusForEpoch(queryEpoch),
    queryFn: ({ signal }) => getLiveHaltStatus(signal),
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
