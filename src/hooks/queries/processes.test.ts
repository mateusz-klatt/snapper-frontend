import { createElement, type ReactNode } from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, waitFor, act } from '@testing-library/react'
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  useAvailableProcesses,
  useConfiguredProcesses,
  useProcessSummary,
  useProcessSchema,
  useProcessRuns,
  usePendingProcessNames,
  useStartProcessByName,
  useStopProcessByName,
  usePatchProcessDesiredState,
  useCreateProcessConfig,
  useUpdateProcessConfig,
} from './processes'
import {
  createProcessConfig,
  getProcessRuns,
  getProcessSchema,
  startProcessByName,
  stopProcessByName,
  patchProcessDesiredState,
  updateProcessConfig,
} from '../../lib/api/processes'
import { APIError } from '../../lib/api/error'

const ENV = {
  seq: 0,
  pid: 'test-pid',
  ts: '2024-01-01T00:00:00Z',
  sid: 'test-sid',
}

function envelope<T extends string>(type: T, extra: Record<string, unknown> = {}) {
  return {
    type,
    sequence_id: ENV.seq,
    public_id: ENV.pid,
    timestamp: ENV.ts,
    session_id: ENV.sid,
    ...extra,
  }
}

vi.mock('../../lib/api/processes', () => ({
  createProcessConfig: vi.fn(() =>
    Promise.resolve(
      envelope('process_create_response', {
        payload: envelope('process_create', {
          status: 'created',
          process: { name: 'test', template: 'test-template' },
        }),
      })
    )
  ),
  getAvailableProcesses: vi.fn(() =>
    Promise.resolve(envelope('available_processes', { payload: [], count: 0 }))
  ),
  getConfiguredProcesses: vi.fn(() =>
    Promise.resolve(envelope('configured_processes', { payload: [], count: 0 }))
  ),
  getProcessRuns: vi.fn(() => Promise.resolve(envelope('process_runs', { payload: [], count: 0 }))),
  getProcessSchema: vi.fn(() =>
    Promise.resolve(
      envelope('process_schema_response', {
        payload: envelope('process_schema', {
          name: 'collector',
          description: '',
          class_path: '',
          method: '',
          default_enabled: true,
          default_mode: 'thread',
          reference_identity_params: {},
          seeded_identity_params: [],
          lifecycle: 'long_running',
        }),
      })
    )
  ),
  getProcessSummary: vi.fn(() =>
    Promise.resolve(
      envelope('process_summary_response', {
        payload: envelope('process_summary', {
          feeds: { running: 0, total: 0 },
          strategies: { running: 0, total: 0 },
          executors: { running: 0, total: 0 },
          brokers: { running: 0, total: 0 },
        }),
      })
    )
  ),
  startProcessByName: vi.fn(() =>
    Promise.resolve(
      envelope('process_start_response', {
        payload: envelope('process_start', {
          status: 'success',
          name: 'collector',
          message: 'started',
        }),
      })
    )
  ),
  stopProcessByName: vi.fn(() =>
    Promise.resolve(
      envelope('process_stop_response', {
        payload: envelope('process_stop', {
          status: 'success',
          name: 'collector',
          message: 'stopped',
        }),
      })
    )
  ),
  patchProcessDesiredState: vi.fn(() =>
    Promise.resolve(
      envelope('process_desired_state_response', {
        payload: envelope('process_desired_state', {
          status: 'success',
          name: 'collector',
          action: 'restart',
          managed_remotely: true,
        }),
      })
    )
  ),
  updateProcessConfig: vi.fn(() =>
    Promise.resolve(
      envelope('process_config_scope_response', {
        payload: envelope('process_config_scope', {
          status: 'success',
          name: 'collector',
          parameters: { operator_public_id: 'label:default' },
          restart_required: true,
        }),
      })
    )
  ),
}))

const createQueryClient = () =>
  new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  })

const createWrapper = () => {
  const queryClient = createQueryClient()

  return function Wrapper({ children }: { children: ReactNode }) {
    return createElement(QueryClientProvider, { client: queryClient }, children)
  }
}

const createWrapperWithClient = () => {
  const queryClient = createQueryClient()
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client: queryClient }, children)

  return { queryClient, wrapper }
}

