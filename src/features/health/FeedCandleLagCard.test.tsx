import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, act } from '@testing-library/react'
import { useAppStore } from '../../stores/app'
import { useWebSocketStore } from '../../stores/websocket'
import type { HeartbeatData as WsHeartbeatData } from '../../types/ws.generated'
import { FeedCandleLagCard } from './FeedCandleLagCard'
import {
  LAG_THRESHOLD_SECONDS,
  MAX_READING_GAP_MS,
  projectFeedCandleLagRows,
  recordFeedHeartbeat,
  type FeedObservation,
} from './feedCandleLag'

function buildHeartbeat(overrides: {
  component?: string
  sessionId?: string
  timestamp: string
  completedThrough?: string | null
  consumerLagS?: number | null
  queueDepth?: number | null
  includeTradeCandles?: boolean
}): WsHeartbeatData {
  const includeTradeCandles = overrides.includeTradeCandles ?? true
  const tradeCandles = includeTradeCandles
    ? {
        completed_through:
          overrides.completedThrough === undefined
            ? '2026-12-25T04:00:00Z'
            : overrides.completedThrough,
        ...(overrides.consumerLagS === undefined ? {} : { consumer_lag_s: overrides.consumerLagS }),
        ...(overrides.queueDepth === undefined ? {} : { queue_depth: overrides.queueDepth }),
      }
    : undefined

  return {
    type: 'heartbeat',
    sequence_id: 1,
    public_id: '019dbb34-f439-77bd-afa8-ee5321d60307',
    timestamp: overrides.timestamp,
    session_id: overrides.sessionId ?? 'feed-session-1',
    component: overrides.component ?? 'feed.kraken',
    sequence: 1,
    status: 'healthy',
    lag_ms: 0,
    ...(tradeCandles === undefined ? {} : { meta: { venue: { trade_candles: tradeCandles } } }),
  }
}

