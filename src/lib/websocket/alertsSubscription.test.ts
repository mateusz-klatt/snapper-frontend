import { describe, expect, it, vi } from 'vitest'
import { retainAlertsSubscription, type AlertsSubscriptionClient } from './alertsSubscription'

type ConnectionHandler = (connected: boolean) => void

function buildMockClient() {
  let connectionHandler: ConnectionHandler | null = null
  const unsubscribeConnection = vi.fn(() => {
    connectionHandler = null
  })
  const client: AlertsSubscriptionClient = {
    subscribeToAlerts: vi.fn(),
    unsubscribeFromAlerts: vi.fn(),
    onConnection: vi.fn((handler: ConnectionHandler) => {
      connectionHandler = handler

      return unsubscribeConnection
    }),
  }

  return {
    client,
    triggerConnection: (connected: boolean) => connectionHandler?.(connected),
    unsubscribeConnection,
  }
}

describe('retainAlertsSubscription', () => {
  it('ref-counts concurrent leases, avoids duplicate subscribes, keeps reconnect active across partial release, and unsubscribes on final release', () => {
    const { client, triggerConnection, unsubscribeConnection } = buildMockClient()

    const releaseShell = retainAlertsSubscription(client)

    expect(client.subscribeToAlerts).toHaveBeenCalledTimes(1)
    expect(client.onConnection).toHaveBeenCalledTimes(1)

    const releasePage = retainAlertsSubscription(client)

    expect(client.subscribeToAlerts).toHaveBeenCalledTimes(1)
    expect(client.onConnection).toHaveBeenCalledTimes(1)

    releasePage()
    releasePage()
    expect(client.unsubscribeFromAlerts).not.toHaveBeenCalled()
    expect(unsubscribeConnection).not.toHaveBeenCalled()

    triggerConnection(false)
    expect(client.subscribeToAlerts).toHaveBeenCalledTimes(1)
    triggerConnection(true)
    expect(client.subscribeToAlerts).toHaveBeenCalledTimes(2)

    releaseShell()
    expect(unsubscribeConnection).toHaveBeenCalledTimes(1)
    expect(client.unsubscribeFromAlerts).toHaveBeenCalledTimes(1)

    const releaseAgain = retainAlertsSubscription(client)

    expect(client.subscribeToAlerts).toHaveBeenCalledTimes(3)
    releaseAgain()
    expect(client.unsubscribeFromAlerts).toHaveBeenCalledTimes(2)
  })
})
