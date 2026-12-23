import { describe, it, expect, vi, beforeEach } from 'vitest'
import * as React from 'react'
import { render, screen, waitFor, act, fireEvent } from '@testing-library/react'
import type { CandleData, CachedCandlesResponse } from '../../types/api'
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { WSDispatcher } from '../../stores/wsDispatcher'
import { apiClient } from '../../lib/apiClient'
import type { WebSocketMessages } from '../../types/ws'
import { MarketChart } from './MarketChart'
import { useAppStore } from '../../stores/app'
import { useAuthStore } from '../../stores/auth'
import type { CandleData as LiveCandleData } from '../../types/ws'
import { useWebSocketStore } from '../../stores/websocket'
import { useMarketStore } from '../../stores/market'
import { makeUserProfile } from '../../test/factories'
import type WebSocketClient from '../../lib/websocket/client'

const mocks = vi.hoisted(() => {
  const handlerRef = { current: null as null | (() => void) }
  const timeScale = {
    getVisibleLogicalRange: vi.fn<() => { from: number; to: number } | null>(() => null),
    setVisibleLogicalRange: vi.fn(),
    fitContent: vi.fn(),
    width: vi.fn(() => 1000),
    subscribeVisibleLogicalRangeChange: vi.fn((cb: () => void) => {
      handlerRef.current = cb
    }),
    unsubscribeVisibleLogicalRangeChange: vi.fn(),
  }
  const series = {
    setData: vi.fn(),
    update: vi.fn(),
    barsInLogicalRange: vi.fn<() => { barsBefore: number; barsAfter: number } | null>(() => ({
      barsBefore: 500,
      barsAfter: 0,
    })),
  }
  const handle = { chart: { timeScale: () => timeScale }, series }

  return { handlerRef, timeScale, series, handle, getCandlesRange: vi.fn() }
})

vi.mock('../../lib/api/market', () => ({ getCandlesRange: mocks.getCandlesRange }))

vi.mock('../../components/LightweightChart', () => ({
  LightweightChart: ({ onChartReady }: { onChartReady?: (handle: unknown) => void }) => {
    React.useEffect(() => {
      onChartReady?.(mocks.handle)

      return () => onChartReady?.(null)
    }, [onChartReady])

    return React.createElement('div', { 'data-testid': 'chart-shell' })
  },
}))

vi.mock('../../components/ui', () => ({
  LoadingSpinner: () => React.createElement('div', { 'data-testid': 'spinner' }),
}))

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: { instrument?: string }) =>
      opts?.instrument === undefined ? key : `${key}:${opts.instrument}`,
  }),
}))

const candleRow = (openAt: string, close = 100): CandleData & LiveCandleData => ({
  type: 'candle',
  sequence_id: 1,
  public_id: 'pid',
  timestamp: openAt,
  session_id: 'sid',
  instrument: 'EUR-USD',
  exchange: 'kraken',
  timeframe: '1m',
  open_at: openAt,
  open: close,
  high: close + 1,
  low: close - 1,
  close,
  volume: 10,
  complete: true,
  origin: 'live',
})

const liveWc = (openAt: string, close = 100) => ({
  openAtMs: Date.parse(openAt),
  open: close,
  high: close + 1,
  low: close - 1,
  close,
  volume: 10,
  complete: false,
})

const deferred = <T,>() => {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })

  return { promise, resolve, reject }
}

const baseProps = {
  exchange: 'kraken',
  instrument: 'EUR-USD',
  timeframe: '1m' as const,
  precision: 4,
  anchorMs: null,
  enabled: true,
}

const candleDispatcher = () => {
  const listeners = new Set<(candle: LiveCandleData) => void>()

  return {
    onLiveCandle: (listener: (candle: LiveCandleData) => void) => {
      listeners.add(listener)

      return () => {
        listeners.delete(listener)
      }
    },
    emit: (candle: LiveCandleData) => listeners.forEach(listener => listener(candle)),
  }
}

