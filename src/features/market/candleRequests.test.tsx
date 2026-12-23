import { act, fireEvent, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useEffect } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { apiClient } from '../../lib/apiClient'
import { useAppStore } from '../../stores/app'
import { useAuthStore } from '../../stores/auth'
import { useMarketStore } from '../../stores/market'
import { useWebSocketStore } from '../../stores/websocket'
import { makeUserProfile } from '../../test/factories'
import { MarketData } from './MarketData'

const MINUTE_MS = 60_000
const HOUR_MS = 60 * MINUTE_MS
const DAY_MS = 24 * HOUR_MS
const NOW = Date.parse('2026-12-20T12:50:00.500Z')
const ANSWER_DELAY_MS = 240
const BAR_MS: Record<string, number> = { '1m': MINUTE_MS, '1h': HOUR_MS, '1d': DAY_MS }

/** A chart that keeps bars and a visible range, and reports range changes like the real one. */
const chart = vi.hoisted(() => {
  const handlers = new Set<() => void>()
  const view = {
    bars: [] as { time: number }[],
    range: null as { from: number; to: number } | null,
  }

  const show = (range: { from: number; to: number }): void => {
    view.range = range
    setTimeout(() => handlers.forEach(handler => handler()), 0)
  }

  const timeScale = {
    getVisibleLogicalRange: () => view.range,
    setVisibleLogicalRange: show,
    fitContent: () => show({ from: 0, to: view.bars.length - 1 }),
    width: () => 1000,
    subscribeVisibleLogicalRangeChange: (handler: () => void) => handlers.add(handler),
    unsubscribeVisibleLogicalRangeChange: (handler: () => void) => handlers.delete(handler),
  }
  const series = {
    setData: (bars: { time: number }[]) => {
      view.bars = bars
    },
    update: (bar: { time: number }) => {
      view.bars = [...view.bars.filter(({ time }) => time < bar.time), bar]
    },
    barsInLogicalRange: (range: { from: number; to: number }) => ({
      barsBefore: range.from,
      barsAfter: view.bars.length - 1 - range.to,
    }),
  }

  return { view, show, handle: { chart: { timeScale: () => timeScale }, series } }
})

vi.mock('../../components/LightweightChart', () => ({
  LightweightChart: function FakeChart({
    onChartReady,
  }: {
    onChartReady: (handle: unknown) => void
  }) {
    useEffect(() => {
      onChartReady(chart.handle)

      return () => onChartReady(null)
    }, [onChartReady])

    return <div data-testid='chart' />
  },
}))

interface CandleRequest {
  url: URL
  state: 'pending' | 'answered' | 'cancelled'
}

/** First and last open time of one stretch of the history without a missing candle. */
type Stretch = readonly [firstMs: number, lastMs: number]

let requests: CandleRequest[] = []
let history: Record<string, readonly Stretch[]> = {}

const envelope = (type: string, payload: unknown, extra: object = {}): string =>
  JSON.stringify({
    type,
    sequence_id: 0,
    public_id: 'synthetic',
    timestamp: '2026-01-01T00:00:00Z',
    session_id: 'synthetic',
    payload,
    ...extra,
  })

/** Answer like the backend: the oldest rows of the range first, cut at the limit. */
const answerRange = (params: URLSearchParams): string => {
  const timeframe = params.get('timeframe') as string
  const bar = BAR_MS[timeframe] as number
  const start = Date.parse(params.get('start') as string)
  const end = Date.parse(params.get('end') as string)
  const limit = Number(params.get('limit'))
  const rows: object[] = []

  for (const [firstMs, lastMs] of history[timeframe] ?? []) {
    const skipped = Math.max(0, Math.ceil((start - firstMs) / bar))

    for (
      let open = firstMs + skipped * bar;
      open <= Math.min(lastMs, end) && rows.length < limit;
      open += bar
    ) {
      rows.push({
        type: 'candle',
        sequence_id: 1,
        public_id: 'synthetic',
        timestamp: new Date(open + bar).toISOString(),
        session_id: 'synthetic',
        instrument: params.get('instrument'),
        exchange: params.get('exchange'),
        timeframe,
        open_at: new Date(open).toISOString(),
        open: 100,
        high: 102,
        low: 98,
        close: 101,
        volume: 10,
        complete: true,
        origin: 'live',
      })
    }
  }

  return envelope('candle_list', rows, { count: rows.length })
}

const answer = (url: URL): Response => {
  if (url.pathname === '/api/candles') return new Response(answerRange(url.searchParams))

  if (url.pathname === '/api/candles/cache') {
    return new Response(
      envelope('cached_candles', {
        candles: [],
        sample_count: 0,
        is_warm: false,
        source: 'cache',
      })
    )
  }

  return new Response('{}', { status: 404 })
}

const serve = (input: string, init: RequestInit): Promise<Response> =>
  new Promise((resolve, reject) => {
    const url = new URL(input, 'http://localhost')
    const request: CandleRequest = { url, state: 'pending' }
    const timer = setTimeout(() => {
      request.state = 'answered'
      resolve(answer(url))
    }, ANSWER_DELAY_MS)

    if (url.pathname === '/api/candles') requests.push(request)

    init.signal?.addEventListener('abort', () => {
      clearTimeout(timer)
      if (request.state === 'pending') request.state = 'cancelled'
      reject(new DOMException('cancelled', 'AbortError'))
    })
  })

const wait = (ms: number): Promise<void> =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })

/** Requests as [first instant, last instant, limit] in the order they were sent. */
const ranges = (): (string | null)[][] =>
  requests.map(({ url }) => ['start', 'end', 'limit'].map(name => url.searchParams.get(name)))

const count = (state: CandleRequest['state']): number =>
  requests.filter(request => request.state === state).length

