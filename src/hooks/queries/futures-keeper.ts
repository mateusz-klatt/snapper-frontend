import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useIsReadOnly } from '../useIsReadOnly'
import {
  getFuturesKeeperLiveRequest,
  getFuturesKeeperOwnerState,
  isTerminalFuturesKeeperStatus,
  submitFuturesKeeperLiveClose,
  submitFuturesKeeperLiveOpen,
} from '../../lib/api/futures-keeper'
import { canOperateFuturesKeeperLive } from '../../lib/liveSafetyTruth'
import { useAuth } from '../../stores/auth'
import type {
  FuturesKeeperLiveCloseBody,
  FuturesKeeperLiveOpenBody,
  FuturesKeeperRequestReceiptResponse,
} from '../../types/api'
import { queryKeys } from './keys'

/**
 * Fast polling cadence while any durable live manual request is non-terminal.
 */
export const FUTURES_KEEPER_ACTIVE_POLL_MS = 3_000

/**
 * Background refresh cadence for owner readiness when no live manual request
 * is currently in progress.
 */
export const FUTURES_KEEPER_IDLE_POLL_MS = 30_000

/**
 * Poll owner readiness, verified account binding, contract sizing previews,
 * and active live requests exclusively for active human owners outside time
 * travel.
 */
export const useFuturesKeeperOwnerState = (walletPublicId?: string | null) => {
  const { isAuthenticated, user } = useAuth()
  const readOnly = useIsReadOnly()
  const authorized = !readOnly && canOperateFuturesKeeperLive(isAuthenticated, user)

  const query = useQuery({
    queryKey: [...queryKeys.futuresKeeperOwnerState(walletPublicId), user?.public_id ?? null],
    queryFn: ({ signal }) => getFuturesKeeperOwnerState(walletPublicId, signal),
    enabled: authorized,
    networkMode: 'always',
    retry: false,
    throwOnError: false,
    refetchInterval: queryState => {
      if (!authorized) {
        return false
      }

      const activeCount = queryState.state.data?.active_requests.length ?? 0

      return activeCount > 0 ? FUTURES_KEEPER_ACTIVE_POLL_MS : FUTURES_KEEPER_IDLE_POLL_MS
    },
  })

  return {
    ...query,
    authorized,
  }
}

/**
 * Poll one durable live manual request handle until it reaches a terminal
 * status (``closed``, ``expired``, or ``refused``).
 */
export const useFuturesKeeperLiveRequest = (requestPublicId: string | null) => {
  const { isAuthenticated, user } = useAuth()
  const readOnly = useIsReadOnly()
  const authorized =
    !readOnly && canOperateFuturesKeeperLive(isAuthenticated, user) && requestPublicId !== null

  const query = useQuery({
    queryKey: [...queryKeys.futuresKeeperRequest(requestPublicId), user?.public_id ?? null],
    queryFn: ({ signal }) => getFuturesKeeperLiveRequest(requestPublicId as string, signal),
    enabled: authorized,
    networkMode: 'always',
    retry: false,
    throwOnError: false,
    refetchInterval: queryState => {
      if (!authorized) {
        return false
      }

      const status = queryState.state.data?.request.status

      if (status !== undefined && isTerminalFuturesKeeperStatus(status)) {
        return false
      }

      return FUTURES_KEEPER_ACTIVE_POLL_MS
    },
  })

  return {
    ...query,
    authorized,
  }
}

/**
 * Submit one owner-confirmed live manual open request without automatic retry
 * and refresh owner state on settlement (both accepted and uncertain/refused).
 */
export const useSubmitFuturesKeeperLiveOpen = () => {
  const queryClient = useQueryClient()

  return useMutation<FuturesKeeperRequestReceiptResponse, unknown, FuturesKeeperLiveOpenBody>({
    networkMode: 'always',
    retry: false,
    mutationFn: body => submitFuturesKeeperLiveOpen(body),
    onSettled: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.futuresKeeperOwnerStateAll })
    },
  })
}

/**
 * Submit one owner-confirmed scoped reduce-only close request without
 * automatic retry and refresh owner state on settlement.
 */
export const useSubmitFuturesKeeperLiveClose = () => {
  const queryClient = useQueryClient()

  return useMutation<FuturesKeeperRequestReceiptResponse, unknown, FuturesKeeperLiveCloseBody>({
    networkMode: 'always',
    retry: false,
    mutationFn: body => submitFuturesKeeperLiveClose(body),
    onSettled: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.futuresKeeperOwnerStateAll })
    },
  })
}