describe('MarketChart', () => {
  beforeEach(() => {
    apiClient.setOperatorScope(null)
    apiClient.setWalletScope(null)
    useAppStore.setState({
      asOf: null,
      isTimeTraveling: false,
      currentOperatorPublicId: null,
      currentWalletPublicId: null,
    })
    useAuthStore.setState({ isAuthenticated: true, user: null, csrfToken: null })
    useWebSocketStore.setState({ isConnected: true, wsClient: null })
    useMarketStore.setState({
      selectedExchange: 'kraken',
      selectedInstrument: 'EUR-USD',
      selectedTimeframe: '1m',
    })
    vi.clearAllMocks()
    mocks.handlerRef.current = null
    mocks.timeScale.getVisibleLogicalRange.mockReturnValue(null)
    mocks.series.barsInLogicalRange.mockReturnValue({ barsBefore: 500, barsAfter: 0 })
    mocks.getCandlesRange.mockResolvedValue([])
  })

  it('reconciles a late burst through a small authoritative read and redraws interior bars', async () => {
    let receive: ((candle: LiveCandleData) => void) | undefined
    const dispatcher = {
      onLiveCandle: vi.fn((handler: (candle: LiveCandleData) => void) => {
        receive = handler

        return vi.fn()
      }),
    }
    const rows = [31, 32, 33, 35].map(minute => candleRow(`2026-06-20T00:${minute}:00Z`, minute))
    const corrected = rows.slice(0, 3).map(row => ({
      ...row,
      timestamp: '2026-06-20T00:40:00Z',
      close: row.close + 10,
    }))

    mocks.getCandlesRange.mockResolvedValueOnce(rows).mockResolvedValueOnce(corrected)
    const { rerender } = render(<MarketChart {...baseProps} dispatcher={dispatcher} />)

    await waitFor(() => expect(mocks.series.setData).toHaveBeenCalledTimes(1))
    rerender(
      <MarketChart
        {...baseProps}
        dispatcher={dispatcher}
        liveCandle={liveWc('2026-06-20T00:39:00Z', 39)}
      />
    )
    mocks.timeScale.getVisibleLogicalRange.mockReturnValue({ from: 1, to: 3 })
    act(() => {
      for (const row of corrected) {
        receive?.(row)
        receive?.(row)
      }
    })

    await waitFor(() => expect(mocks.getCandlesRange).toHaveBeenCalledTimes(2))
    const call = mocks.getCandlesRange.mock.calls[1]

    expect(call?.slice(3, 6)).toEqual(['2026-06-20T00:31:00.000Z', '2026-06-20T00:33:59.999Z', 3])
    expect(Date.parse(String(call?.[6]))).toBeGreaterThan(Date.parse('2026-06-20T00:40:00Z'))
    await waitFor(() =>
      expect(mocks.series.setData).toHaveBeenLastCalledWith(
        [41, 42, 43, 35, 39].map((close, index) => ({
          time: Date.parse(`2026-06-20T00:${[31, 32, 33, 35, 39][index]}:00Z`) / 1000,
          open: [31, 32, 33, 35, 39][index],
          high: Number([31, 32, 33, 35, 39][index]) + 1,
          low: Number([31, 32, 33, 35, 39][index]) - 1,
          close,
        }))
      )
    )
    expect(mocks.timeScale.setVisibleLogicalRange).toHaveBeenLastCalledWith({ from: 1, to: 3 })
    expect(mocks.getCandlesRange).toHaveBeenCalledTimes(2)
  })

  it('retains real dispatcher burst hints until the React cache tail actually advances', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const key = ['market', 'cache', 'candles', 'kraken', 'EUR-USD', '1m', 100, null]
    const first = candleRow('2026-10-29T16:36:00Z', 36)
    const seed: CachedCandlesResponse = {
      type: 'cached_candles',
      sequence_id: 0,
      public_id: 'synthetic-cache',
      timestamp: first.timestamp,
      session_id: 'synthetic-cache',
      topic: null,
      payload: {
        candles: [
          {
            open_at_ms: Date.parse(first.open_at),
            timeframe: '1m',
            open: first.open,
            high: first.high,
            low: first.low,
            close: first.close,
            volume: first.volume,
          },
        ],
        sample_count: 1,
        is_warm: true,
        source: 'cache',
      },
    }
    const handlers = new Map<string, (message: WebSocketMessages) => void>()
    const socket = {
      onMessage: (type: string, handler: (message: WebSocketMessages) => void) => {
        handlers.set(type, handler)

        return () => {
          handlers.delete(type)
        }
      },
      onConnection: () => () => {},
      subscribe: vi.fn(),
      getSubscribedTopics: () => [],
      isConnected: () => false,
    } as unknown as WebSocketClient
    const dispatcher = new WSDispatcher({ queryClient })

    queryClient.setQueryData(key, seed)
    dispatcher.attach(socket)
    useWebSocketStore.setState({ wsClient: socket })
    mocks.getCandlesRange
      .mockResolvedValueOnce([first])
      .mockResolvedValueOnce([
        candleRow('2026-10-29T16:37:00Z', 37),
        candleRow('2026-10-29T16:38:00Z', 38),
      ])

    function LiveCacheChart(): React.JSX.Element {
      const { data } = useQuery({ queryKey: key, queryFn: async () => seed, enabled: false })
      const last = data?.payload.candles.at(-1)

      return (
        <MarketChart
          {...baseProps}
          dispatcher={dispatcher}
          liveCandle={
            last
              ? {
                  openAtMs: last.open_at_ms,
                  open: last.open,
                  high: last.high,
                  low: last.low,
                  close: last.close,
                  volume: last.volume,
                  complete: false,
                }
              : null
          }
        />
      )
    }

    const view = render(
      <QueryClientProvider client={queryClient}>
        <LiveCacheChart />
      </QueryClientProvider>
    )

    await waitFor(() => expect(mocks.series.setData).toHaveBeenCalledTimes(1))
    act(() => {
      for (const minute of [39, 38, 37]) {
        handlers.get('candle')?.(candleRow(`2026-10-29T16:${minute}:00Z`, minute))
      }
    })
    await waitFor(() =>
      expect(mocks.series.update).toHaveBeenLastCalledWith(expect.objectContaining({ close: 39 }))
    )
    expect(
      queryClient.getQueryData<CachedCandlesResponse>(key)?.payload.candles.map(row => row.close)
    ).toEqual([36, 39])
    await waitFor(() => expect(mocks.getCandlesRange).toHaveBeenCalledTimes(2))
    expect(mocks.getCandlesRange.mock.calls[1]?.slice(3, 6)).toEqual([
      '2026-10-29T16:37:00.000Z',
      '2026-10-29T16:38:59.999Z',
      2,
    ])
    await waitFor(() =>
      expect(mocks.series.setData).toHaveBeenLastCalledWith(
        [36, 37, 38, 39].map(minute => ({
          time: Date.parse(`2026-10-29T16:${minute}:00Z`) / 1000,
          open: minute,
          high: minute + 1,
          low: minute - 1,
          close: minute,
        }))
      )
    )
    view.unmount()
    dispatcher.detach()
    queryClient.clear()
  })

  it('confirms a missing notified minute through HTTP without inventing its absent neighbor', async () => {
    const dispatcher = candleDispatcher()
    const corrected = candleRow('2026-06-20T00:37:00Z', 137)

    mocks.getCandlesRange
      .mockResolvedValueOnce([candleRow('2026-06-20T00:36:00Z'), candleRow('2026-06-20T00:39:00Z')])
      .mockResolvedValueOnce([corrected])
    render(<MarketChart {...baseProps} dispatcher={dispatcher} />)
    await waitFor(() => expect(mocks.series.setData).toHaveBeenCalledTimes(1))
    act(() => dispatcher.emit(corrected))
    await waitFor(() => expect(mocks.series.setData).toHaveBeenCalledTimes(2))
    expect(
      mocks.series.setData.mock.calls.at(-1)?.[0].map((bar: { time: number }) => bar.time)
    ).toEqual([36, 37, 39].map(minute => Date.parse(`2026-06-20T00:${minute}:00Z`) / 1000))
    const call = mocks.getCandlesRange.mock.calls[1]

    expect(call?.[5]).toBe(1)
    expect(Date.parse(String(call?.[4]))).toBeGreaterThan(Date.parse(String(call?.[3])))
  })

  it.each([
    'global-H',
    'anchor',
    'instrument',
    'exchange',
    'timeframe',
    'disabled',
    'logout',
    'csrf',
    'user',
    'disconnect',
    'socket',
    'market-store',
    'unmount',
  ])('rejects a deferred reconciliation after the %s boundary', async boundary => {
    const dispatcher = candleDispatcher()
    const pending = deferred<CandleData[]>()
    const original = candleRow('2026-06-20T00:31:00Z', 31)
    const corrected = { ...original, close: 131 }

    mocks.getCandlesRange
      .mockResolvedValueOnce([original, candleRow('2026-06-20T00:39:00Z')])
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValue([])
    const view = render(<MarketChart {...baseProps} dispatcher={dispatcher} />)

    await waitFor(() => expect(mocks.series.setData).toHaveBeenCalledTimes(1))
    act(() => dispatcher.emit(corrected))
    await waitFor(() => expect(mocks.getCandlesRange).toHaveBeenCalledTimes(2))
    act(() => {
      if (boundary === 'global-H') useAppStore.getState().setAsOf('2026-06-20T00:30:00Z')
      if (boundary === 'logout') useAuthStore.setState({ isAuthenticated: false })
      if (boundary === 'csrf') useAuthStore.setState({ csrfToken: 'another-session' })
      if (boundary === 'user')
        useAuthStore.setState({
          user: makeUserProfile({ username: 'other', public_id: 'other-user' }),
        })
      if (boundary === 'disconnect') useWebSocketStore.setState({ isConnected: false })
      if (boundary === 'socket')
        useWebSocketStore.setState({ wsClient: { isConnected: () => true } as WebSocketClient })
      if (boundary === 'market-store') useMarketStore.setState({ selectedTimeframe: '5m' })
      if (boundary === 'anchor')
        view.rerender(
          <MarketChart
            {...baseProps}
            dispatcher={dispatcher}
            anchorMs={Date.parse('2026-06-20T00:30:00Z')}
          />
        )
      if (boundary === 'instrument')
        view.rerender(<MarketChart {...baseProps} dispatcher={dispatcher} instrument='ETH-USD' />)
      if (boundary === 'exchange')
        view.rerender(<MarketChart {...baseProps} dispatcher={dispatcher} exchange='polygon' />)
      if (boundary === 'timeframe')
        view.rerender(<MarketChart {...baseProps} dispatcher={dispatcher} timeframe='5m' />)
      if (boundary === 'disabled')
        view.rerender(<MarketChart {...baseProps} dispatcher={dispatcher} enabled={false} />)
      if (boundary === 'unmount') view.unmount()
    })
    await act(async () => {
      await Promise.resolve()
    })
    const draws = mocks.series.setData.mock.calls.length

    await act(async () => {
      pending.resolve([corrected])
      await pending.promise
    })
    expect(mocks.series.setData).toHaveBeenCalledTimes(draws)
    expect(screen.queryByTestId('reconciliation-error')).not.toBeInTheDocument()
  })

  it('does not merge a response when the selected tuple changes before React can clean up', async () => {
    const dispatcher = candleDispatcher()
    const pending = deferred<CandleData[]>()
    const corrected = candleRow('2026-06-20T00:31:00Z', 131)

    mocks.getCandlesRange
      .mockResolvedValueOnce([
        candleRow('2026-06-20T00:31:00Z', 31),
        candleRow('2026-06-20T00:39:00Z'),
      ])
      .mockReturnValueOnce(pending.promise)
    render(<MarketChart {...baseProps} dispatcher={dispatcher} />)
    await waitFor(() => expect(mocks.series.setData).toHaveBeenCalledTimes(1))
    act(() => dispatcher.emit(corrected))
    await waitFor(() => expect(mocks.getCandlesRange).toHaveBeenCalledTimes(2))
    await act(async () => {
      useMarketStore.setState({ selectedInstrument: 'different' })
      pending.resolve([corrected])
      await pending.promise
    })
    expect(mocks.series.setData).toHaveBeenCalledTimes(1)
  })

  it('renders a reconciliation transport error without deleting the existing series', async () => {
    const dispatcher = candleDispatcher()

    mocks.getCandlesRange
      .mockResolvedValueOnce([
        candleRow('2026-06-20T00:31:00Z', 31),
        candleRow('2026-06-20T00:39:00Z'),
      ])
      .mockRejectedValueOnce(new Error('HTTP 503'))
    render(<MarketChart {...baseProps} dispatcher={dispatcher} />)
    await waitFor(() => expect(mocks.series.setData).toHaveBeenCalledTimes(1))
    act(() => dispatcher.emit(candleRow('2026-06-20T00:31:00Z', 131)))
    expect(await screen.findByTestId('reconciliation-error')).toHaveTextContent('HTTP 503')
    expect(mocks.series.setData).toHaveBeenCalledTimes(1)
  })

  it('keeps overflow unresolved and lets the user choose a fresh bounded recent view while fencing old responses', async () => {
    const dispatcher = candleDispatcher()
    const pending = deferred<CandleData[]>()
    const reload = deferred<CandleData[]>()
    const start = Date.parse('2026-06-20T00:00:00Z')
    const fresh = candleRow(
      new Date(Math.floor(Date.now() / 60_000) * 60_000 - 60_000).toISOString(),
      10
    )
    const prior = candleRow(new Date(Date.parse(fresh.open_at) - 60_000).toISOString(), 9)
    const incoming = Array.from({ length: 5002 }, (_, index) =>
      candleRow(new Date(start + (index + 1) * 60_000).toISOString(), index + 1)
    )

    mocks.getCandlesRange
      .mockResolvedValueOnce([
        candleRow(new Date(start).toISOString()),
        candleRow(new Date(start + 6000 * 60_000).toISOString()),
      ])
      .mockReturnValueOnce(pending.promise)
      .mockReturnValueOnce(reload.promise)
      .mockResolvedValue([])
    const view = render(<MarketChart {...baseProps} dispatcher={dispatcher} />)

    await waitFor(() => expect(mocks.series.setData).toHaveBeenCalledTimes(1))
    act(() => incoming.forEach(candle => dispatcher.emit(candle)))
    expect(screen.getByTestId('reconciliation-unresolved')).toHaveTextContent(
      'chart.updatesUnconfirmed'
    )
    await waitFor(() => expect(mocks.getCandlesRange).toHaveBeenCalledTimes(2))
    fireEvent.click(screen.getByRole('button', { name: 'chart.reloadRecent' }))
    await waitFor(() => expect(mocks.getCandlesRange).toHaveBeenCalledTimes(3))
    expect(screen.getByTestId('reconciliation-unresolved')).toBeInTheDocument()
    await act(async () => {
      reload.resolve([prior, fresh])
      await reload.promise
    })
    await waitFor(() => expect(mocks.series.setData).toHaveBeenCalledTimes(2))
    const call = mocks.getCandlesRange.mock.calls[2]

    expect(call?.[5]).toBe(600)
    expect(Date.parse(String(call?.[4])) - Date.parse(String(call?.[3]))).toBe(600 * 60_000)
    expect(call?.[6]).toBe(call?.[4])
    expect(screen.queryByTestId('reconciliation-unresolved')).not.toBeInTheDocument()
    await act(async () => {
      pending.resolve(incoming.slice(1, 33))
      await pending.promise
    })
    expect(mocks.series.setData).toHaveBeenCalledTimes(2)
    expect(screen.queryByTestId('reconciliation-unresolved')).not.toBeInTheDocument()
    mocks.getCandlesRange.mockRejectedValueOnce(new Error('HTTP 503'))
    act(() => dispatcher.emit({ ...prior, close: 19 }))
    expect(await screen.findByTestId('reconciliation-unresolved')).toBeInTheDocument()
    view.rerender(<MarketChart {...baseProps} dispatcher={dispatcher} enabled={false} />)
    view.rerender(<MarketChart {...baseProps} dispatcher={dispatcher} />)
    await waitFor(() => expect(mocks.getCandlesRange).toHaveBeenCalledTimes(5))
    await waitFor(() => expect(mocks.series.setData).toHaveBeenCalledTimes(3))
    expect(screen.getByTestId('reconciliation-unresolved')).toBeInTheDocument()
    view.rerender(<MarketChart {...baseProps} dispatcher={dispatcher} instrument='ETH-USD' />)
    await waitFor(() => expect(mocks.getCandlesRange).toHaveBeenCalledTimes(6))
    expect(mocks.getCandlesRange.mock.calls[5]?.[6]).toBeNull()
    expect(screen.queryByTestId('reconciliation-unresolved')).not.toBeInTheDocument()
  })

  it('keeps the old-view warning when a requested recent view fails and clears it on selection reset', async () => {
    const dispatcher = candleDispatcher()
    const start = Date.parse('2026-06-20T00:00:00Z')

    mocks.getCandlesRange
      .mockResolvedValueOnce([
        candleRow(new Date(start).toISOString()),
        candleRow(new Date(start + 6000 * 60_000).toISOString()),
      ])
      .mockRejectedValueOnce(new Error('HTTP 503'))
      .mockResolvedValue([])
    const view = render(<MarketChart {...baseProps} dispatcher={dispatcher} />)

    await waitFor(() => expect(mocks.series.setData).toHaveBeenCalledTimes(1))
    act(() => {
      for (let minute = 1; minute <= 5001; minute += 1) {
        dispatcher.emit(candleRow(new Date(start + minute * 60_000).toISOString(), minute))
      }
    })
    fireEvent.click(screen.getByRole('button', { name: 'chart.reloadRecent' }))
    expect(await screen.findByTestId('chart-error')).toHaveTextContent('HTTP 503')
    expect(screen.getByTestId('reconciliation-unresolved')).toBeInTheDocument()
    view.rerender(<MarketChart {...baseProps} dispatcher={dispatcher} instrument='ETH-USD' />)
    await waitFor(() => expect(mocks.getCandlesRange).toHaveBeenCalledTimes(3))
    expect(screen.queryByTestId('reconciliation-unresolved')).not.toBeInTheDocument()
    view.rerender(<MarketChart {...baseProps} dispatcher={dispatcher} />)
    await waitFor(() => expect(mocks.getCandlesRange).toHaveBeenCalledTimes(4))
    expect(screen.queryByTestId('reconciliation-unresolved')).not.toBeInTheDocument()
  })

  it('fetches initial history by market time and renders the chart', async () => {
    mocks.getCandlesRange.mockResolvedValueOnce([candleRow('2026-06-20T00:00:00Z')])
    render(<MarketChart {...baseProps} />)

    await waitFor(() => {
      expect(mocks.series.setData).toHaveBeenCalled()
    })
    expect(screen.getByTestId('chart-shell')).toBeInTheDocument()
    expect(screen.queryByTestId('chart-no-data')).not.toBeInTheDocument()
    const call = mocks.getCandlesRange.mock.calls[0]

    expect(call?.[0]).toBe('EUR-USD')
    expect(call?.[1]).toBe('kraken')
    expect(call?.[2]).toBe('1m')
    expect(call?.[5]).toBe(600)
  })

  it('anchors the initial window at anchorMs when scrubbed', async () => {
    const anchorMs = Date.parse('2026-06-10T12:00:00Z')

    mocks.getCandlesRange.mockResolvedValueOnce([candleRow('2026-06-10T11:00:00Z')])
    render(<MarketChart {...baseProps} anchorMs={anchorMs} />)

    await waitFor(() => {
      expect(mocks.getCandlesRange).toHaveBeenCalled()
    })
    const call = mocks.getCandlesRange.mock.calls[0]

    expect(call?.[4]).toBe(new Date(anchorMs).toISOString())
  })

  it('reloads the chart at the global knowledge horizon without changing market selection', async () => {
    mocks.getCandlesRange.mockResolvedValue([candleRow('2026-06-10T11:00:00Z')])
    render(<MarketChart {...baseProps} />)
    await waitFor(() => expect(mocks.getCandlesRange).toHaveBeenCalledTimes(1))

    act(() => useAppStore.getState().setAsOf('2026-06-10T12:00:00Z'))

    await waitFor(() => expect(mocks.getCandlesRange).toHaveBeenCalledTimes(2))
    const call = mocks.getCandlesRange.mock.calls.at(-1)

    expect(call?.[4]).toBe('2026-06-10T12:00:00.000Z')
    expect(call?.[6]).toBe('2026-06-10T12:00:00Z')
  })

  it('reloads a fixed business-time anchor when its knowledge horizon changes', async () => {
    const anchorMs = Date.parse('2026-06-09T12:00:00Z')

    useAppStore.setState({ asOf: '2026-06-10T12:00:00Z', isTimeTraveling: true })
    mocks.getCandlesRange.mockResolvedValue([candleRow('2026-06-09T11:00:00Z')])
    render(<MarketChart {...baseProps} anchorMs={anchorMs} />)
    await waitFor(() => expect(mocks.getCandlesRange).toHaveBeenCalledTimes(1))

    act(() => useAppStore.getState().setAsOf('2026-06-11T12:00:00Z'))

    await waitFor(() => expect(mocks.getCandlesRange).toHaveBeenCalledTimes(2))
    const call = mocks.getCandlesRange.mock.calls.at(-1)

    expect(call?.[4]).toBe('2026-06-09T12:00:00.000Z')
    expect(call?.[6]).toBe('2026-06-11T12:00:00Z')
  })

  it('hides the previous horizon while replacement history is pending and returns to live', async () => {
    mocks.getCandlesRange.mockResolvedValue([candleRow('2026-06-10T11:00:00Z')])
    render(<MarketChart {...baseProps} />)
    await waitFor(() =>
      expect(screen.getByTestId('chart-shell').parentElement).toHaveStyle({ visibility: 'visible' })
    )
    const pending = deferred<CandleData[]>()

    mocks.getCandlesRange.mockReturnValueOnce(pending.promise)
    act(() => useAppStore.getState().setAsOf('2026-06-10T12:00:00Z'))
    expect(screen.getByTestId('chart-shell').parentElement).toHaveStyle({ visibility: 'hidden' })
    await act(async () => {
      pending.resolve([candleRow('2026-06-10T11:59:00Z')])
      await pending.promise
    })
    expect(screen.getByTestId('chart-shell').parentElement).toHaveStyle({ visibility: 'visible' })

    act(() => useAppStore.getState().clearAsOf())
    await waitFor(() => expect(mocks.getCandlesRange).toHaveBeenCalledTimes(3))
    expect(mocks.getCandlesRange.mock.calls.at(-1)?.[6]).toBeNull()
  })

  it('bounds a later business anchor by the knowledge horizon', async () => {
    useAppStore.setState({ asOf: '2026-06-10T12:00:00Z', isTimeTraveling: true })
    render(<MarketChart {...baseProps} anchorMs={Date.parse('2026-06-11T12:00:00Z')} />)
    await waitFor(() => expect(mocks.getCandlesRange).toHaveBeenCalled())
    expect(mocks.getCandlesRange.mock.calls[0]?.[4]).toBe('2026-06-10T12:00:00.000Z')
  })

  it('never folds a live candle into a globally historical chart', async () => {
    useAppStore.setState({ asOf: '2026-06-10T12:00:00Z', isTimeTraveling: true })
    mocks.getCandlesRange.mockResolvedValue([candleRow('2026-06-10T11:59:00Z')])
    render(<MarketChart {...baseProps} liveCandle={liveWc('2026-06-20T00:01:00Z')} />)

    await waitFor(() => expect(mocks.series.setData).toHaveBeenCalled())
    expect(mocks.series.update).not.toHaveBeenCalled()
  })

  it('aborts a prior horizon load and discards its late result', async () => {
    const previous = deferred<CandleData[]>()

    mocks.getCandlesRange.mockReturnValueOnce(previous.promise)
    render(<MarketChart {...baseProps} />)
    const previousSignal = mocks.getCandlesRange.mock.calls[0]?.[7] as AbortSignal

    expect(previousSignal.aborted).toBe(false)
    mocks.getCandlesRange.mockResolvedValueOnce([candleRow('2026-06-10T11:00:00Z')])
    act(() => useAppStore.getState().setAsOf('2026-06-10T12:00:00Z'))
    await waitFor(() => expect(mocks.getCandlesRange).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(mocks.series.setData).toHaveBeenCalled())
    expect(previousSignal.aborted).toBe(true)
    mocks.series.setData.mockClear()

    await act(async () => {
      previous.resolve([candleRow('2026-06-20T00:00:00Z')])
      await previous.promise
    })

    expect(mocks.series.setData).not.toHaveBeenCalled()
  })

  describe('pinned candle windows', () => {
    const pin = '2026-06-10T12:00:00Z'

    beforeEach(() => {
      useAuthStore.setState({
        isAuthenticated: true,
        user: makeUserProfile({ username: 'pinned-reader', public_id: 'pinned-reader' }),
      })
      useAppStore.setState({ asOf: pin, isTimeTraveling: true })
      mocks.getCandlesRange.mockResolvedValue([candleRow('2026-06-10T11:00:00Z')])
    })

    it('reuses the exact pinned 1m window after switching to 1h and back', async () => {
      const first = candleRow('2026-06-10T11:59:00Z', 71)
      const second = candleRow('2026-06-10T11:00:00Z', 84)

      mocks.getCandlesRange.mockResolvedValueOnce([first]).mockResolvedValueOnce([second])
      const { rerender } = render(<MarketChart {...baseProps} />)

      await waitFor(() =>
        expect(mocks.series.setData).toHaveBeenLastCalledWith([
          expect.objectContaining({ close: 71 }),
        ])
      )
      rerender(<MarketChart {...baseProps} timeframe='1h' />)
      await waitFor(() =>
        expect(mocks.series.setData).toHaveBeenLastCalledWith([
          expect.objectContaining({ close: 84 }),
        ])
      )
      rerender(<MarketChart {...baseProps} />)
      await waitFor(() =>
        expect(mocks.series.setData).toHaveBeenLastCalledWith([
          expect.objectContaining({ close: 71 }),
        ])
      )

      expect(mocks.getCandlesRange).toHaveBeenCalledTimes(2)
    })

    it.each([
      {
        dimension: 'operator',
        change: () => useAppStore.getState().setCurrentOperatorPublicId('ops-2'),
      },
      {
        dimension: 'wallet',
        change: () => useAppStore.getState().setCurrentWalletPublicId('wallet-2'),
      },
      {
        dimension: 'knowledge time',
        change: () => useAppStore.getState().setAsOf('2026-06-10T12:01:00Z'),
      },
      {
        dimension: 'session',
        change: () => {
          apiClient.advanceSessionEpoch()
          useAuthStore.setState({
            user: makeUserProfile({ username: 'another-reader', public_id: 'another-reader' }),
          })
        },
      },
    ])('loads a fresh window when $dimension changes', async ({ change }) => {
      const { rerender } = render(<MarketChart {...baseProps} />)

      await waitFor(() => expect(mocks.series.setData).toHaveBeenCalled())
      expect(mocks.getCandlesRange).toHaveBeenCalledTimes(1)
      rerender(<MarketChart {...baseProps} timeframe='1h' />)
      await waitFor(() => expect(mocks.getCandlesRange).toHaveBeenCalledTimes(2))
      act(change)
      await waitFor(() => expect(mocks.getCandlesRange).toHaveBeenCalledTimes(3))
      rerender(<MarketChart {...baseProps} />)
      await waitFor(() => expect(mocks.getCandlesRange).toHaveBeenCalledTimes(4))
    })

    it.each([
      {
        context: 'business-time anchor without a knowledge pin',
        asOf: null,
        anchorMs: Date.parse(pin),
      },
      { context: 'future knowledge time', asOf: '2099-06-10T12:00:00Z', anchorMs: null },
      {
        context: 'knowledge time so young that its candles can still arrive',
        asOf: new Date(Date.now() - 60_000).toISOString(),
        anchorMs: null,
      },
    ])('loads again for a $context', async ({ asOf, anchorMs }) => {
      useAppStore.setState({ asOf, isTimeTraveling: asOf !== null })
      const { rerender } = render(<MarketChart {...baseProps} anchorMs={anchorMs} />)

      await waitFor(() => expect(mocks.series.setData).toHaveBeenCalled())
      rerender(<MarketChart {...baseProps} timeframe='1h' anchorMs={anchorMs} />)
      await waitFor(() => expect(mocks.getCandlesRange).toHaveBeenCalledTimes(2))
      rerender(<MarketChart {...baseProps} anchorMs={anchorMs} />)
      await waitFor(() => expect(mocks.getCandlesRange).toHaveBeenCalledTimes(3))
    })

    it('refreshes an expired pinned window', async () => {
      const now = vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-06-11T00:00:00Z'))

      try {
        const { rerender } = render(<MarketChart {...baseProps} />)

        await waitFor(() => expect(mocks.series.setData).toHaveBeenCalled())
        rerender(<MarketChart {...baseProps} timeframe='1h' />)
        await waitFor(() => expect(mocks.getCandlesRange).toHaveBeenCalledTimes(2))
        now.mockReturnValue(Date.parse('2026-06-11T00:01:01Z'))
        rerender(<MarketChart {...baseProps} />)
        await waitFor(() => expect(mocks.getCandlesRange).toHaveBeenCalledTimes(3))
      } finally {
        now.mockRestore()
      }
    })

    it('evicts the oldest pinned window when adding a ninth', async () => {
      const anchor = Date.parse('2026-06-10T11:00:00Z')
      const { rerender } = render(<MarketChart {...baseProps} anchorMs={anchor} />)

      await waitFor(() => expect(mocks.series.setData).toHaveBeenCalled())

      for (let index = 1; index <= 8; index += 1) {
        mocks.series.setData.mockClear()
        rerender(<MarketChart {...baseProps} anchorMs={anchor + index * 60_000} />)
        await waitFor(() => expect(mocks.series.setData).toHaveBeenCalled())
      }

      rerender(<MarketChart {...baseProps} anchorMs={anchor} />)
      await waitFor(() => expect(mocks.getCandlesRange).toHaveBeenCalledTimes(10))
    })

    it('does not request candle history after logout', async () => {
      render(<MarketChart {...baseProps} />)
      await waitFor(() => expect(mocks.series.setData).toHaveBeenCalled())

      act(() => useAuthStore.setState({ isAuthenticated: false, user: null }))

      expect(mocks.getCandlesRange).toHaveBeenCalledTimes(1)
    })

    it('requests a pinned window again after an empty result', async () => {
      mocks.getCandlesRange.mockResolvedValueOnce([])
      const { rerender } = render(<MarketChart {...baseProps} />)

      await waitFor(() => expect(mocks.series.setData).toHaveBeenCalled())
      rerender(<MarketChart {...baseProps} timeframe='1h' />)
      await waitFor(() => expect(mocks.getCandlesRange).toHaveBeenCalledTimes(2))
      rerender(<MarketChart {...baseProps} />)
      await waitFor(() => expect(mocks.getCandlesRange).toHaveBeenCalledTimes(3))
    })

    it.each([
      { scope: 'session', change: () => apiClient.advanceSessionEpoch() },
      { scope: 'wallet', change: () => apiClient.setWalletScope('late-wallet') },
      { scope: 'operator', change: () => apiClient.setOperatorScope('late-operator') },
    ])(
      'discards a response from the old API $scope before it can populate the chart or cache',
      async ({ change }) => {
        const pending = deferred<CandleData[]>()

        mocks.getCandlesRange.mockReturnValueOnce(pending.promise)
        const { rerender } = render(<MarketChart {...baseProps} />)

        await waitFor(() => expect(mocks.getCandlesRange).toHaveBeenCalledTimes(1))
        change()
        await act(async () => {
          pending.resolve([candleRow('2026-06-10T11:59:00Z', 91)])
          await pending.promise
        })

        expect(mocks.series.setData).not.toHaveBeenCalled()
        rerender(<MarketChart {...baseProps} />)
        await waitFor(() => expect(mocks.getCandlesRange).toHaveBeenCalledTimes(2))
      }
    )
  })

  it('folds a live candle into the chart when not scrubbed', async () => {
    mocks.getCandlesRange.mockResolvedValueOnce([candleRow('2026-06-20T00:00:00Z')])
    render(<MarketChart {...baseProps} liveCandle={liveWc('2026-06-20T00:01:00Z')} />)

    await waitFor(() => {
      expect(mocks.series.update).toHaveBeenCalled()
    })
  })

  it('defers live candles until the initial window has loaded', async () => {
    const pending = deferred<CandleData[]>()

    mocks.getCandlesRange.mockReturnValueOnce(pending.promise)
    render(<MarketChart {...baseProps} liveCandle={liveWc('2026-06-20T00:01:00Z')} />)

    expect(mocks.series.update).not.toHaveBeenCalled()
    await act(async () => {
      pending.resolve([candleRow('2026-06-20T00:00:00Z')])
      await pending.promise
    })
    await waitFor(() => {
      expect(mocks.series.update).toHaveBeenCalled()
    })
  })

  it('ignores live candles while scrubbed into the past', async () => {
    mocks.getCandlesRange.mockResolvedValueOnce([candleRow('2026-06-10T00:00:00Z')])
    render(
      <MarketChart
        {...baseProps}
        anchorMs={Date.parse('2026-06-10T12:00:00Z')}
        liveCandle={liveWc('2026-06-10T00:01:00Z')}
      />
    )

    await waitFor(() => {
      expect(mocks.series.setData).toHaveBeenCalled()
    })
    expect(mocks.series.update).not.toHaveBeenCalled()
  })

  it('requests a timeframe switch when zoomed out with auto-LOD on', async () => {
    const onLodTimeframe = vi.fn()

    mocks.getCandlesRange.mockResolvedValueOnce([candleRow('2026-06-20T00:00:00Z')])
    render(<MarketChart {...baseProps} autoLod onLodTimeframe={onLodTimeframe} />)
    await waitFor(() => {
      expect(mocks.series.setData).toHaveBeenCalled()
    })

    mocks.timeScale.getVisibleLogicalRange.mockReturnValue({ from: 0, to: 600 })
    mocks.timeScale.width.mockReturnValue(1000)

    act(() => {
      mocks.handlerRef.current?.()
    })

    expect(onLodTimeframe).toHaveBeenCalledWith('5m')
  })

  it('shows no-data when the initial window is empty', async () => {
    render(<MarketChart {...baseProps} />)

    await waitFor(() => {
      expect(screen.getByTestId('chart-no-data')).toBeInTheDocument()
    })
    expect(screen.getByText('chart.noDataTitle:EUR-USD')).toBeInTheDocument()
  })

  it('does not fetch when disabled', () => {
    render(<MarketChart {...baseProps} enabled={false} />)

    expect(mocks.getCandlesRange).not.toHaveBeenCalled()
    expect(screen.getByTestId('chart-no-data')).toBeInTheDocument()
  })

  it('does not fetch when no instrument is selected', () => {
    render(<MarketChart {...baseProps} instrument={null} />)

    expect(mocks.getCandlesRange).not.toHaveBeenCalled()
  })

  it('shows a spinner while the initial fetch is in flight', async () => {
    const pending = deferred<CandleData[]>()

    mocks.getCandlesRange.mockReturnValueOnce(pending.promise)
    render(<MarketChart {...baseProps} />)

    expect(screen.getByTestId('initial-loading')).toBeInTheDocument()
    await act(async () => {
      pending.resolve([candleRow('2026-06-20T00:00:00Z')])
      await pending.promise
    })
    await waitFor(() => {
      expect(screen.queryByTestId('initial-loading')).not.toBeInTheDocument()
    })
  })

  it('surfaces an initial fetch error', async () => {
    mocks.getCandlesRange.mockRejectedValueOnce(new Error('boom'))
    render(<MarketChart {...baseProps} />)

    await waitFor(() => {
      expect(screen.getByTestId('chart-error')).toBeInTheDocument()
    })
    expect(screen.getByText('chart.errorPrefix boom')).toBeInTheDocument()
  })

  it('falls back to the unknown-error label and stringifies non-errors', async () => {
    mocks.getCandlesRange.mockRejectedValueOnce('')
    render(<MarketChart {...baseProps} />)

    await waitFor(() => {
      expect(screen.getByText('chart.errorPrefix chart.unknownError')).toBeInTheDocument()
    })
  })

  it('loads older history and shifts the viewport when panned to the left edge', async () => {
    mocks.getCandlesRange.mockResolvedValueOnce([candleRow('2026-06-20T00:05:00Z')])
    render(<MarketChart {...baseProps} />)
    await waitFor(() => {
      expect(mocks.series.setData).toHaveBeenCalledTimes(1)
    })

    mocks.timeScale.getVisibleLogicalRange.mockReturnValue({ from: 0, to: 10 })
    mocks.series.barsInLogicalRange.mockReturnValue({ barsBefore: 0, barsAfter: 0 })
    mocks.getCandlesRange.mockResolvedValueOnce([candleRow('2026-06-20T00:00:00Z', 99)])

    await act(async () => {
      mocks.handlerRef.current?.()
      await Promise.resolve()
    })

    await waitFor(() => {
      expect(mocks.series.setData).toHaveBeenCalledTimes(2)
    })
    expect(mocks.timeScale.setVisibleLogicalRange).toHaveBeenCalled()
  })

  it.each([
    { change: 'the slider moves', next: { anchorMs: Date.parse('2026-06-19T00:00:00Z') } },
    { change: 'the timeframe changes', next: { timeframe: '1h' as const } },
    { change: 'the instrument changes', next: { instrument: 'BTC-USD' } },
  ])('cancels an older page and drops its late answer when $change', async ({ next }) => {
    mocks.getCandlesRange.mockResolvedValueOnce([candleRow('2026-06-20T00:05:00Z')])
    const { rerender } = render(<MarketChart {...baseProps} />)

    await waitFor(() => {
      expect(mocks.series.setData).toHaveBeenCalledTimes(1)
    })

    const pending = deferred<CandleData[]>()

    mocks.timeScale.getVisibleLogicalRange.mockReturnValue({ from: 0, to: 10 })
    mocks.series.barsInLogicalRange.mockReturnValue({ barsBefore: 0, barsAfter: 0 })
    mocks.getCandlesRange.mockReturnValueOnce(pending.promise)
    act(() => {
      mocks.handlerRef.current?.()
    })

    const signal = mocks.getCandlesRange.mock.lastCall?.[7] as AbortSignal

    expect(signal.aborted).toBe(false)
    mocks.getCandlesRange.mockResolvedValueOnce([candleRow('2026-06-18T23:59:00Z', 77)])
    rerender(<MarketChart {...baseProps} {...next} />)
    expect(signal.aborted).toBe(true)

    await act(async () => {
      pending.resolve([candleRow('2026-06-20T00:00:00Z', 99)])
      await pending.promise
    })

    expect(mocks.series.setData).toHaveBeenCalledTimes(2)
    expect(mocks.series.setData).toHaveBeenLastCalledWith([expect.objectContaining({ close: 77 })])
  })

  it('shows the older-loading indicator while paging history', async () => {
    mocks.getCandlesRange.mockResolvedValueOnce([candleRow('2026-06-20T00:05:00Z')])
    render(<MarketChart {...baseProps} />)
    await waitFor(() => {
      expect(mocks.series.setData).toHaveBeenCalled()
    })

    const pending = deferred<CandleData[]>()

    mocks.timeScale.getVisibleLogicalRange.mockReturnValue({ from: 0, to: 10 })
    mocks.series.barsInLogicalRange.mockReturnValue({ barsBefore: 0, barsAfter: 0 })
    mocks.getCandlesRange.mockReturnValueOnce(pending.promise)

    act(() => {
      mocks.handlerRef.current?.()
    })

    await waitFor(() => {
      expect(screen.getByTestId('older-loading')).toBeInTheDocument()
    })
    await act(async () => {
      pending.resolve([candleRow('2026-06-20T00:00:00Z', 99)])
      await pending.promise
    })
    await waitFor(() => {
      expect(screen.queryByTestId('older-loading')).not.toBeInTheDocument()
    })
  })

  it('shows a non-blocking error badge when paging older history fails', async () => {
    mocks.getCandlesRange.mockResolvedValueOnce([candleRow('2026-06-20T00:05:00Z')])
    render(<MarketChart {...baseProps} />)
    await waitFor(() => {
      expect(mocks.series.setData).toHaveBeenCalled()
    })

    mocks.timeScale.getVisibleLogicalRange.mockReturnValue({ from: 0, to: 10 })
    mocks.series.barsInLogicalRange.mockReturnValue({ barsBefore: 0, barsAfter: 0 })
    mocks.getCandlesRange.mockRejectedValueOnce(new Error('older boom'))

    await act(async () => {
      mocks.handlerRef.current?.()
      await Promise.resolve()
    })

    await waitFor(() => {
      expect(screen.getByTestId('older-error')).toBeInTheDocument()
    })
    expect(screen.getByTestId('chart-shell')).toBeInTheDocument()
  })

  it('returns no older candles when the instrument has been cleared', async () => {
    mocks.getCandlesRange.mockResolvedValueOnce([candleRow('2026-06-20T00:05:00Z')])
    const { rerender } = render(<MarketChart {...baseProps} />)

    await waitFor(() => {
      expect(mocks.series.setData).toHaveBeenCalled()
    })

    mocks.getCandlesRange.mockClear()
    rerender(<MarketChart {...baseProps} instrument={null} />)
    mocks.timeScale.getVisibleLogicalRange.mockReturnValue({ from: 0, to: 10 })
    mocks.series.barsInLogicalRange.mockReturnValue({ barsBefore: 0, barsAfter: 0 })

    await act(async () => {
      mocks.handlerRef.current?.()
      await Promise.resolve()
    })

    expect(mocks.getCandlesRange).not.toHaveBeenCalled()
  })

  it('detaches and destroys the controller on unmount', async () => {
    mocks.getCandlesRange.mockResolvedValueOnce([candleRow('2026-06-20T00:00:00Z')])
    const { unmount } = render(<MarketChart {...baseProps} />)

    await waitFor(() => {
      expect(mocks.timeScale.subscribeVisibleLogicalRangeChange).toHaveBeenCalled()
    })

    unmount()
    expect(mocks.timeScale.unsubscribeVisibleLogicalRangeChange).toHaveBeenCalled()
  })

  it('ignores an initial result that resolves after unmount', async () => {
    const pending = deferred<CandleData[]>()

    mocks.getCandlesRange.mockReturnValueOnce(pending.promise)
    const { unmount } = render(<MarketChart {...baseProps} />)

    unmount()
    await act(async () => {
      pending.resolve([candleRow('2026-06-20T00:00:00Z')])
      await pending.promise
    })

    expect(mocks.series.setData).not.toHaveBeenCalled()
  })

  it('ignores an initial error that rejects after unmount', async () => {
    const pending = deferred<CandleData[]>()

    mocks.getCandlesRange.mockReturnValueOnce(pending.promise)
    const { unmount } = render(<MarketChart {...baseProps} />)

    unmount()
    await act(async () => {
      pending.reject(new Error('late'))
      await pending.promise.catch(() => undefined)
    })

    expect(screen.queryByTestId('chart-error')).not.toBeInTheDocument()
  })
})