const lastBar = (): string => new Date((chart.view.bars.at(-1)?.time ?? 0) * 1000).toISOString()

/** The older pages and the first window have to join without a missing or a doubled candle. */
const expectBars = (timeframe: string, bars: number): void => {
  const barSeconds = (BAR_MS[timeframe] as number) / 1000
  const stretches = (history[timeframe] ?? []).map(stretch => stretch.map(ms => ms / 1000))
  const times = stretches.flatMap(([first = 0, last = 0]) =>
    Array.from(
      { length: (last - first) / barSeconds + 1 },
      (_, index) => first + index * barSeconds
    )
  )

  expect(chart.view.bars).toHaveLength(bars)
  expect(chart.view.bars.map(({ time }) => time)).toEqual(times.slice(-bars))
}

const showTimeframe = async (timeframe: '1m' | '1h' | '1d'): Promise<void> => {
  act(() => useMarketStore.getState().setSelectedTimeframe(timeframe))
  await wait(5000)
}

const openPage = async (): Promise<void> => {
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MarketData />
    </QueryClientProvider>
  )
  await wait(2000)
}

const lastMinute = NOW - (NOW % MINUTE_MS)
const lastHour = NOW - (NOW % HOUR_MS)

describe('candle requests of the market page', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
    vi.stubGlobal('fetch', serve)
    requests = []
    history = {
      '1m': [[lastMinute - 40 * DAY_MS, lastMinute]],
      '1h': [[lastHour - 400 * DAY_MS, lastHour]],
    }
    chart.view.bars = []
    chart.view.range = null
    apiClient.setOperatorScope(null)
    apiClient.setWalletScope(null)
    apiClient.setTimeTravelAsOf(null)
    useAppStore.setState({ asOf: null, isTimeTraveling: false, locale: 'us' })
    useAuthStore.setState({
      isAuthenticated: true,
      user: makeUserProfile({ username: 'reader', public_id: 'reader' }),
    })
    useWebSocketStore.setState({ isConnected: false, wsClient: null })
    useMarketStore.setState({
      selectedExchange: 'kraken',
      selectedInstrument: 'BTC-EUR',
      selectedTimeframe: '1m',
    })
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('loads one window and the statistics for a drag of eight steps', async () => {
    await openPage()
    fireEvent.click(screen.getByRole('button', { name: '-1d' }))
    await wait(2000)
    requests = []

    const slider = screen.getByRole<HTMLInputElement>('slider')
    const start = Number(slider.value)

    fireEvent.pointerDown(slider, { pointerId: 1, isPrimary: true, button: 0 })

    for (let step = 1; step <= 8; step += 1) {
      fireEvent.change(slider, { target: { value: String(start - step * HOUR_MS) } })
      await wait(36)
    }

    expect(requests).toHaveLength(0)
    fireEvent.pointerUp(slider, { pointerId: 1 })
    await wait(3000)

    expect(count('answered')).toBe(3)
    expect(count('cancelled')).toBe(0)
    expect(lastBar()).toBe('2026-12-19T04:50:00.000Z')
  })

  it('cancels an older page when the slider moves', async () => {
    await openPage()
    fireEvent.click(screen.getByRole('button', { name: '-1d' }))
    await wait(2000)
    requests = []
    act(() => chart.show({ from: 0, to: 119 }))
    await wait(20)

    const slider = screen.getByRole<HTMLInputElement>('slider')

    fireEvent.change(slider, { target: { value: String(Number(slider.value) - HOUR_MS) } })
    await wait(3000)

    expect(requests.map(({ state }) => state)).toEqual([
      'cancelled',
      'answered',
      'answered',
      'answered',
    ])
    expect(chart.view.bars).toHaveLength(600)
    expect(lastBar()).toBe('2026-12-19T11:50:00.000Z')
  })

  it('cancels an older page when the timeframe changes', async () => {
    await openPage()
    requests = []
    act(() => chart.show({ from: 0, to: 119 }))
    await wait(20)
    await showTimeframe('1h')

    expect(requests.map(({ state }) => state)).toEqual(['cancelled', 'answered'])
    expectBars('1h', 600)
  })

  it('needs two requests for a daily chart of a market with little history', async () => {
    history['1d'] = [[Date.parse('2026-07-31T00:00:00Z'), Date.parse('2026-12-20T00:00:00Z')]]
    await openPage()
    requests = []
    await showTimeframe('1d')

    expect(ranges()).toEqual([
      ['2025-04-29T12:50:02.500Z', '2026-12-20T12:50:02.500Z', '600'],
      ['1900-01-01T00:00:00.000Z', '2026-07-30T23:59:59.999Z', '1'],
    ])
    expectBars('1d', 143)
  })

  it('keeps candles behind a closure of 5,370 minutes reachable', async () => {
    const reopened = lastMinute - 300 * MINUTE_MS

    history['1m'] = [
      [lastMinute - 40 * DAY_MS, reopened - 5370 * MINUTE_MS],
      [reopened, lastMinute],
    ]
    await openPage()
    requests = []
    act(() => chart.show({ from: 0, to: 119 }))
    await wait(9000)

    expect(count('answered')).toBe(8)
    expectBars('1m', 932)
  })

  it.each([
    { age: '10 seconds', ageMs: 10_000, windows: 3 },
    { age: 'one hour', ageMs: HOUR_MS, windows: 2 },
  ])(
    'loads $windows windows for 1m, 1h and 1m with a knowledge time $age old',
    async ({ ageMs, windows }) => {
      act(() => useAppStore.getState().setAsOf(new Date(NOW - ageMs).toISOString()))
      await openPage()
      await showTimeframe('1h')
      await showTimeframe('1m')

      expect(ranges().filter(([, , limit]) => limit === '600')).toHaveLength(windows)
    }
  )
})
