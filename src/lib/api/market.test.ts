import { describe, it, expect, vi, beforeEach } from 'vitest'
import { getCookie } from '../utils'
import { apiClient as sharedApiClient } from '../apiClient'
import { LateCandleReconciler } from '../../features/market/lateCandleReconciler'
import type { CandleData } from '../../types/ws'
import {
  getAllConfiguredPairStats,
  getCachedCandles,
  getCachedPairStats,
  getCacheHealth,
  getCandles,
  getCandlesRange,
  getExchanges,
  getExchangeInstruments,
  getExchangeInstrumentsDetail,
  getRelatedInstruments,
  getUnderlyings,
} from './market'

vi.mock('../utils', () => ({
  getCookie: vi.fn(() => 'test-csrf-token'),
}))
vi.mock('../wsTicketCache', () => ({
  storeWsTicket: vi.fn(),
}))

let mockSeqCounter = 0

vi.mock('uuid', () => ({
  v7: vi.fn(() => `00000000-0000-7000-8000-${String(++mockSeqCounter).padStart(12, '0')}`),
}))
vi.mock('../sequenceTracker', () => ({
  getTracker: vi.fn(() => ({
    sessionId: 'test-session-id',
    nextSequence: vi.fn(() => ++mockSeqCounter),
  })),
}))

