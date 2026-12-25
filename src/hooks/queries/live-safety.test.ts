import { createElement, type ReactNode } from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query'
import {
  resolveLiveHaltPollInterval,
  useLiveHaltStatus,
  useLiveTradingMode,
  useReleaseLiveStop,
  useStopLiveTrading,
} from './live-safety'
import {
  OfflineLiveStopError,
  getLiveHaltStatus,
  getLiveTradingMode,
  isBrowserOffline,
  releaseLiveStop,
  stopLiveTrading,
  type LiveHaltStatusReadResult,
} from '../../lib/api/live-safety'
import {
  fenceLiveHaltReads,
  useLiveHaltFenceStore,
  useLiveTradingModeFenceStore,
} from '../../lib/liveSafetyFence'
import {
  LIVE_SAFETY_POLL_INTERVAL_MS,
  LIVE_SAFETY_UNCONFIRMED_POLL_INTERVAL_MS,
  LIVE_SAFETY_UNCONFIRMED_POLL_WINDOW_MS,
  deriveHaltLatchDisplay,
} from '../../lib/liveSafetyTruth'
import { useAuth } from '../../stores/auth'
import { Permission } from '../../types/permissions.generated'
import type { LiveHaltSweepReport } from '../../types/api'

vi.mock('../../lib/api/live-safety', async importOriginal => {
  const actual = await importOriginal<typeof import('../../lib/api/live-safety')>()

  return {
    ...actual,
    getLiveTradingMode: vi.fn(),
    getLiveHaltStatus: vi.fn(),
    isBrowserOffline: vi.fn(() => false),
    releaseLiveStop: vi.fn(),
    stopLiveTrading: vi.fn(),
  }
})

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
    onlineManager.setOnline(true)
    vi.mocked(isBrowserOffline).mockReturnValue(false)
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

  afterEach(() => {
    onlineManager.setOnline(true)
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

  it('rejects offline stop attempts immediately and never queues or replays a POST on reconnect', async () => {
    onlineManager.setOnline(false)
    vi.mocked(isBrowserOffline).mockReturnValue(true)

    const { wrapper } = createHarness()
    const { result } = renderHook(() => useStopLiveTrading(), { wrapper })

    await expect(result.current.mutateAsync('offline stop')).rejects.toBeInstanceOf(
      OfflineLiveStopError
    )
    expect(stopLiveTrading).not.toHaveBeenCalled()
    expect(useLiveHaltFenceStore.getState().epoch).toBe(0)

    act(() => {
      vi.mocked(isBrowserOffline).mockReturnValue(false)
      onlineManager.setOnline(true)
    })
    await Promise.resolve()

    expect(stopLiveTrading).not.toHaveBeenCalled()

    vi.mocked(stopLiveTrading).mockResolvedValueOnce(makeSweepReport(true))
    await act(async () => {
      await result.current.mutateAsync('fresh online stop')
    })
    expect(stopLiveTrading).toHaveBeenCalledTimes(1)
    expect(stopLiveTrading).toHaveBeenCalledWith('fresh online stop')
  })

  it('sends no release while offline and leaves the last reading of the stop alone', async () => {
    vi.mocked(isBrowserOffline).mockReturnValue(true)

    const { wrapper } = createHarness()
    const { result } = renderHook(() => useReleaseLiveStop(), { wrapper })

    await expect(
      result.current.mutateAsync({ episodeId: 'ep-1', reason: 'Spread is normal again' })
    ).rejects.toBeInstanceOf(OfflineLiveStopError)
    expect(releaseLiveStop).not.toHaveBeenCalled()
    expect(useLiveHaltFenceStore.getState().epoch).toBe(0)
    expect(useLiveTradingModeFenceStore.getState().epoch).toBe(0)
  })

  it.each(['released', 'refused'] as const)(
    'reads the state of the stop again after a release was %s',
    async outcome => {
      vi.mocked(useAuth).mockReturnValue({
        isAuthenticated: true,
        user: { effective_permissions: [Permission.STOP_LIVE_TRADING] },
      } as unknown as ReturnType<typeof useAuth>)
      const release = { episodeId: 'ep-1', reason: 'Spread is normal again' }
      const epochsWhileSending: number[] = []

      vi.mocked(releaseLiveStop).mockImplementationOnce(async () => {
        epochsWhileSending.push(useLiveHaltFenceStore.getState().epoch)

        if (outcome === 'refused') {
          throw new Error('refused')
        }

        return makeSweepReport(false).state
      })

      const { wrapper } = createHarness()
      const { result } = renderHook(
        () => ({ status: useLiveHaltStatus(), release: useReleaseLiveStop() }),
        { wrapper }
      )

      await waitFor(() => expect(getLiveHaltStatus).toHaveBeenCalledTimes(1))
      await act(async () => {
        await result.current.release.mutateAsync(release).catch(() => undefined)
      })

      expect(releaseLiveStop).toHaveBeenCalledTimes(1)
      expect(releaseLiveStop).toHaveBeenCalledWith(release)
      expect(epochsWhileSending).toEqual([1])
      expect(useLiveHaltFenceStore.getState().epoch).toBe(2)
      expect(useLiveTradingModeFenceStore.getState()).toMatchObject({ epoch: 1, queryEpoch: 1 })
      await waitFor(() => expect(getLiveHaltStatus).toHaveBeenCalledTimes(2))
    }
  )

  it('fences delayed bootstrap released GET across stop POST so old GET cannot overwrite post-stop truth', async () => {
    vi.mocked(useAuth).mockReturnValue({
      isAuthenticated: true,
      user: { effective_permissions: [Permission.STOP_LIVE_TRADING] },
    } as unknown as ReturnType<typeof useAuth>)

    let resolveBootstrap!: (val: LiveHaltStatusReadResult) => void
    let resolvePostStop!: (val: LiveHaltStatusReadResult) => void
    const signals: Array<AbortSignal | undefined> = []

    vi.mocked(getLiveHaltStatus)
      .mockImplementationOnce(signal => {
        signals.push(signal)

        return new Promise<LiveHaltStatusReadResult>(resolve => {
          resolveBootstrap = resolve
        })
      })
      .mockImplementationOnce(signal => {
        signals.push(signal)

        return new Promise<LiveHaltStatusReadResult>(resolve => {
          resolvePostStop = resolve
        })
      })
    vi.mocked(stopLiveTrading).mockResolvedValueOnce(makeSweepReport(true))

    const { wrapper } = createHarness()
    const { result } = renderHook(
      () => ({
        status: useLiveHaltStatus(),
        stop: useStopLiveTrading(),
      }),
      { wrapper }
    )

    await waitFor(() => expect(getLiveHaltStatus).toHaveBeenCalledTimes(1))

    await act(async () => {
      await result.current.stop.mutateAsync('operator stop')
    })

    expect(signals[0]?.aborted).toBe(true)
    await waitFor(() => expect(getLiveHaltStatus).toHaveBeenCalledTimes(2))

    await act(async () => {
      resolveBootstrap({ report: makeSweepReport(false), readStartedAt: Date.now(), epoch: 0 })
      await Promise.resolve()
    })

    const beforePostStopResolves = deriveHaltLatchDisplay(
      {
        authorized: result.current.status.authorized,
        isPending: result.current.status.isPending,
        isFetching: result.current.status.isFetching,
        data: result.current.status.data,
        error: result.current.status.error,
      },
      Date.now(),
      useLiveHaltFenceStore.getState().epoch
    )

    expect(beforePostStopResolves.status).toBe('unknown')

    await act(async () => {
      resolvePostStop({
        report: makeSweepReport(true),
        readStartedAt: Date.now(),
        epoch: useLiveHaltFenceStore.getState().epoch,
      })
      await Promise.resolve()
    })

    await waitFor(() => expect(result.current.status.data?.report.state.latched).toBe(true))
  })

  it('demotes pre-attempt released status immediately to unknown when stop POST aborts and post-settlement GET is held', async () => {
    vi.mocked(useAuth).mockReturnValue({
      isAuthenticated: true,
      user: { effective_permissions: [Permission.STOP_LIVE_TRADING] },
    } as unknown as ReturnType<typeof useAuth>)

    vi.mocked(getLiveHaltStatus)
      .mockResolvedValueOnce({
        report: makeSweepReport(false),
        readStartedAt: Date.now(),
        epoch: 0,
      })
      .mockImplementationOnce(() => new Promise<LiveHaltStatusReadResult>(() => undefined))
    vi.mocked(stopLiveTrading).mockRejectedValueOnce(new TypeError('Failed to fetch'))

    const { wrapper } = createHarness()
    const { result } = renderHook(
      () => ({
        status: useLiveHaltStatus(),
        stop: useStopLiveTrading(),
      }),
      { wrapper }
    )

    await waitFor(() => expect(result.current.status.data?.report.state.latched).toBe(false))

    await act(async () => {
      await expect(result.current.stop.mutateAsync('aborted stop')).rejects.toThrow(
        'Failed to fetch'
      )
    })

    await waitFor(() => expect(getLiveHaltStatus).toHaveBeenCalledTimes(2))
    const afterAbortedStop = deriveHaltLatchDisplay(
      {
        authorized: result.current.status.authorized,
        isPending: result.current.status.isPending,
        isFetching: result.current.status.isFetching,
        data: result.current.status.data,
        error: result.current.status.error,
      },
      Date.now(),
      useLiveHaltFenceStore.getState().epoch
    )

    expect(afterAbortedStop.status).toBe('unknown')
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

  it('polls quickly while latched with unconfirmed protection and caps or resets the streak', async () => {
    const t0 = Date.parse('2026-12-20T14:00:00Z')

    expect(resolveLiveHaltPollInterval(false, makeSweepReport(true), t0, t0)).toBe(false)
    expect(resolveLiveHaltPollInterval(true, undefined, t0, t0)).toBe(LIVE_SAFETY_POLL_INTERVAL_MS)
    expect(resolveLiveHaltPollInterval(true, makeSweepReport(false), t0, t0)).toBe(
      LIVE_SAFETY_POLL_INTERVAL_MS
    )
    expect(resolveLiveHaltPollInterval(true, makeSweepReport(true), t0, t0)).toBe(
      LIVE_SAFETY_POLL_INTERVAL_MS
    )

    const unknownReport: LiveHaltSweepReport = {
      ...makeSweepReport(true),
      protection: {
        protective_cancels_state: 'unknown',
        cancelled_protective_orders: null,
        open_positions: null,
      },
    }
    const pendingReport: LiveHaltSweepReport = {
      ...makeSweepReport(true),
      protection: {
        protective_cancels_state: 'pending',
        cancelled_protective_orders: null,
        open_positions: [],
      },
    }
    const knownReport = makeSweepReport(true)

    expect(resolveLiveHaltPollInterval(true, unknownReport, t0, t0 + 10_000)).toBe(
      LIVE_SAFETY_UNCONFIRMED_POLL_INTERVAL_MS
    )
    expect(resolveLiveHaltPollInterval(true, pendingReport, t0, t0 + 10_000)).toBe(
      LIVE_SAFETY_UNCONFIRMED_POLL_INTERVAL_MS
    )
    expect(
      resolveLiveHaltPollInterval(
        true,
        unknownReport,
        t0,
        t0 + LIVE_SAFETY_UNCONFIRMED_POLL_WINDOW_MS
      )
    ).toBe(LIVE_SAFETY_POLL_INTERVAL_MS)
    expect(resolveLiveHaltPollInterval(true, unknownReport, null, t0 + 10_000)).toBe(
      LIVE_SAFETY_POLL_INTERVAL_MS
    )

    const realSetTimeout = globalThis.setTimeout

    vi.useFakeTimers()
    vi.setSystemTime(t0)

    try {
      vi.mocked(useAuth).mockReturnValue({
        isAuthenticated: true,
        user: { effective_permissions: [Permission.STOP_LIVE_TRADING] },
      } as unknown as ReturnType<typeof useAuth>)

      vi.mocked(getLiveHaltStatus)
        .mockResolvedValueOnce({ report: unknownReport, readStartedAt: Date.now(), epoch: 0 })
        .mockResolvedValueOnce({ report: pendingReport, readStartedAt: Date.now(), epoch: 0 })
        .mockResolvedValueOnce({ report: knownReport, readStartedAt: Date.now(), epoch: 0 })
        .mockResolvedValueOnce({ report: unknownReport, readStartedAt: Date.now(), epoch: 0 })
        .mockResolvedValue({ report: unknownReport, readStartedAt: Date.now(), epoch: 0 })

      const { wrapper } = createHarness()
      const { result } = renderHook(() => useLiveHaltStatus(), { wrapper })

      const advanceAndFlush = async (ms: number) => {
        await act(async () => {
          await vi.advanceTimersByTimeAsync(ms)
          await new Promise<void>(resolve => {
            realSetTimeout(resolve, 0)
          })
          await vi.advanceTimersByTimeAsync(1)
        })
      }

      await advanceAndFlush(0)
      expect(getLiveHaltStatus).toHaveBeenCalledTimes(1)
      expect(result.current.data?.report.protection.protective_cancels_state).toBe('unknown')

      await advanceAndFlush(LIVE_SAFETY_UNCONFIRMED_POLL_INTERVAL_MS)
      expect(getLiveHaltStatus).toHaveBeenCalledTimes(2)
      expect(result.current.data?.report.protection.protective_cancels_state).toBe('pending')

      await advanceAndFlush(LIVE_SAFETY_UNCONFIRMED_POLL_INTERVAL_MS)
      expect(getLiveHaltStatus).toHaveBeenCalledTimes(3)
      expect(result.current.data?.report.protection.protective_cancels_state).toBe('known')

      await advanceAndFlush(LIVE_SAFETY_UNCONFIRMED_POLL_INTERVAL_MS)
      expect(getLiveHaltStatus).toHaveBeenCalledTimes(3)

      await advanceAndFlush(LIVE_SAFETY_POLL_INTERVAL_MS - LIVE_SAFETY_UNCONFIRMED_POLL_INTERVAL_MS)
      expect(getLiveHaltStatus).toHaveBeenCalledTimes(4)
      expect(result.current.data?.report.protection.protective_cancels_state).toBe('unknown')

      await advanceAndFlush(LIVE_SAFETY_UNCONFIRMED_POLL_INTERVAL_MS)
      expect(getLiveHaltStatus).toHaveBeenCalledTimes(5)

      vi.setSystemTime(Date.now() + LIVE_SAFETY_UNCONFIRMED_POLL_WINDOW_MS)
      await advanceAndFlush(LIVE_SAFETY_UNCONFIRMED_POLL_INTERVAL_MS)
      const callsAfterCap = vi.mocked(getLiveHaltStatus).mock.calls.length

      await advanceAndFlush(LIVE_SAFETY_UNCONFIRMED_POLL_INTERVAL_MS)
      expect(getLiveHaltStatus).toHaveBeenCalledTimes(callsAfterCap)
    } finally {
      vi.useRealTimers()
    }
  })
})
