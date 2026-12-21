import { create } from 'zustand'
import type { QueryClient } from '@tanstack/react-query'
import { queryKeys } from '../hooks/queries/keys'

interface LiveSafetyFenceState {
  epoch: number
  queryEpoch: number
  advance: (syncQueryEpoch: boolean) => number
  syncQueryEpoch: () => number
  reset: () => void
}

const createLiveSafetyFenceStore = () =>
  create<LiveSafetyFenceState>()(set => ({
    epoch: 0,
    queryEpoch: 0,
    advance: syncQueryEpoch => {
      let next = 0

      set(state => {
        next = state.epoch + 1

        return {
          epoch: next,
          queryEpoch: syncQueryEpoch ? next : state.queryEpoch,
        }
      })

      return next
    },
    syncQueryEpoch: () => {
      let synced = 0

      set(state => {
        synced = state.epoch

        return { queryEpoch: synced }
      })

      return synced
    },
    reset: () => set({ epoch: 0, queryEpoch: 0 }),
  }))

/**
 * Monotonic epoch fence guarding account-wide durable live halt reads.
 *
 * ``epoch`` increments synchronously on every ``live_halt_latched`` alert,
 * reconnect recovery, or stop attempt so any older snapshot is immediately
 * demoted to ``unknown`` (including while the tab is hidden). ``queryEpoch``
 * drives the React Query cache key so advancing it mounts a fresh post-event
 * GET immediately even when a previous bootstrap GET is still pending or
 * ignores ``AbortSignal``.
 */
export const useLiveHaltFenceStore = createLiveSafetyFenceStore()

/**
 * Monotonic epoch fence guarding account-wide ``live_trading_mode`` reads.
 *
 * Advances on successful ``live_trading_mode`` setting writes or deletes so
 * neither a pending pre-save bootstrap GET nor cached pre-save state can
 * restore a superseded mode ahead of a fresh post-write read.
 */
export const useLiveTradingModeFenceStore = createLiveSafetyFenceStore()

export const getLiveHaltFenceEpoch = (): number => useLiveHaltFenceStore.getState().epoch

export const getLiveTradingModeFenceEpoch = (): number =>
  useLiveTradingModeFenceStore.getState().epoch

/**
 * Advance the live-halt epoch fence and cancel superseded in-flight reads.
 *
 * When ``refetch`` is true, ``queryEpoch`` also advances to the new epoch so
 * mounted ``useLiveHaltStatus`` observers immediately issue a fresh post-event
 * GET under a distinct query key. When ``refetch`` is false (for example while
 * a tab is hidden or while a stop POST is still in flight), ``epoch`` advances
 * to demote cached state to ``unknown`` immediately without issuing a GET yet.
 */
export const fenceLiveHaltReads = (
  queryClient: QueryClient,
  options: { readonly refetch: boolean }
): number => {
  const nextEpoch = useLiveHaltFenceStore.getState().advance(options.refetch)

  queryClient
    .cancelQueries({ queryKey: queryKeys.liveHaltStatus })
    .catch(error => console.error('Failed to cancel fenced live-halt status:', error))

  return nextEpoch
}

/**
 * Synchronize ``queryEpoch`` with ``epoch`` (for example when a hidden tab
 * returns to the foreground) so any deferred post-event GET runs immediately.
 */
export const syncLiveHaltQueryEpoch = (): number =>
  useLiveHaltFenceStore.getState().syncQueryEpoch()

/**
 * Advance the global live-trading-mode epoch fence and cancel superseded
 * in-flight ``GET /api/settings?category=risk`` reads so a fresh post-write
 * read replaces any pending or cached pre-save snapshot.
 */
export const fenceLiveTradingModeReads = (
  queryClient: QueryClient,
  options: { readonly refetch: boolean }
): number => {
  const nextEpoch = useLiveTradingModeFenceStore.getState().advance(options.refetch)

  queryClient
    .cancelQueries({ queryKey: queryKeys.liveTradingMode })
    .catch(error => console.error('Failed to cancel fenced live-trading-mode read:', error))

  return nextEpoch
}