describe('market API methods', () => {
  const apiClient = sharedApiClient
  let mockFetch: ReturnType<typeof vi.fn>

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getCookie).mockReturnValue('test-csrf')
    mockFetch = vi.fn()
    ;(globalThis as any).fetch = mockFetch
    apiClient.setTimeTravelAsOf(null)
    apiClient.setOperatorScope(null)
    apiClient.setWalletScope(null)
  })

  it('sends a singleton reconciliation through the real API/schema path with positive range and explicit Live H', async () => {
    vi.useFakeTimers()
    vi.setSystemTime('2026-10-29T16:45:00Z')
    const candle: CandleData = {
      type: 'candle',
      sequence_id: 1,
      public_id: 'synthetic-bar',
      timestamp: '2026-10-29T16:40:00Z',
      session_id: 'synthetic-publisher',
      instrument: 'BTC-USD',
      exchange: 'kraken',
      timeframe: '1m',
      open_at: '2026-10-29T16:31:00Z',
      open: 10,
      high: 11,
      low: 9,
      close: 10,
      volume: 1,
      complete: true,
      origin: 'live',
    }
    const apply = vi.fn()
    const onError = vi.fn()
    const reconciler = new LateCandleReconciler({
      instrument: 'BTC-USD',
      exchange: 'kraken',
      timeframe: '1m',
      needsReconciliation: () => true,
      latestOpenMs: () => null,
      isCurrent: () => true,
      apply,
      onError,
      onUnresolved: vi.fn(),
      fetchRange: (start, end, limit, horizon) =>
        getCandlesRange('BTC-USD', 'kraken', '1m', start, end, limit, horizon),
    })

    apiClient.setTimeTravelAsOf('2020-01-01T00:00:00Z')
    mockFetch.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        type: 'candle_list',
        sequence_id: 0,
        public_id: 'synthetic-envelope',
        timestamp: '2026-10-29T16:45:00Z',
        session_id: 'synthetic-api',
        payload: [candle],
        count: 1,
      }),
    })

    try {
      reconciler.notify(candle)
      await vi.advanceTimersByTimeAsync(100)
      const url = new URL(String(mockFetch.mock.calls[0]?.[0]), 'https://example.test')
      const start = url.searchParams.get('start')
      const end = url.searchParams.get('end')

      expect(start).toBe('2026-10-29T16:31:00.000Z')
      expect(end).toBe('2026-10-29T16:31:59.999Z')
      expect(Date.parse(String(start))).toBeLessThan(Date.parse(String(end)))
      expect(url.searchParams.get('limit')).toBe('1')
      expect(url.searchParams.get('as_of')).toBe('2026-10-29T16:45:00.100Z')
      expect(apply).toHaveBeenCalledExactlyOnceWith([expect.objectContaining({ close: 10 })])
      expect(onError).toHaveBeenCalledExactlyOnceWith(null)
    } finally {
      reconciler.destroy()
      apiClient.setTimeTravelAsOf(null)
      vi.useRealTimers()
    }
  })

  it('getCandles returns candle data', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        type: 'candle_list',
        session_id: '',
        sequence_id: 0,
        public_id: 'env-pid',
        timestamp: '2024-01-01T00:00:00Z',
        payload: [
          {
            type: 'candle',
            session_id: '',
            sequence_id: 0,
            public_id: 'cdl-1',
            timestamp: '2024-01-01T00:00:00Z',
            instrument: 'BTC/USD',
            exchange: 'kraken',
            timeframe: '1h',
            open_at: '2024-01-01T00:00:00Z',
            open: 1,
            high: 1.1,
            low: 0.9,
            close: 1.05,
            volume: 1000,
            complete: true,
            origin: 'live',
          },
        ],
        count: 1,
      }),
    })
    const result = await getCandles('BTC/USD', 'kraken', '1h', 50)

    expect(result).toHaveLength(1)
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining('instrument=BTC%2FUSD'),
      expect.any(Object)
    )
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining('exchange=kraken'),
      expect.any(Object)
    )
  })
  it('getCandles returns empty array when payload is empty', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        type: 'candle_list',
        session_id: '',
        sequence_id: 0,
        public_id: 'env-pid',
        timestamp: '2024-01-01T00:00:00Z',
        payload: [],
        count: 0,
      }),
    })
    const result = await getCandles('BTC/USD', 'kraken')

    expect(result).toEqual([])
  })
  it('getCandles throws on non-ok response', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 500,
      statusText: 'Server Error',
    })
    await expect(getCandles('BTC/USD', 'kraken')).rejects.toThrow('HTTP 500: Server Error')
  })
  it('getCandlesRange sends the market-time window and returns candle data', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        type: 'candle_list',
        session_id: '',
        sequence_id: 0,
        public_id: 'env-pid',
        timestamp: '2024-01-01T00:00:00Z',
        payload: [
          {
            type: 'candle',
            session_id: '',
            sequence_id: 0,
            public_id: 'cdl-range',
            timestamp: '2023-01-02T00:00:00Z',
            instrument: 'BTC/USD',
            exchange: 'kraken',
            timeframe: '1d',
            open_at: '2023-01-02T00:00:00Z',
            open: 1,
            high: 1.1,
            low: 0.9,
            close: 1.05,
            volume: 1000,
            complete: true,
            origin: 'live',
          },
        ],
        count: 1,
      }),
    })
    const result = await getCandlesRange(
      'BTC/USD',
      'kraken',
      '1d',
      '2023-01-01T00:00:00.000Z',
      '2023-01-04T00:00:00.000Z',
      500
    )

    expect(result).toHaveLength(1)
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining('start=2023-01-01'),
      expect.any(Object)
    )
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining('end=2023-01-04'),
      expect.any(Object)
    )
  })
  it('getCandlesRange throws on non-ok response', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 500,
      statusText: 'Server Error',
    })
    await expect(
      getCandlesRange('BTC/USD', 'kraken', '1d', '2023-01-01T00:00:00Z', '2023-01-04T00:00:00Z')
    ).rejects.toThrow('HTTP 500: Server Error')
  })
  it.each([
    ['2023-01-05T00:00:00Z', '2023-01-05T00:00:00Z'],
    [null, null],
    [undefined, '2024-01-01T00:00:00Z'],
  ])('pins the range knowledge horizon when explicitly supplied (%s)', async (asOf, expected) => {
    apiClient.setTimeTravelAsOf('2024-01-01T00:00:00Z')
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        type: 'candle_list',
        session_id: '',
        sequence_id: 0,
        public_id: 'range-env',
        timestamp: '2024-01-01T00:00:00Z',
        payload: [],
        count: 0,
      }),
    })

    await getCandlesRange(
      'BTC/USD',
      'kraken',
      '1m',
      '2023-01-01T00:00:00Z',
      '2023-01-02T00:00:00Z',
      1000,
      asOf
    )

    const url = new URL(String(mockFetch.mock.calls[0]?.[0]), 'https://example.test')

    expect(url.searchParams.get('as_of')).toBe(expected)
  })
  it('does not refresh the session for a candle response after its request is aborted', async () => {
    const controller = new AbortController()

    mockFetch.mockResolvedValueOnce({ status: 401, ok: false })
    const pending = getCandlesRange(
      'BTC/USD',
      'kraken',
      '1m',
      '2023-01-01T00:00:00Z',
      '2023-01-02T00:00:00Z',
      600,
      null,
      controller.signal
    )

    controller.abort()
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
    expect(mockFetch).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('/api/candles?'),
      expect.objectContaining({ signal: controller.signal })
    )
  })

  it('getExchanges returns exchange list', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        type: 'exchange_list',
        sequence_id: 0,
        public_id: 'test-pid',
        timestamp: '2024-01-01T00:00:00Z',
        session_id: 'test-sid',
        payload: ['kraken', 'binance'],
        count: 2,
      }),
    })
    const result = await getExchanges()

    expect(result.payload).toEqual(['kraken', 'binance'])
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining('/api/exchanges'),
      expect.any(Object)
    )
  })
  it('getUnderlyings returns the underlying asset list', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        type: 'underlying_asset_list',
        sequence_id: 0,
        public_id: 'test-pid',
        timestamp: '2024-01-01T00:00:00Z',
        session_id: 'test-sid',
        payload: [
          {
            type: 'underlying_asset',
            sequence_id: 0,
            public_id: 'ua-btc',
            timestamp: '2024-01-01T00:00:00Z',
            session_id: 'test-sid',
            ticker: 'BTC',
            name: 'Bitcoin',
            asset_class: 'crypto',
            sector: null,
            description: null,
            instrument_count: 3,
          },
        ],
        count: 1,
      }),
    })
    const result = await getUnderlyings()

    expect(result.payload).toHaveLength(1)
    expect(result.payload[0]?.public_id).toBe('ua-btc')
    expect(result.payload[0]?.ticker).toBe('BTC')
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining('/api/underlyings'),
      expect.any(Object)
    )
  })
  it('getExchangeInstruments returns instruments for exchange', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        type: 'instrument_list',
        sequence_id: 0,
        public_id: 'test-pid',
        timestamp: '2024-01-01T00:00:00Z',
        session_id: 'test-sid',
        payload: ['BTC/USD', 'ETH/USD'],
        count: 2,
      }),
    })
    const result = await getExchangeInstruments('kraken')

    expect(result.payload).toEqual(['BTC/USD', 'ETH/USD'])
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining('/api/exchanges/kraken/instruments'),
      expect.any(Object)
    )
  })
  it('getExchangeInstrumentsDetail returns capability-aware instrument rows', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        type: 'instrument_detail_list',
        sequence_id: 0,
        public_id: 'test-pid',
        timestamp: '2026-04-21T00:00:00Z',
        session_id: 'test-sid',
        payload: [
          {
            type: 'instrument_detail',
            sequence_id: 0,
            public_id: 'row-1',
            timestamp: '2026-04-21T00:00:00Z',
            session_id: 'test-sid',
            instrument_public_id: 'inst-1',
            symbol_public_id: 'sym-1',
            symbol: 'MNQM6-CME',
            exchange: 'kraken_equities',
            can_trade: false,
            can_market_data: true,
            instrument_resolved: true,
            instrument_kind: 'future',
            expiry_at: '2026-06-19T20:00:00Z',
          },
        ],
        count: 1,
      }),
    })
    const result = await getExchangeInstrumentsDetail('kraken_equities')

    expect(result.payload).toHaveLength(1)
    expect(result.payload[0]?.symbol).toBe('MNQM6-CME')
    expect(result.payload[0]?.can_trade).toBe(false)
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining('/api/exchanges/kraken_equities/instruments/detail'),
      expect.any(Object)
    )
  })
  it('getRelatedInstruments returns the grouped payload', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        type: 'related_instruments',
        sequence_id: 0,
        public_id: 'ri-env-1',
        timestamp: '2026-04-21T00:00:00Z',
        session_id: 'test-sid',
        payload: {
          selected: { exchange: 'kraken', native_symbol: 'BTC-USD' },
          underlying: {
            public_id: 'ua-1',
            ticker: 'BTC',
            name: 'Bitcoin',
            asset_class: 'crypto',
            sector: null,
            description: null,
          },
          groups: [
            {
              relationship_type: 'exact',
              label: 'Same underlying',
              items: [
                {
                  type: 'related_instrument',
                  sequence_id: 1,
                  public_id: 'ri-1',
                  timestamp: '2026-04-21T00:00:00Z',
                  session_id: 'test-sid',
                  instrument_public_id: 'inst-btc-kraken',
                  native_symbol: 'BTC-USD',
                  exchange: 'kraken',
                  asset_type: 'crypto',
                  relationship_type: 'exact',
                  contract_family: null,
                  is_selected: true,
                },
              ],
            },
          ],
        },
      }),
    })

    const result = await getRelatedInstruments('kraken', 'BTC-USD')

    expect(result.payload.underlying?.ticker).toBe('BTC')
    expect(result.payload.groups[0]?.items[0]?.is_selected).toBe(true)
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining('/api/instruments/kraken/BTC-USD/related'),
      expect.any(Object)
    )
  })

  it('getRelatedInstruments percent-encodes reserved characters in path params', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        type: 'related_instruments',
        sequence_id: 0,
        public_id: 'ri-env-1',
        timestamp: '2026-04-21T00:00:00Z',
        session_id: 'test-sid',
        payload: {
          selected: { exchange: 'kraken', native_symbol: 'BTC/USD' },
          underlying: null,
          groups: [],
        },
      }),
    })

    await getRelatedInstruments('kraken', 'BTC/USD')

    const requestedUrl = mockFetch.mock.calls[0]?.[0]

    expect(requestedUrl).toContain('/api/instruments/kraken/BTC%2FUSD/related')
    expect(requestedUrl).not.toContain('/api/instruments/kraken/BTC/USD/related')
  })
})

