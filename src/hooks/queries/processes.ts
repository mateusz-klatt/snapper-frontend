import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  getProcessSchema,
  createProcessConfig,
  getConfiguredProcesses,
  getProcessSummary,
  getAvailableProcesses,
  getProcessRuns,
  startProcessByName,
  stopProcessByName,
  patchProcessDesiredState,
  updateProcessConfig,
} from '../../lib/api/processes'
import { useAppStore } from '../../stores/app'
import type {
  ConfiguredProcessesResponse,
  ProcessSummaryResponse,
  AvailableProcessesResponse,
  ProcessRunsResponse,
  ProcessSchemaResponse,
  ProcessCreateBody,
  ProcessCreateResponse,
  ProcessDesiredStateBody,
  ProcessConfigScopeBody,
} from '../../types/api'
import { queryKeys } from './keys'

export const useStartProcessByName = () => {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({
      name,
      mode,
      parameters,
    }: {
      name: string
      mode?: 'thread' | 'process' | undefined
      parameters?: Record<string, unknown> | undefined
    }) =>
      startProcessByName(name, {
        ...(mode === undefined ? {} : { mode }),
        ...(parameters === undefined ? {} : { parameters }),
      }),
    retry: 2,
    retryDelay: attemptIndex => Math.min(1000 * 2 ** attemptIndex, 30000),
    onSuccess: (_data, variables) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.processStatus })
      void queryClient.invalidateQueries({
        queryKey: queryKeys.processRuntimeForName(variables.name),
      })
      void queryClient.invalidateQueries({ queryKey: queryKeys.configuredProcessesAll })
      void queryClient.invalidateQueries({ queryKey: queryKeys.processSummaryAll })
      void queryClient.invalidateQueries({ queryKey: queryKeys.strategiesAll })
      void queryClient.invalidateQueries({ queryKey: queryKeys.availableProcesses })
      void queryClient.invalidateQueries({ queryKey: queryKeys.processRunsAll })
    },
  })
}

export const useStopProcessByName = () => {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ name }: { name: string }) => stopProcessByName(name),
    retry: 2,
    retryDelay: attemptIndex => Math.min(1000 * 2 ** attemptIndex, 30000),
    onSuccess: (_data, variables) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.processStatus })
      void queryClient.invalidateQueries({
        queryKey: queryKeys.processRuntimeForName(variables.name),
      })
      void queryClient.invalidateQueries({ queryKey: queryKeys.configuredProcessesAll })
      void queryClient.invalidateQueries({ queryKey: queryKeys.processSummaryAll })
      void queryClient.invalidateQueries({ queryKey: queryKeys.strategiesAll })
      void queryClient.invalidateQueries({ queryKey: queryKeys.availableProcesses })
      void queryClient.invalidateQueries({ queryKey: queryKeys.processRunsAll })
    },
  })
}

export const usePatchProcessDesiredState = () => {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ name, body }: { name: string; body: ProcessDesiredStateBody }) =>
      patchProcessDesiredState(name, body),
    retry: 2,
    retryDelay: attemptIndex => Math.min(1000 * 2 ** attemptIndex, 30000),
    onSuccess: (_data, variables) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.processStatus })
      void queryClient.invalidateQueries({
        queryKey: queryKeys.processRuntimeForName(variables.name),
      })
      void queryClient.invalidateQueries({ queryKey: queryKeys.configuredProcessesAll })
      void queryClient.invalidateQueries({ queryKey: queryKeys.processSummaryAll })
      void queryClient.invalidateQueries({ queryKey: queryKeys.strategiesAll })
      void queryClient.invalidateQueries({ queryKey: queryKeys.availableProcesses })
      void queryClient.invalidateQueries({ queryKey: queryKeys.processRunsAll })
    },
  })
}

export const useUpdateProcessConfig = () => {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ name, body }: { name: string; body: ProcessConfigScopeBody }) =>
      updateProcessConfig(name, body),
    retry: 2,
    retryDelay: attemptIndex => Math.min(1000 * 2 ** attemptIndex, 30000),
    onSuccess: (_data, variables) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.configuredProcessesAll })
      void queryClient.invalidateQueries({ queryKey: queryKeys.processSummaryAll })
      void queryClient.invalidateQueries({ queryKey: queryKeys.strategiesAll })
      void queryClient.invalidateQueries({
        queryKey: queryKeys.processRuntimeForName(variables.name),
      })
    },
  })
}

export const useConfiguredProcesses = () => {
  const asOf = useAppStore(s => s.asOf)

  return useQuery<ConfiguredProcessesResponse>({
    queryKey: queryKeys.configuredProcesses(asOf),
    queryFn: () => getConfiguredProcesses(),
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })
}

export const useProcessSummary = () => {
  const asOf = useAppStore(s => s.asOf)

  return useQuery<ProcessSummaryResponse>({
    queryKey: queryKeys.processSummary(asOf),
    queryFn: () => getProcessSummary(),
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })
}

export const useAvailableProcesses = () => {
  return useQuery<AvailableProcessesResponse>({
    queryKey: queryKeys.availableProcesses,
    queryFn: () => getAvailableProcesses(),
    staleTime: 5 * 60 * 1000,
  })
}

export const useProcessRuns = (options?: {
  name?: string | undefined
  limit?: number | undefined
  enabled?: boolean
}) => {
  const asOf = useAppStore(s => s.asOf)

  return useQuery<ProcessRunsResponse>({
    queryKey: queryKeys.processRuns(options?.name, options?.limit, asOf),
    queryFn: () =>
      getProcessRuns({
        ...(options?.name === undefined ? {} : { name: options.name }),
        ...(options?.limit === undefined ? {} : { limit: options.limit }),
      }),
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    enabled: options?.enabled ?? true,
  })
}

export const useProcessSchema = (name: string, options?: { enabled?: boolean }) => {
  return useQuery<ProcessSchemaResponse>({
    queryKey: queryKeys.processSchema(name),
    queryFn: () => getProcessSchema(name),
    enabled: options?.enabled ?? true,
    staleTime: 5 * 60 * 1000,
  })
}

export const useCreateProcessConfig = () => {
  const queryClient = useQueryClient()

  return useMutation<ProcessCreateResponse, Error, ProcessCreateBody>({
    mutationFn: body => createProcessConfig(body),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.configuredProcessesAll })
      void queryClient.invalidateQueries({ queryKey: queryKeys.processSummaryAll })
      void queryClient.invalidateQueries({ queryKey: queryKeys.strategiesAll })
      void queryClient.invalidateQueries({ queryKey: queryKeys.availableProcesses })
      void queryClient.invalidateQueries({ queryKey: queryKeys.processRunsAll })
    },
  })
}
