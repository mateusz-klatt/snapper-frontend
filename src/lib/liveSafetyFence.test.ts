import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { QueryClient } from '@tanstack/react-query'
import { queryKeys } from '../hooks/queries/keys'
import {
  fenceLiveHaltReads,
  fenceLiveTradingModeReads,
  getLiveHaltFenceEpoch,
  getLiveTradingModeFenceEpoch,
  syncLiveHaltQueryEpoch,
  useLiveHaltFenceStore,
  useLiveTradingModeFenceStore,
} from './liveSafetyFence'

describe('liveSafetyFence', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    useLiveHaltFenceStore.getState().reset()
    useLiveTradingModeFenceStore.getState().reset()
  })

  it('advances both epoch and queryEpoch and cancels superseded live-halt queries when refetch is true', () => {
    const cancelQueries = vi.fn().mockResolvedValue(undefined)
    const queryClient = { cancelQueries } as unknown as QueryClient

    expect(getLiveHaltFenceEpoch()).toBe(0)
    const next = fenceLiveHaltReads(queryClient, { refetch: true })

    expect(next).toBe(1)
    expect(getLiveHaltFenceEpoch()).toBe(1)
    expect(useLiveHaltFenceStore.getState().queryEpoch).toBe(1)
    expect(cancelQueries).toHaveBeenCalledWith({ queryKey: queryKeys.liveHaltStatus })
  })

  it('advances only epoch when refetch is false and syncs queryEpoch later on demand', () => {
    const cancelQueries = vi.fn().mockResolvedValue(undefined)
    const queryClient = { cancelQueries } as unknown as QueryClient

    const next = fenceLiveHaltReads(queryClient, { refetch: false })

    expect(next).toBe(1)
    expect(useLiveHaltFenceStore.getState().epoch).toBe(1)
    expect(useLiveHaltFenceStore.getState().queryEpoch).toBe(0)
    expect(cancelQueries).toHaveBeenCalledWith({ queryKey: queryKeys.liveHaltStatus })

    expect(syncLiveHaltQueryEpoch()).toBe(1)
    expect(useLiveHaltFenceStore.getState().queryEpoch).toBe(1)
  })

  it('fences live-trading-mode reads and cancels superseded risk settings queries', () => {
    const cancelQueries = vi.fn().mockResolvedValue(undefined)
    const queryClient = { cancelQueries } as unknown as QueryClient

    expect(getLiveTradingModeFenceEpoch()).toBe(0)
    const next = fenceLiveTradingModeReads(queryClient, { refetch: true })

    expect(next).toBe(1)
    expect(getLiveTradingModeFenceEpoch()).toBe(1)
    expect(useLiveTradingModeFenceStore.getState().queryEpoch).toBe(1)
    expect(cancelQueries).toHaveBeenCalledWith({ queryKey: queryKeys.liveTradingMode })
  })

  it('logs and swallows rejected cancelQueries promises without throwing', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const cancelQueries = vi
      .fn()
      .mockRejectedValueOnce(new Error('cancel halt boom'))
      .mockRejectedValueOnce(new Error('cancel mode boom'))
    const queryClient = { cancelQueries } as unknown as QueryClient

    fenceLiveHaltReads(queryClient, { refetch: false })
    fenceLiveTradingModeReads(queryClient, { refetch: true })

    await Promise.resolve()
    await Promise.resolve()

    expect(consoleSpy).toHaveBeenCalledTimes(2)
  })
})
