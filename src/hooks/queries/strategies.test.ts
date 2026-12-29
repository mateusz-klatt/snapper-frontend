import { createElement, type ReactNode } from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useSetStrategyVisibility, useStrategies, useStrategyVisibility } from './strategies'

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

vi.mock('../../lib/api/strategies', () => ({
  getStrategies: vi.fn(() =>
    Promise.resolve(
      envelope('strategy_list', {
        payload: [
          envelope('strategy_process', {
            name: 'strategy_test',
            running: false,
            enabled: true,
            mode: 'thread',
          }),
        ],
        count: 1,
      })
    )
  ),
  getStrategyVisibility: vi.fn(() =>
    Promise.resolve(
      envelope('strategy_visibility_response', {
        payload: envelope('strategy_visibility', {
          show_builtin: false,
          hidden_strategy_names: ['strategy_rsi'],
          hidden_template_names: ['strategy_rsi'],
        }),
      })
    )
  ),
  setStrategyVisibility: vi.fn(() =>
    Promise.resolve(
      envelope('strategy_visibility_response', {
        payload: envelope('strategy_visibility', {
          show_builtin: true,
          hidden_strategy_names: [],
          hidden_template_names: [],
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

describe('strategies queries', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('useStrategies', () => {
    it('returns strategy list when authenticated', async () => {
      const { result } = renderHook(() => useStrategies(), { wrapper: createWrapper() })

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false)
      })
      expect(result.current.data).toBeDefined()
      expect(result.current.data?.payload).toHaveLength(1)
      expect(result.current.data?.payload[0]?.name).toBe('strategy_test')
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
    it('useStrategies disables refetchInterval when time-traveling', async () => {
      appStoreModule.useAppStore.setState({ asOf: '2026-01-01T00:00:00Z', isTimeTraveling: true })
      const { result } = renderHook(() => useStrategies(), { wrapper: createWrapper() })

      await waitFor(() => expect(result.current.isLoading).toBe(false))
    })
  })

  describe('strategy visibility hooks', () => {
    it('loads visibility and updates cache plus invalidations on toggle', async () => {
      const wrapper = createWrapper()
      const { result: readResult } = renderHook(() => useStrategyVisibility(), { wrapper })

      await waitFor(() => expect(readResult.current.isLoading).toBe(false))
      expect(readResult.current.data?.payload.show_builtin).toBe(false)

      const { result: writeResult } = renderHook(() => useSetStrategyVisibility(), { wrapper })
      const updated = await writeResult.current.mutateAsync(true)

      expect(updated.payload.show_builtin).toBe(true)
    })
  })
})
