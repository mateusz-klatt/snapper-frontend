import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  createAiResearcher,
  deactivateAiResearcher,
  getAiResearcher,
  listAiResearchers,
} from '../../lib/api/ai-researchers'
import { useAuth } from '../../stores/auth'
import { Permission } from '../../types/permissions.generated'
import { queryKeys } from './keys'

export const useAiResearchers = () => {
  const { isAuthenticated, hasPermission } = useAuth()

  return useQuery({
    queryKey: queryKeys.aiResearchers(),
    queryFn: listAiResearchers,
    enabled: isAuthenticated && hasPermission(Permission.READ_AI_INTEGRATION),
    throwOnError: false,
  })
}

export const useAiResearcher = (publicId: string) => {
  const { isAuthenticated, hasPermission } = useAuth()

  return useQuery({
    queryKey: queryKeys.aiResearcher(publicId),
    queryFn: () => getAiResearcher(publicId),
    enabled: isAuthenticated && hasPermission(Permission.READ_AI_INTEGRATION),
    throwOnError: false,
  })
}

export const useCreateAiResearcher = () => {
  const queryClient = useQueryClient()
  const { hasPermission } = useAuth()

  return useMutation({
    mutationFn: (body: Parameters<typeof createAiResearcher>[0]) => {
      if (!hasPermission(Permission.MANAGE_AI_INTEGRATION)) {
        throw new Error(Permission.MANAGE_AI_INTEGRATION)
      }

      return createAiResearcher(body)
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.aiResearchers(), exact: true })
    },
    gcTime: 0,
  })
}

export const useDeactivateAiResearcher = () => {
  const queryClient = useQueryClient()
  const { hasPermission } = useAuth()

  return useMutation({
    mutationFn: (publicId: string) => {
      if (!hasPermission(Permission.MANAGE_AI_INTEGRATION)) {
        throw new Error(Permission.MANAGE_AI_INTEGRATION)
      }

      return deactivateAiResearcher(publicId)
    },
    onSuccess: (response, publicId) => {
      queryClient.setQueryData(queryKeys.aiResearcher(publicId), response)
      void queryClient.invalidateQueries({ queryKey: queryKeys.aiResearchers(), exact: true })
    },
  })
}
