import { createElement, type ReactNode } from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useLiveHaltStatus, useLiveTradingMode } from './live-safety'
import { getLiveHaltStatus, getLiveTradingMode } from '../../lib/api/live-safety'
import { useAuth } from '../../stores/auth'
import { Permission } from '../../types/permissions.generated'

vi.mock('../../lib/api/live-safety', () => ({
  getLiveTradingMode: vi.fn(),
  getLiveHaltStatus: vi.fn(),
}))

vi.mock('../../stores/auth', () => ({
  useAuth: vi.fn(),
}))

const createWrapper = () => {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  })

  return function Wrapper({ children }: { children: ReactNode }) {
    return createElement(QueryClientProvider, { client: queryClient }, children)
  }
}

describe('live-safety query hooks', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getLiveTradingMode).mockResolvedValue({
      mode: 'halted',
      updatedAt: '2026-12-20T14:00:00Z',
    })
    vi.mocked(getLiveHaltStatus).mockResolvedValue({
      state: {
        latched: false,
        episode_id: null,
        reason: '',
        actor_kind: 'system',
        actor: 'system',
        latched_at: null,
        changed_at: '2026-12-20T14:00:00Z',
      },
      already_latched: false,
      results: [],
      sweep_error: null,
      protection: {
        protective_cancels_state: 'known',
        cancelled_protective_orders: [],
        open_positions: [],
      },
    })
  })

  it('fetches live trading mode for users with READ_SYSTEM_SETTINGS or CONFIGURE_SYSTEM', async () => {
    for (const permission of [Permission.READ_SYSTEM_SETTINGS, Permission.CONFIGURE_SYSTEM]) {
      vi.clearAllMocks()
      vi.mocked(useAuth).mockReturnValue({
        isAuthenticated: true,
        user: { effective_permissions: [permission] },
      } as unknown as ReturnType<typeof useAuth>)

      const { result } = renderHook(() => useLiveTradingMode(), { wrapper: createWrapper() })

      await waitFor(() => expect(result.current.isSuccess).toBe(true))
      expect(result.current.authorized).toBe(true)
      expect(getLiveTradingMode).toHaveBeenCalledTimes(1)
    }
  })

  it('skips live trading mode fetch when unauthenticated or unauthorized', async () => {
    vi.mocked(useAuth).mockReturnValue({
      isAuthenticated: true,
      user: { effective_permissions: [Permission.READ_ORDERS] },
    } as unknown as ReturnType<typeof useAuth>)

    const { result } = renderHook(() => useLiveTradingMode(), { wrapper: createWrapper() })

    await waitFor(() => expect(result.current.fetchStatus).toBe('idle'))
    expect(result.current.authorized).toBe(false)
    expect(getLiveTradingMode).not.toHaveBeenCalled()

    vi.mocked(useAuth).mockReturnValue({
      isAuthenticated: false,
      user: null,
    } as unknown as ReturnType<typeof useAuth>)

    const unauth = renderHook(() => useLiveTradingMode(), { wrapper: createWrapper() })

    expect(unauth.result.current.authorized).toBe(false)
    expect(getLiveTradingMode).not.toHaveBeenCalled()
  })

  it('fetches durable halt status only when authenticated with STOP_LIVE_TRADING', async () => {
    vi.mocked(useAuth).mockReturnValue({
      isAuthenticated: true,
      user: { effective_permissions: [Permission.STOP_LIVE_TRADING] },
    } as unknown as ReturnType<typeof useAuth>)

    const { result } = renderHook(() => useLiveHaltStatus(), { wrapper: createWrapper() })

    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(result.current.authorized).toBe(true)
    expect(getLiveHaltStatus).toHaveBeenCalledTimes(1)

    vi.clearAllMocks()
    vi.mocked(useAuth).mockReturnValue({
      isAuthenticated: true,
      user: { effective_permissions: [Permission.READ_SYSTEM_SETTINGS] },
    } as unknown as ReturnType<typeof useAuth>)

    const auditor = renderHook(() => useLiveHaltStatus(), { wrapper: createWrapper() })

    await waitFor(() => expect(auditor.result.current.fetchStatus).toBe('idle'))
    expect(auditor.result.current.authorized).toBe(false)
    expect(getLiveHaltStatus).not.toHaveBeenCalled()
  })
})
