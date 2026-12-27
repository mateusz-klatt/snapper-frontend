import { useEffect, useMemo, useState } from 'react'
import { HEARTBEATS_TOPIC_PREFIX } from '../../lib/websocket/topics'
import { useAppStore } from '../../stores/app'
import { useWebSocketStore } from '../../stores/websocket'
import type { HeartbeatData as WsHeartbeatData } from '../../types/ws.generated'

export const LAG_THRESHOLD_SECONDS = 180
const LAG_DURATION_MS = 120_000
const CAUGHT_UP_LAG_SECONDS = 120
const CAUGHT_UP_DURATION_MS = 60_000

export const MAX_READING_GAP_MS = 60_000
const PRUNE_INTERVAL_MS = 5_000
const FEED_COMPONENT_PREFIX = 'feed.'
const EXPECTED_EXCHANGES = ['kraken'] as const

export type FeedCandleLagStatus = 'healthy' | 'elevated' | 'behind' | 'no_reading'

export interface FeedObservation {
  readonly sessionId: string
  readonly readAtMs: number
  readonly receivedAtMs: number
  readonly lagSeconds: number
  readonly completedThrough: string
  readonly consumerLagSeconds: number | null
  readonly queueDepth: number | null
  readonly lateSinceMs: number | null
  readonly levelSinceMs: number | null
  readonly behind: boolean
}

export interface FeedCandleLagRow {
  readonly exchange: string
  readonly status: FeedCandleLagStatus
  readonly lagSeconds: number | null
  readonly completedThrough: string | null
  readonly consumerLagSeconds: number | null
  readonly queueDepth: number | null
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null
}

function extractFeedExchange(component: string): string | null {
  if (!component.startsWith(FEED_COMPONENT_PREFIX)) {
    return null
  }

  const exchange = component.slice(FEED_COMPONENT_PREFIX.length)

  return exchange.length > 0 && !exchange.includes('.') ? exchange : null
}

function dropExchange(
  previous: Record<string, FeedObservation>,
  exchange: string
): Record<string, FeedObservation> {
  if (!(exchange in previous)) {
    return previous
  }

  const copy = { ...previous }

  delete copy[exchange]

  return copy
}

function continuesObservation(
  prior: FeedObservation | undefined,
  sessionId: string,
  readAtMs: number
): prior is FeedObservation {
  if (prior?.sessionId !== sessionId) {
    return false
  }

  const elapsedMs = readAtMs - prior.readAtMs

  return elapsedMs >= 0 && elapsedMs <= MAX_READING_GAP_MS
}

/**
 * Fold one feed heartbeat frame into per-exchange candle-build delay state.
 */
export function recordFeedHeartbeat(
  previous: Record<string, FeedObservation>,
  message: WsHeartbeatData,
  receivedAtMs: number
): Record<string, FeedObservation> {
  const exchange = extractFeedExchange(message.component)

  if (exchange === null) {
    return previous
  }

  const venue = asRecord(asRecord(message.meta)?.venue)
  const tradeCandles = asRecord(venue?.trade_candles)

  if (tradeCandles === null) {
    return previous
  }

  const rawThrough = tradeCandles.completed_through
  const readAtMs = Date.parse(message.timestamp)
  const throughMs = typeof rawThrough === 'string' ? Date.parse(rawThrough) : Number.NaN

  if (Number.isNaN(readAtMs) || Number.isNaN(throughMs) || readAtMs < throughMs) {
    return dropExchange(previous, exchange)
  }

  const completedThrough = new Date(throughMs).toISOString()
  const consumerLagSeconds = Number.isFinite(tradeCandles.consumer_lag_s)
    ? (tradeCandles.consumer_lag_s as number)
    : null
  const queueDepth = Number.isFinite(tradeCandles.queue_depth)
    ? (tradeCandles.queue_depth as number)
    : null
  const prior = previous[exchange]
  const continues = continuesObservation(prior, message.session_id, readAtMs)
  const baseLateSince = continues ? prior.lateSinceMs : null
  const baseLevelSince = continues ? prior.levelSinceMs : null
  let behind = continues ? prior.behind : false
  const lagSeconds = Math.floor((readAtMs - throughMs) / 1000)
  const lateSinceMs = lagSeconds > LAG_THRESHOLD_SECONDS ? (baseLateSince ?? readAtMs) : null
  const levelSinceMs = lagSeconds <= CAUGHT_UP_LAG_SECONDS ? (baseLevelSince ?? readAtMs) : null

  if (lateSinceMs !== null && readAtMs - lateSinceMs >= LAG_DURATION_MS) {
    behind = true
  } else if (levelSinceMs !== null && readAtMs - levelSinceMs >= CAUGHT_UP_DURATION_MS) {
    behind = false
  }

  return {
    ...previous,
    [exchange]: {
      sessionId: message.session_id,
      readAtMs,
      receivedAtMs,
      lagSeconds,
      completedThrough,
      consumerLagSeconds,
      queueDepth,
      lateSinceMs,
      levelSinceMs,
      behind,
    },
  }
}

