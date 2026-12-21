import { createElement, type ReactNode } from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useLiveHaltStatus, useLiveTradingMode } from './live-safety'
import {
  getLiveHaltStatus,
  getLiveTradingMode,
  type LiveHaltStatusReadResult,
} from '../../lib/api/live-safety'
import {
  fenceLiveHaltReads,
  useLiveHaltFenceStore,
  useLiveTradingModeFenceStore,
} from '../../lib/liveSafetyFence'
import { deriveHaltLatchDisplay } from '../../lib/liveSafetyTruth'
import { useAuth } from '../../stores/auth'
import { Permission } from '../../types/permissions.generated'
import type { LiveHaltSweepReport } from '../../types/api'

vi.mock('../../lib/api/live-safety', () => ({
  getLiveTradingMode: vi.fn(),
  getLiveHaltStatus: vi.fn(),
}))

vi.mock('../../stores/auth', () => ({
  useAuth: vi.fn(),
}))

const makeSweepReport = (latched: boolean): LiveHaltSweepReport => ({
  state: {
    latched,
    episode_id: latched ? 'ep-1' : null,
    reason: latched ? 'halt' : '',
    actor_kind: latched ? 'owner' : 'system',
    actor: latched ? 'owner-1' : 'system',
    latched_at: latched ? '2026-12-20T14:00:00Z' : null,
    changed_at: '2026-12-20T14:00:00Z',
  },
  already_latched: latched,
  results: [],
  sweep_error: null,
  protection: {
    protective_cancels_state: 'known',
    cancelled_protective_orders: [],
    open_positions: [],
  },
})

const createHarness = () => {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  })

  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client: queryClient }, children)

  return { queryClient, wrapper }
}

