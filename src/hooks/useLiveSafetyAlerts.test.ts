import { createElement, type ReactNode } from 'react'
import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAlertsLiveSubscription } from '../features/notifications/hooks/useAlertsLiveSubscription'
import { getLiveHaltStatus } from '../lib/api/live-safety'
import { useLiveHaltFenceStore } from '../lib/liveSafetyFence'
import type WebSocketClient from '../lib/websocket/client'
import { useAppStore } from '../stores/app'
import { useAuth } from '../stores/auth'
import { useWebSocketStore } from '../stores/websocket'
import { WSDispatcher } from '../stores/wsDispatcher'
import type { LiveHaltSweepReport } from '../types/api'
import { Permission, ROLE_PERMISSIONS } from '../types/permissions.generated'
import type { AlertEventData, WebSocketMessages } from '../types/ws'
import { useLiveHaltStatus } from './queries/live-safety'
import { useLiveSafetyAlerts } from './useLiveSafetyAlerts'

vi.mock('../lib/api/live-safety', async importOriginal => {
  const actual = await importOriginal<typeof import('../lib/api/live-safety')>()

  return {
    ...actual,
    getLiveHaltStatus: vi.fn(),
  }
})

vi.mock('../stores/auth', () => ({
  useAuth: vi.fn(),
}))

const makeSweepReport = (latched: boolean): LiveHaltSweepReport => ({
  state: {
    latched,
    episode_id: latched ? 'ep-live-1' : null,
    reason: latched ? 'operator stop' : '',
    actor_kind: latched ? 'owner' : 'system',
    actor: latched ? 'owner-1' : 'system',
    latched_at: latched ? '2026-12-20T15:30:00Z' : null,
    changed_at: '2026-12-20T15:30:00Z',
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

const makeAlertFrame = (alertType: string): AlertEventData =>
  ({
    type: 'alert_event',
    sequence_id: 1,
    public_id: `alert-${alertType}-1`,
    timestamp: '2026-12-20T15:30:00Z',
    session_id: 'sess-1',
    user_public_id: 'owner-1',
    operator_public_id: null,
    wallet_public_id: null,
    alert_type: alertType,
    priority: 'critical',
    is_safety_critical: alertType === 'live_halt_latched',
    title: 'Alert',
    body: 'Body',
    payload: null,
    title_loc_key: null,
    title_loc_args: [],
    body_loc_key: null,
    body_loc_args: [],
    dedup_key: null,
    thread_key: null,
    source_topic: null,
  }) as unknown as AlertEventData

function buildSubscriptionGatedBridge() {
  const subscribed = new Set<string>()
  const connectionHandlers = new Set<(connected: boolean) => void>()
  const messageHandlers = new Map<string, Set<(msg: WebSocketMessages) => void>>()
  let connected = true

  const client = {
    isConnected: vi.fn(() => connected),
    getSubscribedTopics: vi.fn(() => Array.from(subscribed)),
    subscribe: vi.fn((topics: string[]) => {
      topics.forEach(t => subscribed.add(t))
    }),
    unsubscribe: vi.fn((topics: string[]) => {
      topics.forEach(t => subscribed.delete(t))
    }),
    subscribeToAlerts: vi.fn(() => {
      subscribed.add('alerts.')
    }),
    unsubscribeFromAlerts: vi.fn(() => {
      subscribed.delete('alerts.')
    }),
    onConnection: vi.fn((handler: (isConn: boolean) => void) => {
      connectionHandlers.add(handler)

      return () => {
        connectionHandlers.delete(handler)
      }
    }),
    onMessage: vi.fn((type: string, handler: (msg: WebSocketMessages) => void) => {
      let set = messageHandlers.get(type)

      if (!set) {
        set = new Set()
        messageHandlers.set(type, set)
      }

      set.add(handler)

      return () => {
        set.delete(handler)
      }
    }),
  }

  return {
    client: client as unknown as WebSocketClient,
    spies: client,
    subscribed,
    setConnected: (next: boolean) => {
      connected = next

      if (!next) {
        subscribed.clear()
      }

      connectionHandlers.forEach(h => h(next))
    },
    publishToSubscribed: (topicPrefix: string, msg: WebSocketMessages): boolean => {
      if (!subscribed.has(topicPrefix)) {
        return false
      }

      messageHandlers.get(msg.type)?.forEach(h => h(msg))

      return true
    },
  }
}

const createHarness = () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client: queryClient }, children)

  return { queryClient, wrapper }
}