describe('feedCandleLag reducer and projection', () => {
  it('shows expected kraken row as no_reading when no heartbeat has arrived', () => {
    const rows = projectFeedCandleLagRows({}, 1_000_000)

    expect(rows).toEqual([
      {
        exchange: 'kraken',
        status: 'no_reading',
        lagSeconds: null,
        completedThrough: null,
        consumerLagSeconds: null,
        queueDepth: null,
      },
    ])
  })

  it('ignores non-feed, multi-segment paper, and non-trade-candle heartbeats', () => {
    let state: Record<string, FeedObservation> = {}

    state = recordFeedHeartbeat(
      state,
      buildHeartbeat({ component: 'executor.kraken', timestamp: '2026-12-25T04:00:10Z' }),
      1_000
    )
    state = recordFeedHeartbeat(
      state,
      buildHeartbeat({ component: 'feed.', timestamp: '2026-12-25T04:00:10Z' }),
      1_000
    )
    state = recordFeedHeartbeat(
      state,
      buildHeartbeat({ component: 'feed.paper.kraken', timestamp: '2026-12-25T04:00:10Z' }),
      1_000
    )
    state = recordFeedHeartbeat(
      state,
      buildHeartbeat({
        component: 'feed.kraken_futures',
        timestamp: '2026-12-25T04:00:10Z',
        includeTradeCandles: false,
      }),
      1_000
    )

    expect(state).toEqual({})
  })

  it('clears observation on missing completed_through, invalid timestamps, or negative lag', () => {
    expect(
      recordFeedHeartbeat(
        {},
        buildHeartbeat({ timestamp: 'not-a-timestamp', completedThrough: null }),
        500
      )
    ).toEqual({})

    let state = recordFeedHeartbeat(
      {},
      buildHeartbeat({
        timestamp: '2026-12-25T04:00:30Z',
        completedThrough: '2026-12-25T04:00:00Z',
      }),
      1_000
    )

    expect(Object.keys(state)).toEqual(['kraken'])

    state = recordFeedHeartbeat(
      state,
      buildHeartbeat({ timestamp: '2026-12-25T04:00:35Z', completedThrough: null }),
      2_000
    )
    expect(state).toEqual({})

    state = recordFeedHeartbeat(
      state,
      buildHeartbeat({
        timestamp: '2026-12-25T04:00:30Z',
        completedThrough: '2026-12-25T04:00:00Z',
      }),
      3_000
    )
    state = recordFeedHeartbeat(
      state,
      buildHeartbeat({
        timestamp: 'not-a-timestamp',
        completedThrough: '2026-12-25T04:00:00Z',
      }),
      4_000
    )
    expect(state).toEqual({})

    state = recordFeedHeartbeat(
      state,
      buildHeartbeat({
        timestamp: '2026-12-25T04:00:10Z',
        completedThrough: '2026-12-25T04:01:00Z',
      }),
      5_000
    )
    expect(state).toEqual({})
  })

  it('tracks healthy, elevated, behind hysteresis, session reset, and stale expiry', () => {
    let state: Record<string, FeedObservation> = {}
    const baseMs = Date.parse('2026-12-25T04:00:00Z')

    state = recordFeedHeartbeat(
      state,
      buildHeartbeat({
        timestamp: new Date(baseMs + 40_000).toISOString(),
        completedThrough: new Date(baseMs).toISOString(),
        consumerLagS: 0.35,
        queueDepth: 4,
      }),
      10_000
    )
    expect(projectFeedCandleLagRows(state, 10_000)[0]?.status).toBe('healthy')
    expect(LAG_THRESHOLD_SECONDS).toBe(180)

    state = recordFeedHeartbeat(
      state,
      buildHeartbeat({
        timestamp: new Date(baseMs + 90_000).toISOString(),
        completedThrough: new Date(baseMs - 120_000).toISOString(),
      }),
      20_000
    )
    expect(projectFeedCandleLagRows(state, 20_000)[0]?.status).toBe('elevated')

    for (let step = 1; step <= 4; step += 1) {
      const readMs = baseMs + 90_000 + step * 30_000

      state = recordFeedHeartbeat(
        state,
        buildHeartbeat({
          timestamp: new Date(readMs).toISOString(),
          completedThrough: new Date(readMs - 210_000).toISOString(),
        }),
        20_000 + step * 30_000
      )
    }

    expect(projectFeedCandleLagRows(state, 140_000)[0]?.status).toBe('behind')

    const waverMs = baseMs + 240_000

    state = recordFeedHeartbeat(
      state,
      buildHeartbeat({
        timestamp: new Date(waverMs).toISOString(),
        completedThrough: new Date(waverMs - 150_000).toISOString(),
      }),
      170_000
    )
    expect(projectFeedCandleLagRows(state, 170_000)[0]?.status).toBe('behind')

    for (let step = 0; step <= 2; step += 1) {
      const caughtMs = waverMs + 30_000 + step * 30_000

      state = recordFeedHeartbeat(
        state,
        buildHeartbeat({
          timestamp: new Date(caughtMs).toISOString(),
          completedThrough: new Date(caughtMs - 60_000).toISOString(),
        }),
        200_000 + step * 30_000
      )
    }

    expect(projectFeedCandleLagRows(state, 260_000)[0]?.status).toBe('healthy')
    expect(projectFeedCandleLagRows(state, 260_000 + MAX_READING_GAP_MS + 1)[0]?.status).toBe(
      'no_reading'
    )

    state = recordFeedHeartbeat(
      state,
      buildHeartbeat({
        sessionId: 'feed-session-2',
        timestamp: new Date(waverMs + 100_000).toISOString(),
        completedThrough: new Date(waverMs + 80_000).toISOString(),
      }),
      300_000
    )
    expect(projectFeedCandleLagRows(state, 300_000)[0]?.lagSeconds).toBe(20)

    state = recordFeedHeartbeat(
      state,
      buildHeartbeat({
        sessionId: 'feed-session-2',
        timestamp: new Date(waverMs + 90_000).toISOString(),
        completedThrough: new Date(waverMs + 80_000).toISOString(),
      }),
      305_000
    )
    expect(projectFeedCandleLagRows(state, 305_000)[0]?.lagSeconds).toBe(10)

    state = recordFeedHeartbeat(
      state,
      buildHeartbeat({
        sessionId: 'feed-session-2',
        timestamp: new Date(waverMs + 200_000).toISOString(),
        completedThrough: new Date(waverMs + 185_000).toISOString(),
      }),
      310_000
    )
    expect(projectFeedCandleLagRows(state, 310_000)[0]?.lagSeconds).toBe(15)
  })
})

