import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  getStrategies,
  getStrategyVisibility,
  setStrategyVisibility,
} from '../../lib/api/strategies'
import { useAppStore } from '../../stores/app'
import type { StrategyListResponse, StrategyVisibilityResponse } from '../../types/api'
import { queryKeys } from './keys'

export const useStrategies = () => {
  const asOf = useAppStore(s => s.asOf)

  return useQuery<StrategyListResponse>({
    queryKey: queryKeys.strategies(asOf),
    queryFn: () => getStrategies(),
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })
}

export const useStrategyVisibility = () => {
  return useQuery<StrategyVisibilityResponse>({
    queryKey: queryKeys.strategyVisibility,
    queryFn: () => getStrategyVisibility(),
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })
}

export const useSetStrategyVisibility = () => {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (showBuiltin: boolean) => setStrategyVisibility({ show_builtin: showBuiltin }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.strategyVisibility })
      void queryClient.invalidateQueries({ queryKey: queryKeys.strategiesAll })
      void queryClient.invalidateQueries({ queryKey: queryKeys.availableProcesses })
      void queryClient.invalidateQueries({ queryKey: queryKeys.settingsAll })
    },
  })
}
