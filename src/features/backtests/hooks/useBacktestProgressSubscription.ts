import { useEffect, useRef, useState } from 'react'
import { useWebSocketStore } from '../../../stores/websocket'
import { useAuthStore } from '../../../stores/auth'
import type { BacktestProgressData } from '../../../types/ws'

export type BacktestProgressSnapshot = BacktestProgressData

const TERMINAL_PROGRESS_EVENTS = new Set<BacktestProgressData['event']>([
  'completed',
  'failed',
  'cancelled',
])

/**
 * Live backtest progress subscription.
 *
 * Owns the WS subscription lifecycle scoped to a single
 * (wallet, run) pair. Subscribes to the 4-segment topic prefix
 * `backtest.{wallet}.{run}.` on mount; unsubscribes on unmount.
 *
 * The wallet is read from `useAuth().user.active_wallet_public_id`
 * — the SAME field the backend authorises against (round-tripped
 * through JWT claims via /auth/refresh). When the field is `null`
 * the hook no-ops so the subscribe call never reaches the bridge
 * (server would deny anyway).
 *
 * Invokes `onTerminalEvent` when a scoped terminal event (`completed`,
 * `failed`, or `cancelled`) arrives so callers can refetch persisted
 * run details even after a bounded polling window expires.
 *
 * Returns the latest progress snapshot or `null` when no event has
 * been received yet.
 */
export function useBacktestProgressSubscription(
  runPublicId: string | null,
  onTerminalEvent?: () => void
): BacktestProgressSnapshot | null {
  const { wsClient } = useWebSocketStore()
  const walletId = useAuthStore(s => s.user?.active_wallet_public_id ?? null)
  const [snapshot, setSnapshot] = useState<BacktestProgressSnapshot | null>(null)
  const onTerminalEventRef = useRef<(() => void) | undefined>(onTerminalEvent)

  useEffect(() => {
    onTerminalEventRef.current = onTerminalEvent
  }, [onTerminalEvent])

  useEffect(() => {
    if (!wsClient || !runPublicId || !walletId) {
      return
    }

    const prefix = `backtest.${walletId}.${runPublicId}.`

    wsClient.subscribe([prefix])
    const unsubscribeConnection = wsClient.onConnection((connected: boolean) => {
      if (connected) {
        wsClient.subscribe([prefix])
      }
    })
    const unsubscribeProgress = wsClient.onMessage('backtest_progress', message => {
      if (message.type !== 'backtest_progress') return
      const progress: BacktestProgressData = message

      if (progress.run_public_id === runPublicId && progress.wallet_public_id === walletId) {
        setSnapshot(progress)

        if (TERMINAL_PROGRESS_EVENTS.has(progress.event)) {
          onTerminalEventRef.current?.()
        }
      }
    })

    return () => {
      unsubscribeConnection()
      unsubscribeProgress()
      wsClient.unsubscribe([prefix])
    }
  }, [wsClient, runPublicId, walletId])

  if (
    !snapshot ||
    !runPublicId ||
    !walletId ||
    snapshot.run_public_id !== runPublicId ||
    snapshot.wallet_public_id !== walletId
  ) {
    return null
  }

  return snapshot
}
