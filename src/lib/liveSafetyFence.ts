import { create } from 'zustand'
import type { QueryClient } from '@tanstack/react-query'
import { queryKeys } from '../hooks/queries/keys'

interface LiveHaltFenceState {
  epoch: number
  queryEpoch: number
  advance: (syncQueryEpoch: boolean) => number
  syncQueryEpoch: () => number
  reset: () => void
}

/**
 * Monotonic epoch fence guarding account-wide durable live halt reads.
 *
 * ``epoch`` increments synchronously on every ``live_halt_latched`` alert or
 * stop attempt so any older snapshot is immediately demoted to ``unknown``
 * (including while the tab is hidden). ``queryEpoch`` drives the React Query
 * cache key so advancing it mounts a fresh post-event GET immediately even
 * when a previous bootstrap GET is still pending or ignores ``AbortSignal``.
 */
export const useLiveHaltFenceStore = create<LiveHaltFenceState>()(set => ({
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

export const getLiveHaltFenceEpoch = (): number => useLiveHaltFenceStore.getState().epoch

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