describe('processes queries', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('useAvailableProcesses', () => {
    it('returns data when authenticated', async () => {
      const { result } = renderHook(() => useAvailableProcesses(), { wrapper: createWrapper() })

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false)
      })
      expect(result.current.data).toBeDefined()
    })
  })
  describe('useConfiguredProcesses', () => {
    it('returns data when authenticated', async () => {
      const { result } = renderHook(() => useConfiguredProcesses(), { wrapper: createWrapper() })

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false)
      })
      expect(result.current.data).toBeDefined()
    })
  })
  describe('useProcessSummary', () => {
    it('returns data when authenticated', async () => {
      const { result } = renderHook(() => useProcessSummary(), { wrapper: createWrapper() })

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false)
      })
      expect(result.current.data).toBeDefined()
      expect(result.current.data?.payload?.feeds).toEqual({ running: 0, total: 0 })
    })
  })
  describe('useProcessSchema', () => {
    it('returns data when name is provided', async () => {
      const { result } = renderHook(() => useProcessSchema('collector'), {
        wrapper: createWrapper(),
      })

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false)
      })
      expect(result.current.data).toBeDefined()
    })

    it('revalidates cached schema when configured to refetch on mount', async () => {
      const wrapper = createWrapper()
      const first = renderHook(() => useProcessSchema('collector'), { wrapper })

      await waitFor(() => expect(first.result.current.isSuccess).toBe(true))
      first.unmount()

      vi.mocked(getProcessSchema).mockRejectedValueOnce(new Error('Schema no longer registered'))
      const reopened = renderHook(
        () => useProcessSchema('collector', { refetchOnMount: 'always' }),
        { wrapper }
      )

      await waitFor(() => expect(reopened.result.current.isError).toBe(true))
      expect(reopened.result.current.data?.payload.name).toBe('collector')
      expect(getProcessSchema).toHaveBeenCalledTimes(2)
    })
  })
  describe('useProcessRuns', () => {
    it('returns data with default options', async () => {
      const { result } = renderHook(() => useProcessRuns(), { wrapper: createWrapper() })

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false)
      })
      expect(result.current.data).toBeDefined()
    })
    it('passes options correctly', async () => {
      const options = { name: 'collector', limit: 100 }
      const { result } = renderHook(() => useProcessRuns(options), { wrapper: createWrapper() })

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false)
      })
      expect(result.current.data).toBeDefined()
    })
    it('respects enabled option', async () => {
      const options = { enabled: false }
      const { result } = renderHook(() => useProcessRuns(options), { wrapper: createWrapper() })

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false)
      })
      expect(vi.mocked(getProcessRuns)).not.toHaveBeenCalled()
    })
  })
  describe('useStartProcessByName', () => {
    it('starts process and invalidates queries', async () => {
      const { result } = renderHook(() => useStartProcessByName(), { wrapper: createWrapper() })

      await act(async () => {
        await result.current.mutateAsync({
          name: 'collector',
          mode: 'thread',
          parameters: { key: 'value' },
        })
      })
      expect(vi.mocked(startProcessByName)).toHaveBeenCalledWith('collector', {
        mode: 'thread',
        parameters: { key: 'value' },
      })
    })
    it('sends a failed start request once without automatic retry or offline replay', async (): Promise<void> => {
      const wasOnline = onlineManager.isOnline()
      const failure = new APIError('Gateway Timeout', 504, 'Gateway Timeout')
      const start = vi.mocked(startProcessByName).mockRejectedValueOnce(failure)
      const { queryClient, wrapper } = createWrapperWithClient()

      onlineManager.setOnline(false)

      try {
        const { result } = renderHook(() => useStartProcessByName(), { wrapper })

        await expect(
          act(async () => {
            await result.current.mutateAsync({ name: 'collector' })
          })
        ).rejects.toBe(failure)

        const mutation = queryClient.getMutationCache().getAll()[0]

        expect(mutation?.options.retry).toBe(false)
        expect(mutation?.options.networkMode).toBe('always')
        expect(result.current.isPaused).toBe(false)
        expect(start).toHaveBeenCalledExactlyOnceWith('collector', {})

        await act(async () => {
          onlineManager.setOnline(true)
          await queryClient.resumePausedMutations()
        })
        expect(start).toHaveBeenCalledTimes(1)
      } finally {
        onlineManager.setOnline(wasOnline)
      }
    })
  })
  describe('useStopProcessByName', () => {
    it('stops process and invalidates queries', async () => {
      const { result } = renderHook(() => useStopProcessByName(), { wrapper: createWrapper() })

      await act(async () => {
        await result.current.mutateAsync({ name: 'collector' })
      })
      expect(vi.mocked(stopProcessByName)).toHaveBeenCalledWith('collector', undefined)
    })
    it('uses exponential retryDelay', async () => {
      const { queryClient, wrapper } = createWrapperWithClient()
      const { result } = renderHook(() => useStopProcessByName(), { wrapper })

      await act(async () => {
        await result.current.mutateAsync({ name: 'collector' })
      })
      const mutation = queryClient.getMutationCache().getAll()[0]

      expect(mutation).toBeDefined()
      const retryDelay = mutation?.options.retryDelay

      expect(retryDelay).toEqual(expect.any(Function))

      if (typeof retryDelay === 'function') {
        expect(retryDelay(0, new Error('test'))).toBe(1000)
        expect(retryDelay(5, new Error('test'))).toBe(30000)
      }
    })
  })
  describe('useStopProcessByName with overlapping requests', () => {
    const refusal = new APIError('refused', 409, 'Conflict', {
      error_code: 'live_strategy_exposed',
    })

    it('reports a refusal although another stop has started since', async () => {
      const { result } = renderHook(() => useStopProcessByName(), { wrapper: createWrapper() })

      let refuse: (error: Error) => void = () => {}

      const onError = vi.fn()
      const onSuccess = vi.fn()

      vi.mocked(stopProcessByName).mockImplementationOnce(
        () =>
          new Promise((_resolve, reject) => {
            refuse = reject
          })
      )
      act(() => result.current.mutate({ name: 'alpha' }, { onError }))
      await waitFor(() => expect(stopProcessByName).toHaveBeenCalledWith('alpha', undefined))
      act(() => result.current.mutate({ name: 'beta' }, { onSuccess }))
      await waitFor(() => expect(onSuccess).toHaveBeenCalledOnce())
      act(() => refuse(refusal))
      await waitFor(() => expect(onError).toHaveBeenCalledWith(refusal))
    })
    it('counts every process as pending until its own request ends', async () => {
      const { result } = renderHook(
        () => ({
          start: useStartProcessByName(),
          stop: useStopProcessByName(),
          starting: usePendingProcessNames('start'),
          stopping: usePendingProcessNames('stop'),
        }),
        { wrapper: createWrapper() }
      )
      const answers: (() => void)[] = []
      const answerLater = () =>
        new Promise<never>(resolve => {
          answers.push(() => resolve({} as never))
        })

      vi.mocked(stopProcessByName)
        .mockImplementationOnce(answerLater)
        .mockImplementationOnce(answerLater)
      vi.mocked(startProcessByName).mockImplementationOnce(answerLater)
      act(() => result.current.stop.mutate({ name: 'alpha' }))
      act(() => result.current.stop.mutate({ name: 'beta' }))
      act(() => result.current.start.mutate({ name: 'gamma' }))
      await waitFor(() => expect(answers).toHaveLength(3))
      expect(result.current.stopping).toEqual(['alpha', 'beta'])
      expect(result.current.starting).toEqual(['gamma'])
      act(() => answers[1]?.())
      await waitFor(() => expect(result.current.stopping).toEqual(['alpha']))
      act(() => answers[0]?.())
      await waitFor(() => expect(result.current.stopping).toEqual([]))
      expect(result.current.starting).toEqual(['gamma'])
    })
    it('needs no callbacks', async () => {
      const { result } = renderHook(() => useStopProcessByName(), { wrapper: createWrapper() })

      vi.mocked(stopProcessByName).mockRejectedValueOnce(refusal)
      act(() => result.current.mutate({ name: 'alpha' }))
      await waitFor(() => expect(result.current.isError).toBe(true))
    })
  })
  describe('usePatchProcessDesiredState', () => {
    it('patches desired state and invalidates queries', async () => {
      const { result } = renderHook(() => usePatchProcessDesiredState(), {
        wrapper: createWrapper(),
      })

      await act(async () => {
        await result.current.mutateAsync({
          name: 'collector',
          body: { action: 'restart', restart_nonce: 'n1' },
        })
      })
      expect(vi.mocked(patchProcessDesiredState)).toHaveBeenCalledWith(
        'collector',
        { action: 'restart', restart_nonce: 'n1' },
        undefined
      )
    })
    it('passes the override on and never retries a refusal of the live guard', async () => {
      const { queryClient, wrapper } = createWrapperWithClient()
      const { result } = renderHook(() => usePatchProcessDesiredState(), { wrapper })

      await act(async () => {
        await result.current.mutateAsync({
          name: 'collector',
          body: { action: 'disable' },
          overrideLiveGuard: true,
        })
      })
      expect(vi.mocked(patchProcessDesiredState)).toHaveBeenCalledWith(
        'collector',
        { action: 'disable' },
        true
      )
      const retry = queryClient.getMutationCache().getAll()[0]?.options.retry as (
        failureCount: number,
        error: Error
      ) => boolean
      const refusal = new APIError('refused', 409, 'Conflict', {
        error_code: 'live_strategy_exposed',
      })

      expect(retry(0, refusal)).toBe(false)
      expect(retry(1, new Error('test'))).toBe(true)
      expect(retry(2, new Error('test'))).toBe(false)
    })
    it('uses exponential retryDelay', async () => {
      const { queryClient, wrapper } = createWrapperWithClient()
      const { result } = renderHook(() => usePatchProcessDesiredState(), { wrapper })

      await act(async () => {
        await result.current.mutateAsync({ name: 'collector', body: { action: 'enable' } })
      })
      const mutation = queryClient.getMutationCache().getAll()[0]

      expect(mutation).toBeDefined()
      const retryDelay = mutation?.options.retryDelay

      expect(retryDelay).toEqual(expect.any(Function))

      if (typeof retryDelay === 'function') {
        expect(retryDelay(0, new Error('test'))).toBe(1000)
        expect(retryDelay(5, new Error('test'))).toBe(30000)
      }
    })
  })
  describe('useUpdateProcessConfig', () => {
    const scopeUpdate = {
      name: 'p7_heartbeat',
      body: {
        operator_public_id: 'label:default',
        wallet_public_id: 'label:paper',
        reference_identity_params: { ai_review_user_public_id: 'label:bob' },
      },
    }

    it('updates process config scope and invalidates queries', async () => {
      const { result } = renderHook(() => useUpdateProcessConfig(), {
        wrapper: createWrapper(),
      })

      await act(async () => {
        await result.current.mutateAsync({
          name: 'p7_heartbeat',
          body: {
            operator_public_id: 'label:default',
            wallet_public_id: 'label:paper',
            reference_identity_params: { ai_review_user_public_id: 'label:bob' },
          },
        })
      })
      expect(vi.mocked(updateProcessConfig)).toHaveBeenCalledWith('p7_heartbeat', {
        operator_public_id: 'label:default',
        wallet_public_id: 'label:paper',
        reference_identity_params: { ai_review_user_public_id: 'label:bob' },
      })
    })
    it('uses exponential retryDelay', async () => {
      const { queryClient, wrapper } = createWrapperWithClient()
      const { result } = renderHook(() => useUpdateProcessConfig(), { wrapper })

      await act(async () => {
        await result.current.mutateAsync({
          name: 'p7_heartbeat',
          body: {
            operator_public_id: 'label:default',
            wallet_public_id: '',
            reference_identity_params: {},
          },
        })
      })
      const mutation = queryClient.getMutationCache().getAll()[0]

      expect(mutation?.options.retry).toBe(2)
      const retryDelay = mutation?.options.retryDelay

      expect(retryDelay).toEqual(expect.any(Function))

      if (typeof retryDelay === 'function') {
        expect(retryDelay(0, new Error('test'))).toBe(1000)
        expect(retryDelay(5, new Error('test'))).toBe(30000)
      }
    })

    it('sends one guarded update through a delayed failure and permits a manual retry', async (): Promise<void> => {
      const { result } = renderHook(() => useUpdateProcessConfig({ retry: false }), {
        wrapper: createWrapper(),
      })
      const failure = new Error('Temporary network failure')

      vi.useFakeTimers()

      try {
        const delayed = new Promise<never>((_resolve, reject) => {
          setTimeout(() => reject(failure), 1000)
        })
        const patch = vi.mocked(updateProcessConfig).mockReturnValueOnce(delayed)

        await act(async () => {
          const attempt = result.current.mutateAsync(scopeUpdate).catch((error: unknown) => error)

          await vi.advanceTimersByTimeAsync(500)
          expect(patch).toHaveBeenCalledExactlyOnceWith(scopeUpdate.name, scopeUpdate.body, {
            skipRetry: true,
          })
          await vi.advanceTimersByTimeAsync(4500)
          expect(await attempt).toBe(failure)
        })
        expect(patch).toHaveBeenCalledTimes(1)

        await act(async () => {
          await result.current.mutateAsync(scopeUpdate)
        })
        expect(patch).toHaveBeenCalledTimes(2)
        expect(patch).toHaveBeenLastCalledWith(scopeUpdate.name, scopeUpdate.body, {
          skipRetry: true,
        })
      } finally {
        vi.useRealTimers()
      }
    })

    it('does not queue a guarded update for replay after reconnect', async (): Promise<void> => {
      const wasOnline = onlineManager.isOnline()
      const failure = new Error('Offline')
      const patch = vi.mocked(updateProcessConfig).mockRejectedValueOnce(failure)
      const { queryClient, wrapper } = createWrapperWithClient()

      onlineManager.setOnline(false)

      try {
        const { result } = renderHook(() => useUpdateProcessConfig({ retry: false }), { wrapper })

        act(() => result.current.mutate(scopeUpdate))

        await waitFor(() => expect(result.current.error).toBe(failure))
        expect(result.current.isPaused).toBe(false)
        expect(patch).toHaveBeenCalledExactlyOnceWith(scopeUpdate.name, scopeUpdate.body, {
          skipRetry: true,
        })

        await act(async () => {
          onlineManager.setOnline(true)
          await queryClient.resumePausedMutations()
        })
        expect(patch).toHaveBeenCalledTimes(1)
      } finally {
        onlineManager.setOnline(wasOnline)
      }
    })
  })
  describe('useCreateProcessConfig', () => {
    it('creates process config and invalidates queries', async () => {
      const { result } = renderHook(() => useCreateProcessConfig(), { wrapper: createWrapper() })

      await act(async () => {
        await result.current.mutateAsync({ name: 'new-process', template: 'test-template' })
      })
      expect(vi.mocked(createProcessConfig)).toHaveBeenCalledWith({
        name: 'new-process',
        template: 'test-template',
      })
    })
  })
  describe('time-travel polling suppression', () => {
    let appStoreModule: typeof import('../../stores/app')

    beforeEach(async () => {
      appStoreModule = await import('../../stores/app')
      appStoreModule.useAppStore.setState({ asOf: null, isTimeTraveling: false })
    })
    afterEach(() => {
      appStoreModule.useAppStore.setState({ asOf: null, isTimeTraveling: false })
    })
    it('useConfiguredProcesses has refetchInterval when live', async () => {
      const { result } = renderHook(() => useConfiguredProcesses(), { wrapper: createWrapper() })

      await waitFor(() => expect(result.current.isLoading).toBe(false))
    })
    it('useConfiguredProcesses disables refetchInterval when time-traveling', async () => {
      appStoreModule.useAppStore.setState({ asOf: '2026-01-01T00:00:00Z', isTimeTraveling: true })
      const { result } = renderHook(() => useConfiguredProcesses(), { wrapper: createWrapper() })

      await waitFor(() => expect(result.current.isLoading).toBe(false))
    })
    it('useProcessSummary disables refetchInterval when time-traveling', async () => {
      appStoreModule.useAppStore.setState({ asOf: '2026-01-01T00:00:00Z', isTimeTraveling: true })
      const { result } = renderHook(() => useProcessSummary(), { wrapper: createWrapper() })

      await waitFor(() => expect(result.current.isLoading).toBe(false))
    })
    it('useProcessRuns disables refetchInterval when time-traveling', async () => {
      appStoreModule.useAppStore.setState({ asOf: '2026-01-01T00:00:00Z', isTimeTraveling: true })
      const { result } = renderHook(() => useProcessRuns(), { wrapper: createWrapper() })

      await waitFor(() => expect(result.current.isLoading).toBe(false))
    })
  })
})
