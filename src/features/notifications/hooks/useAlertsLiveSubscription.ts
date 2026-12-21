import { useEffect } from 'react'
import { retainAlertsSubscription } from '../../../lib/websocket/alertsSubscription'
import { useWebSocketStore } from '../../../stores/websocket'

/**
 * Live subscription to the ``alerts.*`` ZMQ topic family for the Alerts tab.
 *
 * Acquires a shared ref-counted lease via ``retainAlertsSubscription`` so
 * mounting or unmounting the Alerts page never clobbers a persistent
 * app-shell live-safety ``alerts.`` lease held by authorized operators.
 */
export function useAlertsLiveSubscription(): void {
  const { wsClient } = useWebSocketStore()

  useEffect(() => {
    if (!wsClient) {
      return
    }

    return retainAlertsSubscription(wsClient)
  }, [wsClient])
}
