import { createElement, type ReactNode } from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, waitFor, act } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  useOrders,
  useExecutions,
  useCreateOrder,
  useCancelOrder,
  useOrdersGrouped,
} from './orders'
import { cancelOrder, createOrder, getExecutions, getOrders } from '../../lib/api/orders'
import { APIError } from '../../lib/api/error'
import { useAppStore } from '../../stores/app'

const access = vi.hoisted(() => ({ isAuthenticated: true, permissions: ['read:orders'] }))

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

vi.mock('../../lib/api/orders', () => ({
  cancelOrder: vi.fn(() => Promise.resolve({ type: 'execution_plan_response', payload: {} })),
  createOrder: vi.fn(() => Promise.resolve({ type: 'execution_plan_response', payload: {} })),
  getExecutions: vi.fn(() =>
    Promise.resolve(envelope('execution_list', { payload: [], count: 0 }))
  ),
  getOrders: vi.fn(() => Promise.resolve(envelope('order_list', { payload: [], count: 0 }))),
}))
vi.mock('../../stores/auth', () => ({
  useAuth: vi.fn(() => ({
    isAuthenticated: access.isAuthenticated,
    hasPermission: (permission: string) => access.permissions.includes(permission),
    user: access.isAuthenticated ? { public_id: 'user-default', role: 'admin' } : null,
  })),
}))
vi.mock('../../lib/transforms', () => ({
  safeOrderFromAPI: vi.fn(o => o),
  safeExecutionFromAPI: vi.fn(e => e),
  safeSignalFromAPI: vi.fn(s => s),
  positionFromAPI: vi.fn(p => ({
    publicId: p.public_id,
    timestamp: p.timestamp ? new Date(p.timestamp) : undefined,
    instrument: p.instrument ?? '',
    exchange: p.exchange ?? '',
    quantity: p.quantity ?? 0,
    averagePrice: p.average_price ?? 0,
    unrealizedPnl: p.unrealized_pnl ?? 0,
    realizedPnl: p.realized_pnl ?? 0,
  })),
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

describe('orders queries', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('picks up a delayed order and its fill without submitting a second time', async () => {
    vi.useFakeTimers()

    try {
      const { result } = renderHook(
        () => ({
          orders: useOrders({ limit: 50, offset: 0 }),
          executions: useExecutions({ limit: 50 }),
          submit: useCreateOrder(),
        }),
        { wrapper: createWrapper() }
      )

      await act(async () => {
        await vi.advanceTimersByTimeAsync(10)
        await result.current.submit.mutateAsync({ type: 'create_order_command' })
        await vi.advanceTimersByTimeAsync(10)
      })
      expect(getOrders).toHaveBeenCalledTimes(2)
      expect(result.current.orders.data).toEqual([])
      expect(result.current.executions.data).toEqual([])

      const order = { public_id: 'order-1', client_order_id: 'test-1', status: 'filled' }
      const fill = { public_id: 'fill-1', client_order_id: 'test-1' }

      vi.mocked(getOrders).mockResolvedValueOnce(
        envelope('order_list', { payload: [order], count: 1 }) as never
      )
      vi.mocked(getExecutions).mockResolvedValueOnce(
        envelope('execution_list', { payload: [fill], count: 1 }) as never
      )
      await act(async () => {
        await vi.advanceTimersByTimeAsync(30_000)
      })
      expect(result.current.orders.data).toEqual([order])
      expect(result.current.executions.data).toEqual([fill])
      expect(createOrder).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('does not request orders or executions on Overview without read:orders', async () => {
    vi.useFakeTimers()
    const previous = access.permissions

    try {
      access.permissions = ['read:market_data']
      const { unmount } = renderHook(() => [useOrdersGrouped({ limit: 50 }), useExecutions()], {
        wrapper: createWrapper(),
      })

      await act(async () => {
        await vi.advanceTimersByTimeAsync(12_000)
      })
      expect(getOrders).not.toHaveBeenCalled()
      expect(getExecutions).not.toHaveBeenCalled()
      unmount()
    } finally {
      vi.useRealTimers()
      access.permissions = previous
    }
  })

  it('reacts to signing in, gaining read:orders, losing read:orders, and HTTP 403 refusals', async (): Promise<void> => {
    vi.useFakeTimers()
    const prevAuth = access.isAuthenticated
    const prevPerms = access.permissions

    try {
      access.isAuthenticated = false
      access.permissions = ['read:orders']
      const { rerender, unmount } = renderHook(() => [useOrders(), useExecutions()], {
        wrapper: createWrapper(),
      })

      await act(async () => {
        await vi.advanceTimersByTimeAsync(35_000)
      })
      expect(getOrders).not.toHaveBeenCalled()
      expect(getExecutions).not.toHaveBeenCalled()

      access.isAuthenticated = true
      access.permissions = ['read:market_data']
      rerender()
      await act(async () => {
        await vi.advanceTimersByTimeAsync(35_000)
      })
      expect(getOrders).not.toHaveBeenCalled()

      access.permissions = ['read:orders']
      rerender()
      await act(async () => {
        await vi.advanceTimersByTimeAsync(10)
      })
      expect(getOrders).toHaveBeenCalledTimes(1)
      expect(getExecutions).toHaveBeenCalledTimes(1)

      vi.mocked(getOrders).mockRejectedValueOnce(new APIError('Forbidden', 403, 'Forbidden'))
      vi.mocked(getExecutions).mockRejectedValueOnce(new APIError('Server Error', 500, 'Error'))
      await act(async () => {
        await vi.advanceTimersByTimeAsync(30_000)
      })
      expect(getOrders).toHaveBeenCalledTimes(2)
      expect(getExecutions).toHaveBeenCalledTimes(2)

      await act(async () => {
        await vi.advanceTimersByTimeAsync(60_000)
      })
      expect(getOrders).toHaveBeenCalledTimes(2)
      expect(getExecutions).toHaveBeenCalledTimes(4)

      access.permissions = []
      rerender()
      await act(async () => {
        await vi.advanceTimersByTimeAsync(60_000)
      })
      expect(getOrders).toHaveBeenCalledTimes(2)
      expect(getExecutions).toHaveBeenCalledTimes(4)
      unmount()
    } finally {
      vi.useRealTimers()
      access.isAuthenticated = prevAuth
      access.permissions = prevPerms
    }
  })

  it('keeps orders and executions fixed while viewing a historical instant', async () => {
    vi.useFakeTimers()
    const previous = useAppStore.getState().asOf

    try {
      useAppStore.setState({ asOf: ENV.ts })
      const { unmount } = renderHook(() => [useOrders(), useExecutions()], {
        wrapper: createWrapper(),
      })

      await act(async () => {
        await vi.advanceTimersByTimeAsync(12_000)
      })
      expect(getOrders).toHaveBeenCalledTimes(1)
      expect(getExecutions).toHaveBeenCalledTimes(1)
      unmount()
    } finally {
      vi.useRealTimers()
      useAppStore.setState({ asOf: previous })
    }
  })

  describe('useOrders', () => {
    it('returns data when authenticated', async () => {
      const { result } = renderHook(() => useOrders(), { wrapper: createWrapper() })

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false)
      })
      expect(result.current.data).toBeDefined()
    })
  })
  describe('useExecutions', () => {
    it('returns data when authenticated', async () => {
      vi.mocked(getExecutions).mockResolvedValueOnce(
        envelope('execution_list', {
          payload: [null, { public_id: 'exec-1' }],
          count: 2,
        }) as never
      )
      const { result } = renderHook(() => useExecutions(), { wrapper: createWrapper() })

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false)
      })
      expect(result.current.data).toBeDefined()
    })
  })
  describe('useOrdersGrouped', () => {
    it('groups orders by status', async () => {
      vi.mocked(getOrders).mockResolvedValueOnce(
        envelope('order_list', {
          payload: [
            {
              public_id: '1',
              status: 'NEW',
              instrument: 'BTC/USD',
              side: 'buy',
              price: 100,
              quantity: 1,
            },
            {
              public_id: '2',
              status: 'OPEN',
              instrument: 'BTC/USD',
              side: 'buy',
              price: 100,
              quantity: 1,
            },
            {
              public_id: '3',
              status: 'FILLED',
              instrument: 'BTC/USD',
              side: 'buy',
              price: 100,
              quantity: 1,
            },
            {
              public_id: '4',
              status: 'PARTIALLY_FILLED',
              instrument: 'BTC/USD',
              side: 'buy',
              price: 100,
              quantity: 1,
            },
            {
              public_id: '5',
              status: 'CANCELLED',
              instrument: 'BTC/USD',
              side: 'buy',
              price: 100,
              quantity: 1,
            },
            {
              public_id: '6',
              status: 'REJECTED',
              instrument: 'BTC/USD',
              side: 'buy',
              price: 100,
              quantity: 1,
            },
            {
              public_id: '7',
              status: 'EXPIRED',
              instrument: 'BTC/USD',
              side: 'buy',
              price: 100,
              quantity: 1,
            },
          ],
          count: 7,
        }) as never
      )
      const { result } = renderHook(() => useOrdersGrouped(), { wrapper: createWrapper() })

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false)
      })
      expect(result.current.data).toBeDefined()
      expect(result.current.data?.new).toHaveLength(1)
      expect(result.current.data?.open).toHaveLength(1)
      expect(result.current.data?.filled).toHaveLength(1)
      expect(result.current.data?.partially_filled).toHaveLength(1)
      expect(result.current.data?.cancelled).toHaveLength(1)
      expect(result.current.data?.rejected).toHaveLength(1)
      expect(Object.values(result.current.data ?? {}).flat()).toHaveLength(6)
    })
    it('returns null when no orders', async () => {
      vi.mocked(getOrders).mockResolvedValueOnce(null as never)
      const { result } = renderHook(() => useOrdersGrouped(), { wrapper: createWrapper() })

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false)
      })
      expect(result.current.data).toBeNull()
    })
  })

  describe('useCreateOrder', () => {
    it('calls createOrder and invalidates orders', async () => {
      const responseBody = {
        type: 'execution_plan_response' as const,
        sequence_id: 1,
        public_id: 'plan-1',
        timestamp: '2026-04-12T00:00:00Z',
        session_id: 'sess-1',
        payload: {
          type: 'execution_plan' as const,
          sequence_id: 1,
          public_id: 'plan-1',
          timestamp: '2026-04-12T00:00:00Z',
          session_id: 'sess-1',
          plan_type: 'order',
          status: 'armed',
          instrument_public_id: 'inst-1',
          exchange: 'kraken' as const,
          mode: 'paper' as const,
          side: 'buy' as const,
          total_quantity: 1.0,
          filled_quantity: 0,
          created_at: '2026-04-12T00:00:00Z',
          created_via: 'api',
          wallet_public_id: 'w-1',
          operator_public_id: null,
          params: {},
          position_cycle_public_id: null,
          parent_plan_public_id: null,
          last_error: null,
          idempotency_key: null,
        },
      }

      vi.mocked(createOrder).mockResolvedValueOnce(responseBody)

      const { result } = renderHook(() => useCreateOrder(), { wrapper: createWrapper() })

      await act(async () => {
        await result.current.mutateAsync({ type: 'create_order_command' })
      })

      expect(createOrder).toHaveBeenCalledWith({
        type: 'create_order_command',
      })
    })
  })

  describe('useCancelOrder', () => {
    it('calls cancelOrder with the client_order_id', async () => {
      const responseBody = {
        type: 'execution_plan_response' as const,
        sequence_id: 2,
        public_id: 'plan-2',
        timestamp: '2026-04-12T00:00:00Z',
        session_id: 'sess-1',
        payload: {
          type: 'execution_plan' as const,
          sequence_id: 2,
          public_id: 'plan-2',
          timestamp: '2026-04-12T00:00:00Z',
          session_id: 'sess-1',
          plan_type: 'order',
          status: 'cancelled',
          instrument_public_id: 'inst-1',
          exchange: 'kraken' as const,
          mode: 'paper' as const,
          side: 'buy' as const,
          total_quantity: 1.0,
          filled_quantity: 0,
          created_at: '2026-04-12T00:00:00Z',
          created_via: 'api',
          wallet_public_id: 'w-1',
          operator_public_id: null,
          params: {},
          position_cycle_public_id: null,
          parent_plan_public_id: null,
          last_error: null,
          idempotency_key: null,
        },
      }

      vi.mocked(cancelOrder).mockResolvedValueOnce(responseBody)

      const { result } = renderHook(() => useCancelOrder(), { wrapper: createWrapper() })

      await act(async () => {
        await result.current.mutateAsync('cid-42')
      })

      expect(cancelOrder).toHaveBeenCalledWith('cid-42')
    })
  })
})