const setDocumentHidden = (hidden: boolean) => {
  Object.defineProperty(document, 'hidden', {
    configurable: true,
    value: hidden,
  })
}

describe('useLiveSafetyAlerts', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    setDocumentHidden(false)
    useLiveHaltFenceStore.getState().reset()
    useAppStore.setState({ isTimeTraveling: false, asOf: null })
    useWebSocketStore.setState({ wsClient: null })
    vi.mocked(useAuth).mockReturnValue({
      isAuthenticated: true,
      user: {
        public_id: 'owner-1',
        role: 'admin',
        effective_permissions: [...ROLE_PERMISSIONS.admin],
      },
    } as unknown as ReturnType<typeof useAuth>)
  })

  afterEach(() => {
    setDocumentHidden(false)
  })

  it('does not subscribe to alerts when unauthenticated, missing READ_NOTIFICATIONS, or missing STOP_LIVE_TRADING', () => {
    const bridge = buildSubscriptionGatedBridge()

    useWebSocketStore.setState({ wsClient: bridge.client })

    const deniedPrincipals = [
      { isAuthenticated: false, user: null },
      {
        isAuthenticated: true,
        user: { effective_permissions: [Permission.STOP_LIVE_TRADING] },
      },
      {
        isAuthenticated: true,
        user: { effective_permissions: [...ROLE_PERMISSIONS.auditor] },
      },
      {
        isAuthenticated: true,
        user: { effective_permissions: [...ROLE_PERMISSIONS.operator] },
      },
    ]

    for (const principal of deniedPrincipals) {
      vi.mocked(useAuth).mockReturnValue(principal as unknown as ReturnType<typeof useAuth>)
      const { wrapper } = createHarness()
      const { unmount } = renderHook(() => useLiveSafetyAlerts(), { wrapper })

      expect(bridge.subscribed.has('alerts.')).toBe(false)
      expect(bridge.spies.subscribeToAlerts).not.toHaveBeenCalled()
      unmount()
    }
  })

  it('keeps alerts. subscribed across Orders -> Alerts -> Orders navigation and delivers bridge-gated live_halt_latched to trigger a fresh halt status read', async () => {
    const bridge = buildSubscriptionGatedBridge()

    useWebSocketStore.setState({ wsClient: bridge.client })
    vi.mocked(getLiveHaltStatus)
      .mockResolvedValueOnce({
        report: makeSweepReport(false),
        readStartedAt: Date.now(),
        epoch: 0,
      })
      .mockResolvedValueOnce({
        report: makeSweepReport(true),
        readStartedAt: Date.now(),
        epoch: 1,
      })

    const { queryClient, wrapper } = createHarness()
    const dispatcher = new WSDispatcher({ queryClient, topics: ['portfolio.accounts.'] })

    dispatcher.attach(bridge.client)

    const { result, unmount } = renderHook(
      () => {
        useLiveSafetyAlerts()

        return useLiveHaltStatus()
      },
      { wrapper }
    )

    await waitFor(() => expect(result.current.data?.report.state.latched).toBe(false))
    expect(bridge.subscribed.has('alerts.')).toBe(true)

    const alertsTab = renderHook(() => useAlertsLiveSubscription())

    expect(bridge.subscribed.has('alerts.')).toBe(true)
    alertsTab.unmount()

    expect(bridge.subscribed.has('alerts.')).toBe(true)
    expect(bridge.spies.unsubscribeFromAlerts).not.toHaveBeenCalled()

    act(() => {
      const delivered = bridge.publishToSubscribed('alerts.', makeAlertFrame('live_halt_latched'))

      expect(delivered).toBe(true)
    })

    await waitFor(() => expect(getLiveHaltStatus).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(result.current.data?.report.state.latched).toBe(true))

    dispatcher.detach()
    unmount()
    expect(bridge.subscribed.has('alerts.')).toBe(false)
  })

  it('re-subscribes alerts. and refreshes live halt status after WebSocket disconnect and reconnect (visible and hidden)', () => {
    const bridge = buildSubscriptionGatedBridge()

    useWebSocketStore.setState({ wsClient: bridge.client })
    const { wrapper } = createHarness()
    const { unmount } = renderHook(() => useLiveSafetyAlerts(), { wrapper })

    expect(bridge.subscribed.has('alerts.')).toBe(true)
    expect(useLiveHaltFenceStore.getState().epoch).toBe(0)

    act(() => {
      bridge.setConnected(true)
    })
    expect(useLiveHaltFenceStore.getState().epoch).toBe(0)

    act(() => {
      bridge.setConnected(false)
    })
    expect(bridge.subscribed.has('alerts.')).toBe(false)

    act(() => {
      bridge.setConnected(true)
    })
    expect(bridge.subscribed.has('alerts.')).toBe(true)
    expect(useLiveHaltFenceStore.getState().epoch).toBe(1)
    expect(useLiveHaltFenceStore.getState().queryEpoch).toBe(1)

    setDocumentHidden(true)
    act(() => {
      bridge.setConnected(false)
      bridge.setConnected(true)
    })
    expect(useLiveHaltFenceStore.getState().epoch).toBe(2)
    expect(useLiveHaltFenceStore.getState().queryEpoch).toBe(1)

    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(useLiveHaltFenceStore.getState().queryEpoch).toBe(1)

    setDocumentHidden(false)
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(useLiveHaltFenceStore.getState().queryEpoch).toBe(2)

    unmount()
  })

  it('preserves live halt alert fencing during time travel while ignoring non-halt alerts and handling hidden visibility', () => {
    const bridge = buildSubscriptionGatedBridge()

    useWebSocketStore.setState({ wsClient: bridge.client })
    useAppStore.setState({ isTimeTraveling: true, asOf: '2026-10-01T00:00:00Z' })
    const { wrapper } = createHarness()
    const { unmount } = renderHook(() => useLiveSafetyAlerts(), { wrapper })

    expect(bridge.subscribed.has('alerts.')).toBe(true)

    act(() => {
      bridge.publishToSubscribed('alerts.', makeAlertFrame('order_fill_full'))
      bridge.publishToSubscribed('alerts.', { type: 'alert_event' } as unknown as WebSocketMessages)
    })
    expect(useLiveHaltFenceStore.getState().epoch).toBe(0)

    act(() => {
      bridge.publishToSubscribed('alerts.', makeAlertFrame('live_halt_latched'))
    })
    expect(useLiveHaltFenceStore.getState().epoch).toBe(1)
    expect(useLiveHaltFenceStore.getState().queryEpoch).toBe(1)

    setDocumentHidden(true)
    act(() => {
      bridge.publishToSubscribed('alerts.', makeAlertFrame('live_halt_latched'))
    })
    expect(useLiveHaltFenceStore.getState().epoch).toBe(2)
    expect(useLiveHaltFenceStore.getState().queryEpoch).toBe(1)

    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(useLiveHaltFenceStore.getState().queryEpoch).toBe(1)

    setDocumentHidden(false)
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(useLiveHaltFenceStore.getState().queryEpoch).toBe(2)

    unmount()
  })

  it('falls back safely when rendered without an enclosing QueryClientProvider', () => {
    const { unmount } = renderHook(() => useLiveSafetyAlerts())

    expect(useLiveHaltFenceStore.getState().epoch).toBe(0)
    unmount()
  })
})