/**
 * Project current observations into sorted operator rows, marking silent feeds `no_reading`.
 */
export function projectFeedCandleLagRows(
  observations: Record<string, FeedObservation>,
  nowMs: number
): FeedCandleLagRow[] {
  const exchanges = Array.from(new Set([...EXPECTED_EXCHANGES, ...Object.keys(observations)])).sort(
    (a, b) => a.localeCompare(b)
  )

  return exchanges.map(exchange => {
    const obs = observations[exchange]

    if (obs === undefined || nowMs - obs.receivedAtMs > MAX_READING_GAP_MS) {
      return {
        exchange,
        status: 'no_reading',
        lagSeconds: null,
        completedThrough: null,
        consumerLagSeconds: null,
        queueDepth: null,
      }
    }

    let status: FeedCandleLagStatus = 'healthy'

    if (obs.behind) {
      status = 'behind'
    } else if (obs.lateSinceMs !== null) {
      status = 'elevated'
    }

    return {
      exchange,
      status,
      lagSeconds: obs.lagSeconds,
      completedThrough: obs.completedThrough,
      consumerLagSeconds: obs.consumerLagSeconds,
      queueDepth: obs.queueDepth,
    }
  })
}

/**
 * Subscribe to live heartbeats and expose per-exchange candle-build delay rows.
 *
 * The server accepts prefix subscriptions for registered roots only and rejects
 * ``system.heartbeats.feed.``, so the whole heartbeat root is requested and
 * components other than feeds are ignored.
 */
export function useFeedCandleLag(): FeedCandleLagRow[] {
  const wsClient = useWebSocketStore(s => s.wsClient)
  const isTimeTraveling = useAppStore(s => s.isTimeTraveling)
  const [observations, setObservations] = useState<Record<string, FeedObservation>>({})
  const [nowMs, setNowMs] = useState<number>(() => Date.now())

  useEffect(() => {
    if (isTimeTraveling || !wsClient) {
      return
    }

    const topics = [HEARTBEATS_TOPIC_PREFIX]

    wsClient.subscribe(topics)
    const unsubscribeConnection = wsClient.onConnection((connected: boolean) => {
      if (connected) {
        wsClient.subscribe(topics)
      }
    })
    const unsubscribeHeartbeat = wsClient.onMessage('heartbeat', message => {
      const received = Date.now()

      setNowMs(received)
      setObservations(prev => recordFeedHeartbeat(prev, message, received))
    })
    const timer = setInterval(() => {
      setNowMs(Date.now())
    }, PRUNE_INTERVAL_MS)

    return () => {
      clearInterval(timer)
      unsubscribeConnection()
      unsubscribeHeartbeat()
      wsClient.unsubscribe(topics)
    }
  }, [wsClient, isTimeTraveling])

  return useMemo(
    () =>
      isTimeTraveling
        ? projectFeedCandleLagRows({}, nowMs)
        : projectFeedCandleLagRows(observations, nowMs),
    [isTimeTraveling, observations, nowMs]
  )
}
