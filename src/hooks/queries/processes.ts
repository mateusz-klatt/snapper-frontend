import React from 'react'
import {
  useQuery,
  useMutation,
  useMutationState,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query'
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
import { liveGuardMessageKey } from '../../lib/api/liveGuard'
import { noop } from '../../lib/noop'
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

function invalidateProcessConfiguration(queryClient: QueryClient): void {
  void queryClient.invalidateQueries({ queryKey: queryKeys.configuredProcessesAll })
  void queryClient.invalidateQueries({ queryKey: queryKeys.processSummaryAll })
  void queryClient.invalidateQueries({ queryKey: queryKeys.strategiesAll })
}

function invalidateProcessLists(queryClient: QueryClient): void {
  invalidateProcessConfiguration(queryClient)
  void queryClient.invalidateQueries({ queryKey: queryKeys.availableProcesses })
  void queryClient.invalidateQueries({ queryKey: queryKeys.processRunsAll })
}

function invalidateProcessLifecycle(queryClient: QueryClient, variables: { name: string }): void {
  void queryClient.invalidateQueries({ queryKey: queryKeys.processStatus })
  void queryClient.invalidateQueries({ queryKey: queryKeys.processRuntimeForName(variables.name) })
  invalidateProcessLists(queryClient)
}

const localProcessKey = (action: 'start' | 'stop') => ['process', action]

/**
 * Names of the processes whose own start or stop still waits for an answer.
 *
 * The pending state of a mutation describes only its latest request. It would
 * free the buttons of one process as soon as another one is started or stopped.
 */
export const usePendingProcessNames = (action: 'start' | 'stop'): string[] =>
  useMutationState({
    filters: { mutationKey: localProcessKey(action), status: 'pending' },
    select: ({ state }) => (state.variables as { name: string }).name,
  })

export const useStartProcessByName = () => {
  const queryClient = useQueryClient()

  return useMutation({
    mutationKey: localProcessKey('start'),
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
    onSuccess: (_data, variables) => invalidateProcessLifecycle(queryClient, variables),
  })
}

const retryUnlessGuarded = (failureCount: number, error: Error): boolean =>
  failureCount < 2 && liveGuardMessageKey(error) === null

interface StopProcessVariables {
  name: string
  overrideLiveGuard?: boolean | undefined
}

interface StopProcessCallbacks {
  onSuccess?: () => void
  onError?: (error: Error) => void
}

/**
 * Stop a process of this coordinator.
 *
 * `mutate` answers every request. TanStack Query's own version forgets the
 * callbacks of a request as soon as the next one starts, which would hide a
 * refused stop.
 */
export const useStopProcessByName = () => {
  const queryClient = useQueryClient()

  const mutation = useMutation({
    mutationKey: localProcessKey('stop'),
    mutationFn: ({ name, overrideLiveGuard }: StopProcessVariables) =>
      stopProcessByName(name, overrideLiveGuard),
    retry: retryUnlessGuarded,
    retryDelay: attemptIndex => Math.min(1000 * 2 ** attemptIndex, 30000),
    onSuccess: (_data, variables) => invalidateProcessLifecycle(queryClient, variables),
  })
  const { mutateAsync } = mutation
  const mutate = React.useCallback(
    (variables: StopProcessVariables, { onSuccess, onError }: StopProcessCallbacks = {}): void => {
      void mutateAsync(variables).then(onSuccess, onError ?? noop)
    },
    [mutateAsync]
  )

  return { ...mutation, mutate }
}

export const usePatchProcessDesiredState = () => {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({
      name,
      body,
      overrideLiveGuard,
    }: {
      name: string
      body: ProcessDesiredStateBody
      overrideLiveGuard?: boolean | undefined
    }) => patchProcessDesiredState(name, body, overrideLiveGuard),
    retry: retryUnlessGuarded,
    retryDelay: attemptIndex => Math.min(1000 * 2 ** attemptIndex, 30000),
    onSuccess: (_data, variables) => invalidateProcessLifecycle(queryClient, variables),
  })
}

export const useUpdateProcessConfig = (options?: { retry: false }) => {
  const queryClient = useQueryClient()
  const retry = options?.retry ?? 2

  return useMutation({
    mutationFn: ({ name, body }: { name: string; body: ProcessConfigScopeBody }) =>
      retry === false
        ? updateProcessConfig(name, body, { skipRetry: true })
        : updateProcessConfig(name, body),
    retry,
    retryDelay: attemptIndex => Math.min(1000 * 2 ** attemptIndex, 30000),
    ...(retry === false && { networkMode: 'always' as const }),
    onSuccess: (_data, variables) => {
      invalidateProcessConfiguration(queryClient)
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

export const useProcessSchema = (
  name: string,
  options?: { enabled?: boolean; refetchOnMount?: 'always' }
) => {
  return useQuery<ProcessSchemaResponse>({
    queryKey: queryKeys.processSchema(name),
    queryFn: () => getProcessSchema(name),
    enabled: options?.enabled ?? true,
    refetchOnMount: options?.refetchOnMount ?? true,
    staleTime: 5 * 60 * 1000,
  })
}

export const useCreateProcessConfig = () => {
  const queryClient = useQueryClient()

  return useMutation<ProcessCreateResponse, Error, ProcessCreateBody>({
    mutationFn: body => createProcessConfig(body),
    onSuccess: () => invalidateProcessLists(queryClient),
  })
}