describe('market cache fetchers', () => {
  const apiClient = sharedApiClient
  let mockFetch: ReturnType<typeof vi.fn>

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getCookie).mockReturnValue('test-csrf')
    mockFetch = vi.fn()
    ;(globalThis as any).fetch = mockFetch
    apiClient.setTimeTravelAsOf(null)
    apiClient.setOperatorScope(null)
    apiClient.setWalletScope(null)
  })

  it('getCachedCandles uses default timeframe + limit when omitted', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        type: 'cached_candles',
        sequence_id: 0,
        public_id: 'cc-default',
        timestamp: '2026-05-13T10:00:00Z',
        session_id: 'test-sid',
        payload: { candles: [], sample_count: 0, is_warm: false, source: 'cache' },
      }),
    })

    await getCachedCandles('kraken', 'BTC-USD')

    const requestedUrl = mockFetch.mock.calls[0]?.[0] as string

    expect(requestedUrl).toContain('timeframe=1m')
    expect(requestedUrl).toContain('limit=100')
  })

  it('getCachedCandles hits /api/candles/cache with all params on the query string', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        type: 'cached_candles',
        sequence_id: 0,
        public_id: 'cc-1',
        timestamp: '2026-05-13T10:00:00Z',
        session_id: 'test-sid',
        payload: { candles: [], sample_count: 0, is_warm: false, source: 'cache' },
      }),
    })

    const result = await getCachedCandles('kraken', 'BTC/USD', '1m', 100)

    expect(result.type).toBe('cached_candles')
    const requestedUrl = mockFetch.mock.calls[0]?.[0] as string

    expect(requestedUrl).toContain('/api/candles/cache')
    expect(requestedUrl).toContain('instrument=BTC%2FUSD')
    expect(requestedUrl).toContain('exchange=kraken')
    expect(requestedUrl).toContain('timeframe=1m')
    expect(requestedUrl).toContain('limit=100')
  })

  it('getCachedPairStats encodes all four path params', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        type: 'cached_stats',
        sequence_id: 0,
        public_id: 'cs-1',
        timestamp: '2026-05-13T10:00:00Z',
        session_id: 'test-sid',
        payload: {
          left: 'kraken:BTC-USD',
          right: 'kraken:ETH-USD',
          pearson_r: 0.95,
          pearson_n: 60,
          coint_t: -3.5,
          coint_pvalue: 0.01,
          coint_critical_values: [-3.9, -3.3, -3.0],
          computed_at: '2026-05-13T10:00:00Z',
          sample_count: 60,
          is_warm: true,
        },
      }),
    })

    const result = await getCachedPairStats('kraken', 'BTC-USD', 'kraken', 'ETH-USD')

    expect(result.payload.is_warm).toBe(true)
    const requestedUrl = mockFetch.mock.calls[0]?.[0] as string

    expect(requestedUrl).toContain('/api/market/cache/stats/kraken/BTC-USD/kraken/ETH-USD')
  })

  it('getAllConfiguredPairStats fetches the listed configured-pair envelope', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        type: 'listed_cached_stats',
        sequence_id: 0,
        public_id: 'lcs-1',
        timestamp: '2026-05-18T10:00:00Z',
        session_id: 'test-sid',
        payload: {
          count: 2,
          pairs: [
            {
              left: 'kraken:BTC-USD',
              right: 'kraken:ETH-USD',
              pearson_r: 0.91,
              pearson_n: 96,
              coint_t: -3.91,
              coint_pvalue: 0.032,
              coint_critical_values: [-3.9, -3.3, -3],
              computed_at: '2026-05-18T10:00:00Z',
              sample_count: 96,
              is_warm: true,
            },
            {
              left: 'kraken:BTC-USD',
              right: 'kraken:SOL-USD',
              pearson_r: 0.74,
              pearson_n: 96,
              coint_t: null,
              coint_pvalue: null,
              coint_critical_values: null,
              computed_at: '2026-05-18T10:00:00Z',
              sample_count: 32,
              is_warm: false,
            },
          ],
        },
      }),
    })

    const result = await getAllConfiguredPairStats()

    expect(result.payload.count).toBe(2)
    expect(result.payload.pairs[0]?.coint_pvalue).toBe(0.032)
    const requestedUrl = mockFetch.mock.calls[0]?.[0] as string

    expect(requestedUrl).toContain('/api/market/cache/stats/configured')
  })

  it('getCacheHealth returns the diagnostic envelope', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        type: 'cache_health',
        sequence_id: 0,
        public_id: 'h-1',
        timestamp: '2026-05-13T10:00:00Z',
        session_id: 'test-sid',
        payload: {
          instruments_cached: 7,
          pairs_cached: 2,
          persist_universe_size: 14,
        },
      }),
    })

    const result = await getCacheHealth()

    expect(result.payload.instruments_cached).toBe(7)
    expect(result.payload.pairs_cached).toBe(2)
    expect(result.payload.persist_universe_size).toBe(14)
  })
})