describe('FeedCandleLagCard component', () => {
  let heartbeatHandler: ((msg: WsHeartbeatData) => void) | null = null
  let connectionHandler: ((connected: boolean) => void) | null = null
  const mockSubscribe = vi.fn()
  const mockUnsubscribe = vi.fn()

  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-25T04:10:00Z'))
    heartbeatHandler = null
    connectionHandler = null
    mockSubscribe.mockReset()
    mockUnsubscribe.mockReset()
    useAppStore.setState({ isTimeTraveling: false })
    useWebSocketStore.setState({
      wsClient: {
        subscribe: mockSubscribe,
        unsubscribe: mockUnsubscribe,
        onConnection: vi.fn((cb: (connected: boolean) => void) => {
          connectionHandler = cb

          return vi.fn()
        }),
        onMessage: vi.fn((type: string, cb: (msg: WsHeartbeatData) => void) => {
          if (type === 'heartbeat') {
            heartbeatHandler = cb
          }

          return vi.fn()
        }),
      } as never,
    })
  })

  afterEach(() => {
    useWebSocketStore.setState({ wsClient: null })
    useAppStore.setState({ isTimeTraveling: false })
    vi.useRealTimers()
  })

  it('renders No recent reading before heartbeats arrive, updates live, and expires after silence', () => {
    const { unmount } = render(<FeedCandleLagCard />)

    expect(screen.getByText('Candle Build Delay')).toBeInTheDocument()
    expect(screen.getByText('No recent reading')).toBeInTheDocument()
    expect(mockSubscribe).toHaveBeenCalledWith(['system.heartbeats.feed.'])

    act(() => {
      connectionHandler?.(false)
      connectionHandler?.(true)
    })
    expect(mockSubscribe).toHaveBeenCalledTimes(2)

    act(() => {
      heartbeatHandler?.(
        buildHeartbeat({
          timestamp: '2026-12-25T04:10:00Z',
          completedThrough: '2026-12-25T04:09:15Z',
          consumerLagS: 0.4,
          queueDepth: 7,
        })
      )
      heartbeatHandler?.(
        buildHeartbeat({
          component: 'feed.walutomat',
          timestamp: '2026-12-25T04:10:00Z',
          completedThrough: '2026-12-25T04:06:00Z',
          consumerLagS: null,
          queueDepth: null,
        })
      )
    })

    expect(screen.getByText('Healthy')).toBeInTheDocument()
    expect(screen.getByText('Elevated (>3m)')).toBeInTheDocument()
    expect(screen.getByText('45s')).toBeInTheDocument()
    expect(screen.getByText('4.0min')).toBeInTheDocument()
    expect(screen.getByText('0.4s')).toBeInTheDocument()
    expect(screen.getByText('7')).toBeInTheDocument()
    expect(screen.getByText('2026-12-25 04:09:15 UTC')).toBeInTheDocument()

    act(() => {
      vi.advanceTimersByTime(65_000)
    })

    expect(screen.getAllByText('No recent reading').length).toBeGreaterThanOrEqual(2)

    unmount()
    expect(mockUnsubscribe).toHaveBeenCalledWith(['system.heartbeats.feed.'])
  })

  it('skips subscription and shows No recent reading during time travel or behind latch', () => {
    useAppStore.setState({ isTimeTraveling: true })
    const { rerender } = render(<FeedCandleLagCard />)

    expect(mockSubscribe).not.toHaveBeenCalled()
    expect(screen.getByText('No recent reading')).toBeInTheDocument()

    useAppStore.setState({ isTimeTraveling: false })
    rerender(<FeedCandleLagCard />)

    act(() => {
      const base = Date.parse('2026-12-25T04:10:00Z')

      for (let step = 0; step <= 4; step += 1) {
        const readMs = base + step * 30_000

        heartbeatHandler?.(
          buildHeartbeat({
            timestamp: new Date(readMs).toISOString(),
            completedThrough: new Date(readMs - 240_000).toISOString(),
          })
        )
      }
    })

    expect(screen.getByText('Behind')).toBeInTheDocument()
  })
})