describe('live-safety query hooks', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useLiveHaltFenceStore.getState().reset()
    useLiveTradingModeFenceStore.getState().reset()
    vi.mocked(getLiveTradingMode).mockResolvedValue({
      mode: 'halted',
      updatedAt: '2026-12-20T14:00:00Z',
      readStartedAt: Date.now(),
      epoch: 0,
    })
    vi.mocked(getLiveHaltStatus).mockResolvedValue({
      report: makeSweepReport(false),
      readStartedAt: Date.now(),
      epoch: 0,
    })
  })

  it('fetches live trading mode for users with READ_SYSTEM_SETTINGS or CONFIGURE_SYSTEM', async () => {
    for (const permission of [Permission.READ_SYSTEM_SETTINGS, Permission.CONFIGURE_SYSTEM]) {
      vi.clearAllMocks()
      vi.mocked(useAuth).mockReturnValue({
        isAuthenticated: true,
        user: { effective_permissions: [permission] },
      } as unknown as ReturnType<typeof useAuth>)

      const { wrapper } = createHarness()
      const { result } = renderHook(() => useLiveTradingMode(), { wrapper })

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

    const { wrapper } = createHarness()
    const { result } = renderHook(() => useLiveTradingMode(), { wrapper })

    await waitFor(() => expect(result.current.fetchStatus).toBe('idle'))
    expect(result.current.authorized).toBe(false)
    expect(getLiveTradingMode).not.toHaveBeenCalled()

    vi.mocked(useAuth).mockReturnValue({
      isAuthenticated: false,
      user: null,
    } as unknown as ReturnType<typeof useAuth>)

    const unauth = renderHook(() => useLiveTradingMode(), { wrapper: createHarness().wrapper })

    expect(unauth.result.current.authorized).toBe(false)
    expect(getLiveTradingMode).not.toHaveBeenCalled()
  })

  it('fetches durable halt status only when authenticated with STOP_LIVE_TRADING', async () => {
    vi.mocked(useAuth).mockReturnValue({
      isAuthenticated: true,
      user: { effective_permissions: [Permission.STOP_LIVE_TRADING] },
    } as unknown as ReturnType<typeof useAuth>)

    const { wrapper } = createHarness()
    const { result } = renderHook(() => useLiveHaltStatus(), { wrapper })

    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(result.current.authorized).toBe(true)
    expect(getLiveHaltStatus).toHaveBeenCalledTimes(1)

    vi.clearAllMocks()
    vi.mocked(useAuth).mockReturnValue({
      isAuthenticated: true,
      user: { effective_permissions: [Permission.READ_SYSTEM_SETTINGS] },
    } as unknown as ReturnType<typeof useAuth>)

    const auditor = renderHook(() => useLiveHaltStatus(), { wrapper: createHarness().wrapper })

    await waitFor(() => expect(auditor.result.current.fetchStatus).toBe('idle'))
    expect(auditor.result.current.authorized).toBe(false)
    expect(getLiveHaltStatus).not.toHaveBeenCalled()
  })

  it('cancels a delayed bootstrap GET on fence advance, ignores its late released response, and accepts post-event latched or failed replacement reads', async () => {
    vi.mocked(useAuth).mockReturnValue({
      isAuthenticated: true,
      user: { effective_permissions: [Permission.STOP_LIVE_TRADING] },
    } as unknown as ReturnType<typeof useAuth>)

    let resolveFirst!: (val: LiveHaltStatusReadResult) => void
    let resolveSecond!: (val: LiveHaltStatusReadResult) => void
    let rejectThird!: (err: Error) => void
    const signals: Array<AbortSignal | undefined> = []

    vi.mocked(getLiveHaltStatus)
      .mockImplementationOnce(signal => {
        signals.push(signal)

        return new Promise<LiveHaltStatusReadResult>(resolve => {
          resolveFirst = resolve
        })
      })
      .mockImplementationOnce(signal => {
        signals.push(signal)

        return new Promise<LiveHaltStatusReadResult>(resolve => {
          resolveSecond = resolve
        })
      })
      .mockImplementationOnce(signal => {
        signals.push(signal)

        return new Promise<LiveHaltStatusReadResult>((_resolve, reject) => {
          rejectThird = reject
        })
      })

    const { queryClient, wrapper } = createHarness()
    const { result } = renderHook(() => useLiveHaltStatus(), { wrapper })

    await waitFor(() => expect(getLiveHaltStatus).toHaveBeenCalledTimes(1))

    act(() => {
      fenceLiveHaltReads(queryClient, { refetch: true })
    })

    await waitFor(() => expect(getLiveHaltStatus).toHaveBeenCalledTimes(2))
    expect(signals[0]?.aborted).toBe(true)

    await act(async () => {
      resolveFirst({ report: makeSweepReport(false), readStartedAt: Date.now(), epoch: 0 })
      await Promise.resolve()
    })

    const duringReplacement = deriveHaltLatchDisplay(
      {
        authorized: result.current.authorized,
        isPending: result.current.isPending,
        isFetching: result.current.isFetching,
        data: result.current.data,
        error: result.current.error,
      },
      Date.now(),
      useLiveHaltFenceStore.getState().epoch
    )

    expect(duringReplacement.status).toBe('unknown')

    await act(async () => {
      resolveSecond({ report: makeSweepReport(true), readStartedAt: Date.now(), epoch: 1 })
      await Promise.resolve()
    })

    await waitFor(() => expect(result.current.data?.report.state.latched).toBe(true))

    act(() => {
      fenceLiveHaltReads(queryClient, { refetch: true })
    })

    await waitFor(() => expect(getLiveHaltStatus).toHaveBeenCalledTimes(3))

    await act(async () => {
      rejectThird(new Error('replacement read failed'))
      await Promise.resolve()
    })

    await waitFor(() => expect(result.current.isError).toBe(true))
    const afterFailedReplacement = deriveHaltLatchDisplay(
      {
        authorized: result.current.authorized,
        isPending: result.current.isPending,
        isFetching: result.current.isFetching,
        data: result.current.data,
        error: result.current.error,
      },
      Date.now(),
      useLiveHaltFenceStore.getState().epoch
    )

    expect(afterFailedReplacement).toEqual({
      status: 'unknown',
      unknownReason: 'failed',
      fetchedAt: null,
      report: null,
    })
  })
})
