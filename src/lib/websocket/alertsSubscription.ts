export interface AlertsSubscriptionClient {
  subscribeToAlerts(): void
  unsubscribeFromAlerts(): void
  onConnection(handler: (connected: boolean) => void): () => void
}

interface AlertsLeaseEntry {
  count: number
  unsubscribeConnection: () => void
}

const activeLeases = new WeakMap<AlertsSubscriptionClient, AlertsLeaseEntry>()

/**
 * Acquire a shared ref-counted lease on the ``alerts.`` WebSocket subscription
 * for ``client``.
 *
 * Multiple owners (for example the persistent live-safety shell listener and
 * the Alerts page) can retain ``alerts.`` concurrently without duplicate
 * subscribe frames or premature unsubscribe when a single page unmounts.
 * Re-issues ``subscribeToAlerts()`` on reconnect while at least one lease is
 * active, and unsubscribes only when the final lease is released.
 */
export function retainAlertsSubscription(client: AlertsSubscriptionClient): () => void {
  const existing = activeLeases.get(client)
  let entry: AlertsLeaseEntry

  if (existing) {
    existing.count += 1
    entry = existing
  } else {
    client.subscribeToAlerts()
    const unsubscribeConnection = client.onConnection((connected: boolean) => {
      if (connected) {
        client.subscribeToAlerts()
      }
    })

    entry = { count: 1, unsubscribeConnection }
    activeLeases.set(client, entry)
  }

  let released = false

  return () => {
    if (released) {
      return
    }

    released = true
    entry.count -= 1

    if (entry.count === 0) {
      activeLeases.delete(client)
      entry.unsubscribeConnection()
      client.unsubscribeFromAlerts()
    }
  }
}
