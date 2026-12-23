import {
  LIVE_SAFETY_CLOCK_TICK_MS,
  deriveHaltLatchDisplay,
  deriveTradingModeDisplay,
  type HaltLatchDisplayState,
  type TradingModeDisplayState,
} from '../lib/liveSafetyTruth'
import { useLiveHaltFenceStore, useLiveTradingModeFenceStore } from '../lib/liveSafetyFence'
import { useLiveHaltStatus, useLiveTradingMode } from './queries/live-safety'
import { useNow } from './useNow'

interface LiveSafety {
  mode: TradingModeDisplayState
  latch: HaltLatchDisplayState
  refetchLatch: ReturnType<typeof useLiveHaltStatus>['refetch']
}

/**
 * The global live trading mode and the durable live halt latch.
 *
 * Each is derived from its own server read and is `unknown` when that read is missing,
 * restricted, stale, fenced, loading or failed. The state ages with a clock, so a component
 * that uses this hook renders every second.
 */
export const useLiveSafety = (): LiveSafety => {
  const now = useNow(LIVE_SAFETY_CLOCK_TICK_MS)
  const modeFenceEpoch = useLiveTradingModeFenceStore(s => s.epoch)
  const haltFenceEpoch = useLiveHaltFenceStore(s => s.epoch)
  const modeQuery = useLiveTradingMode()
  const latchQuery = useLiveHaltStatus()

  const mode = deriveTradingModeDisplay(
    {
      authorized: modeQuery.authorized,
      isPending: modeQuery.isPending,
      isFetching: modeQuery.isFetching,
      data: modeQuery.data,
      error: modeQuery.error,
    },
    now,
    modeFenceEpoch
  )
  const latch = deriveHaltLatchDisplay(
    {
      authorized: latchQuery.authorized,
      isPending: latchQuery.isPending,
      isFetching: latchQuery.isFetching,
      data: latchQuery.data,
      error: latchQuery.error,
    },
    now,
    haltFenceEpoch
  )

  return { mode, latch, refetchLatch: latchQuery.refetch }
}
