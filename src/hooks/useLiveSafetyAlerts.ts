import { useContext, useEffect } from 'react'
import { QueryClientContext } from '@tanstack/react-query'
import { fenceLiveHaltReads, syncLiveHaltQueryEpoch } from '../lib/liveSafetyFence'
import { queryClient as defaultQueryClient } from '../lib/queryClient'
import { retainAlertsSubscription } from '../lib/websocket/alertsSubscription'
import { useAppStore } from '../stores/app'
import { useAuth } from '../stores/auth'
import { useWebSocketStore } from '../stores/websocket'
import { Permission } from '../types/permissions.generated'
import { isAlertEvent } from '../types/ws'

const hasEffectivePermission = (
  permissions: readonly Permission[] | undefined,
  permission: Permission
): boolean => permissions?.includes(permission) === true

/**
 * Persistent app-shell owner of the ``alerts.`` WebSocket lease for live halt
 * safety updates.
 *
 * Subscribes only when the authenticated principal holds both
 * ``read:notifications`` (required by the WS bridge for ``alerts.``) and
 * ``stop:live_trading`` (required to read ``/api/live-halt/status``). Retains
 * the shared ``alerts.`` lease across route changes, Alerts tab unmounts,
 * WebSocket reconnects, and time-travel mode. When time travel disables the
 * main ``WSDispatcher``, listens solely for ``live_halt_latched`` alert frames
 * so the header safety bar stays live without polluting historical caches.
 */
export function useLiveSafetyAlerts(): void {
  const { isAuthenticated, user } = useAuth()
  const { wsClient } = useWebSocketStore()
  const isTimeTraveling = useAppStore(s => s.isTimeTraveling)
  const queryClient = useContext(QueryClientContext) ?? defaultQueryClient

  const permissions = user?.effective_permissions
  const authorized =
    isAuthenticated &&
    hasEffectivePermission(permissions, Permission.READ_NOTIFICATIONS) &&
    hasEffectivePermission(permissions, Permission.STOP_LIVE_TRADING)

  useEffect(() => {
    if (!authorized || !wsClient) {
      return
    }

    const releaseAlerts = retainAlertsSubscription(wsClient)
    let sawDisconnect = false
    let pendingHiddenSync = false

    const onVisibilityChange = () => {
      if (!document.hidden && pendingHiddenSync) {
        pendingHiddenSync = false
        syncLiveHaltQueryEpoch()
      }
    }

    document.addEventListener('visibilitychange', onVisibilityChange)
    const unsubscribeConnection = wsClient.onConnection((connected: boolean) => {
      if (!connected) {
        sawDisconnect = true

        return
      }

      if (sawDisconnect) {
        sawDisconnect = false

        if (document.hidden) {
          pendingHiddenSync = true
          fenceLiveHaltReads(queryClient, { refetch: false })
        } else {
          fenceLiveHaltReads(queryClient, { refetch: true })
        }
      }
    })

    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange)
      unsubscribeConnection()
      releaseAlerts()
    }
  }, [authorized, wsClient, queryClient])

  useEffect(() => {
    if (!authorized || !wsClient || !isTimeTraveling) {
      return
    }

    let pendingHiddenSync = false

    const onVisibilityChange = () => {
      if (!document.hidden && pendingHiddenSync) {
        pendingHiddenSync = false
        syncLiveHaltQueryEpoch()
      }
    }

    document.addEventListener('visibilitychange', onVisibilityChange)
    const unsubscribeAlert = wsClient.onMessage('alert_event', message => {
      if (!isAlertEvent(message) || message.alert_type !== 'live_halt_latched') {
        return
      }

      if (document.hidden) {
        pendingHiddenSync = true
        fenceLiveHaltReads(queryClient, { refetch: false })
      } else {
        fenceLiveHaltReads(queryClient, { refetch: true })
      }
    })

    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange)
      unsubscribeAlert()
    }
  }, [authorized, wsClient, isTimeTraveling, queryClient])
}
