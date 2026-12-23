import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest'
import {
  MarketChartController,
  type ChartNavAdapter,
  type FetchOlder,
} from './marketChartController'
import {
  DEFAULT_VISIBLE_BARS,
  LEFT_PREFETCH_BARS,
  LOD_DWELL_MS,
  TIMEFRAME_SECONDS,
  type LogicalSpan,
  type WindowCandle,
} from './chartNavigation'

const deferred = <T>() => {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })

  return { promise, resolve, reject }
}

const wc = (openAtMs: number, close = 100): WindowCandle => ({
  openAtMs,
  open: close,
  high: close + 1,
  low: close - 1,
  close,
  volume: 1,
  complete: true,
})

class FakeAdapter implements ChartNavAdapter {
  setDataCalls: { time: number }[][] = []
  updateLastCalls: { time: number }[] = []
  setVisibleCalls: LogicalSpan[] = []
  fitContentCount = 0
  unsubscribeSpy = vi.fn()
  handler: (() => void) | null = null
  visibleRange: LogicalSpan | null = null
  barsBeforeValue: number | null = 0
  barsAfterValue: number | null = 5
  onFetchHook: (() => void) | null = null

  setData(data: { time: number }[]): void {
    this.setDataCalls.push(data)
  }

  updateLast(datum: { time: number }): void {
    this.updateLastCalls.push(datum)
  }

  getVisibleLogicalRange(): LogicalSpan | null {
    return this.visibleRange
  }

  setVisibleLogicalRange(range: LogicalSpan): void {
    this.setVisibleCalls.push(range)
  }

  barsBefore(): number | null {
    return this.barsBeforeValue
  }

  barsAfter(): number | null {
    return this.barsAfterValue
  }

  widthValue = 1000

  width(): number {
    return this.widthValue
  }

  fitContent(): void {
    this.fitContentCount += 1
  }

  subscribeVisibleLogicalRangeChange(handler: () => void): () => void {
    this.handler = handler

    return this.unsubscribeSpy
  }
}

const flush = (): Promise<void> => new Promise<void>(resolve => setTimeout(resolve, 0))

const makeController = (
  fetchOlder: FetchOlder,
  onStateChange?: (state: ReturnType<MarketChartController['getState']>) => void
): MarketChartController =>
  new MarketChartController({
    timeframe: '1m',
    fetchOlder,
    ...(onStateChange ? { onStateChange } : {}),
  })

describe('MarketChartController', () => {
  let fetchOlder: Mock<FetchOlder>

  beforeEach(() => {
    fetchOlder = vi.fn<FetchOlder>().mockResolvedValue([])
  })

  it('starts empty', () => {
    const controller = makeController(fetchOlder)

    expect(controller.latestOpenMs()).toBeNull()

    expect(controller.getState()).toEqual({
      barCount: 0,
      olderInFlight: false,
      historyExhausted: false,
      error: null,
    })
  })

  it('inserts a confirmed missing interior minute without moving the tail or visible bar anchors', () => {
    const adapter = new FakeAdapter()
    const controller = makeController(fetchOlder)

    controller.attach(adapter)
    controller.reset([wc(36 * 60_000), wc(39 * 60_000)])
    adapter.visibleRange = { from: 0, to: 1 }
    controller.applyAuthoritative([wc(37 * 60_000, 137)])

    expect(adapter.setDataCalls.at(-1)?.map(row => row.time)).toEqual([2160, 2220, 2340])
    expect(controller.getState().barCount).toBe(3)
    expect(adapter.setVisibleCalls.at(-1)).toEqual({ from: 0, to: 2 })
  })

  it('requests only changed or missing interior keys, including a changed synthetic facade row', () => {
    const controller = makeController(fetchOlder)

    expect(controller.needsReconciliation(wc(31 * 60_000))).toBe(false)
    controller.reset([wc(31 * 60_000), wc(33 * 60_000), wc(39 * 60_000)])
    expect(controller.needsReconciliation(wc(31 * 60_000))).toBe(false)
    expect(controller.needsReconciliation(wc(31 * 60_000, 101))).toBe(true)
    expect(controller.needsReconciliation(wc(32 * 60_000))).toBe(true)
    expect(controller.needsReconciliation(wc(30 * 60_000))).toBe(false)
    expect(controller.needsReconciliation(wc(39 * 60_000, 101))).toBe(false)
    expect(controller.needsReconciliation(wc(40 * 60_000))).toBe(false)
    controller.reset([{ ...wc(38 * 60_000), complete: false }, wc(39 * 60_000)])
    expect(controller.needsReconciliation(wc(38 * 60_000))).toBe(true)
  })

  it('suppresses synchronous and delayed repair range echoes while preserving later user navigation', async () => {
    const adapter = new FakeAdapter()
    const controller = new MarketChartController({ timeframe: '5m', fetchOlder })
    const onLod = vi.fn()
    const existing = Array.from({ length: 222 }, (_, index) => wc(index * 600_000))

    controller.attach(adapter)
    controller.reset(existing)
    controller.setAutoLod(true)
    controller.setOnLodTimeframe(onLod)
    adapter.widthValue = 400
    adapter.visibleRange = { from: 0, to: 220 }
    adapter.barsBeforeValue = 0
    const setData = adapter.setData.bind(adapter)
    const setRange = adapter.setVisibleLogicalRange.bind(adapter)

    adapter.setData = data => {
      setData(data)
      adapter.handler?.()
    }

    adapter.setVisibleLogicalRange = range => {
      setRange(range)
      adapter.visibleRange = range
      adapter.handler?.()
    }

    controller.applyAuthoritative([wc(300_000)])
    expect(onLod).not.toHaveBeenCalled()
    expect(fetchOlder).not.toHaveBeenCalled()
    adapter.visibleRange = { from: 0, to: 220 }
    adapter.handler?.()
    adapter.visibleRange = { from: 0, to: 221 }
    adapter.handler?.()
    adapter.handler?.()
    await flush()
    expect(onLod).not.toHaveBeenCalled()
    expect(fetchOlder).not.toHaveBeenCalled()
    adapter.visibleRange = { from: 0, to: 222 }
    adapter.handler?.()
    expect(onLod).toHaveBeenCalledExactlyOnceWith('15m')
  })

  it('recognizes floating point range echoes from chart pixel arithmetic and preserves real user navigation', async () => {
    const adapter = new FakeAdapter()
    const onLod = vi.fn()
    const controller = new MarketChartController({ timeframe: '5m', fetchOlder })

    fetchOlder.mockResolvedValue([wc(-600_000)])
    controller.attach(adapter)
    controller.reset(Array.from({ length: 100 }, (_, index) => wc(index * 600_000)))
    controller.setAutoLod(true)
    controller.setOnLodTimeframe(onLod)
    adapter.widthValue = 320
    adapter.visibleRange = { from: 0, to: 27 }
    adapter.barsBeforeValue = 0
    controller.applyAuthoritative([wc(300_000)])
    const width = 320
    const spacing = width / 29
    const roundedLeft = 28 - width / spacing + 1

    expect(roundedLeft).not.toBe(0)
    adapter.visibleRange = { from: roundedLeft, to: 28 }
    adapter.handler?.()
    await flush()
    expect(fetchOlder).not.toHaveBeenCalled()
    expect(onLod).not.toHaveBeenCalled()
    adapter.visibleRange = { from: 1, to: 29 }
    adapter.handler?.()
    await flush()
    expect(fetchOlder).toHaveBeenCalledTimes(1)
    adapter.visibleRange = { from: 0, to: 300 }
    adapter.handler?.()
    expect(onLod).toHaveBeenCalledExactlyOnceWith('15m')
  })

  it('applies corrections without an adapter, ignores identical patches and stops after destroy', () => {
    const controller = makeController(fetchOlder)
    const adapter = new FakeAdapter()

    controller.reset([wc(60_000), wc(120_000)])
    controller.applyAuthoritative([wc(60_000, 101)])
    controller.attach(adapter)
    expect(adapter.setDataCalls).toHaveLength(1)
    controller.applyAuthoritative([wc(60_000, 101)])
    expect(adapter.setDataCalls).toHaveLength(1)
    controller.destroy()
    controller.applyAuthoritative([wc(60_000, 102)])
    expect(adapter.setDataCalls).toHaveLength(1)
  })

  it('protects a visible oldest anchor instead of evicting it to insert a gap at the cap', () => {
    const adapter = new FakeAdapter()
    const controller = new MarketChartController({ timeframe: '1m', fetchOlder, maxBars: 3 })

    controller.attach(adapter)
    controller.reset([wc(60_000), wc(180_000), wc(240_000)])
    adapter.visibleRange = { from: 0, to: 1 }
    controller.applyAuthoritative([wc(120_000)])
    expect(adapter.setDataCalls).toHaveLength(1)
    expect(controller.getState().barCount).toBe(3)
    adapter.visibleRange = { from: 1, to: 2 }
    adapter.handler?.()
    expect(adapter.setDataCalls.at(-1)?.map(row => row.time)).toEqual([120, 180, 240])
  })

  it('retains more than32 confirmed insertions until a pan while applying visible existing-key corrections immediately', () => {
    const adapter = new FakeAdapter()
    const controller = new MarketChartController({ timeframe: '1m', fetchOlder, maxBars: 100 })
    const existing = Array.from({ length: 100 }, (_, index) => wc(index * 120_000))

    controller.attach(adapter)
    controller.reset(existing)
    adapter.visibleRange = { from: 0, to: 10 }
    controller.applyAuthoritative([
      wc(0, 101),
      ...Array.from({ length: 33 }, (_, index) => wc((index * 2 + 1) * 60_000)),
    ])
    expect(adapter.setDataCalls).toHaveLength(2)
    expect(adapter.setDataCalls.at(-1)).toHaveLength(100)
    expect(Reflect.get(controller, 'deferredAuthoritative')).toHaveLength(33)
    adapter.visibleRange = { from: 50, to: 60 }
    adapter.handler?.()
    expect(Reflect.get(controller, 'deferredAuthoritative')).toHaveLength(0)
    expect(adapter.setDataCalls.at(-1)?.map(row => row.time)).toEqual(
      [
        ...Array.from({ length: 33 }, (_, index) => index + 33),
        ...Array.from({ length: 67 }, (_, index) => (index + 33) * 2),
      ].map(minute => minute * 60)
    )
    expect(adapter.setDataCalls.at(-1)?.at(-1)?.time).toBe(198 * 60)
  })

  it('bounds confirmed deferred work and reports excess gaps as unresolved until an explicit new view', () => {
    const adapter = new FakeAdapter()
    const controller = new MarketChartController({ timeframe: '1m', fetchOlder, maxBars: 2 })

    controller.attach(adapter)
    controller.reset([wc(0), wc(6000 * 60_000)])
    adapter.visibleRange = { from: 0, to: 1 }
    controller.applyAuthoritative(
      Array.from({ length: 5001 }, (_, index) => wc((index + 1) * 60_000))
    )
    expect(Reflect.get(controller, 'deferredAuthoritative')).toHaveLength(5000)
    const onUnresolved = vi.fn()

    controller.setOnUnresolved(onUnresolved)
    controller.applyAuthoritative([wc(5002 * 60_000)])
    expect(onUnresolved).toHaveBeenCalledExactlyOnceWith(2 * 60_000, 2 * 60_000)
    controller.reset([wc(6001 * 60_000)])
    expect(Reflect.get(controller, 'deferredAuthoritative')).toHaveLength(0)
    expect(controller.getState().barCount).toBe(1)
  })

  it('reset without an adapter stores the window and emits', () => {
    const states: number[] = []
    const controller = makeController(fetchOlder, s => states.push(s.barCount))

    controller.reset([wc(120_000), wc(60_000)])

    expect(controller.getState().barCount).toBe(2)
    expect(states.at(-1)).toBe(2)
  })

  it('reset with an adapter renders and fits', () => {
    const adapter = new FakeAdapter()
    const controller = makeController(fetchOlder)

    controller.attach(adapter)
    controller.reset([wc(60_000), wc(120_000)])

    expect(adapter.setDataCalls.at(-1)).toHaveLength(2)
    expect(adapter.fitContentCount).toBe(1)
  })

  it('reset anchors a large window on the most-recent bars', () => {
    const adapter = new FakeAdapter()
    const controller = makeController(fetchOlder)
    const many = Array.from({ length: DEFAULT_VISIBLE_BARS + 30 }, (_unused, index) =>
      wc((index + 1) * 60_000)
    )

    controller.attach(adapter)
    controller.reset(many)

    expect(adapter.fitContentCount).toBe(0)
    expect(adapter.setVisibleCalls.at(-1)).toEqual({
      from: many.length - DEFAULT_VISIBLE_BARS,
      to: many.length - 1,
    })
  })

  it('attach with an empty window subscribes but renders nothing', () => {
    const adapter = new FakeAdapter()
    const controller = makeController(fetchOlder)

    controller.attach(adapter)

    expect(adapter.setDataCalls).toHaveLength(0)
    expect(adapter.handler).toBeTypeOf('function')
  })

  it('attach with a window and no saved viewport renders and fits', () => {
    const adapter = new FakeAdapter()
    const controller = makeController(fetchOlder)

    controller.reset([wc(60_000), wc(120_000)])
    controller.attach(adapter)

    expect(adapter.setDataCalls.at(-1)).toHaveLength(2)
    expect(adapter.fitContentCount).toBe(1)
  })

  it('re-attach restores the saved viewport and unsubscribes the previous chart', () => {
    const first = new FakeAdapter()
    const controller = makeController(fetchOlder)

    controller.reset([wc(60_000), wc(120_000)])
    controller.attach(first)
    first.visibleRange = { from: 0, to: 1 }
    controller.handleRangeChange()

    const second = new FakeAdapter()

    controller.attach(second)

    expect(first.unsubscribeSpy).toHaveBeenCalledTimes(1)
    expect(second.setVisibleCalls.at(-1)).toEqual({ from: 0, to: 1 })
    expect(second.fitContentCount).toBe(0)
  })

  it('detach on a fresh controller is a no-op', () => {
    const controller = makeController(fetchOlder)

    expect(() => {
      controller.detach()
    }).not.toThrow()
  })

  it('setFetchOlder swaps the older-history fetcher', async () => {
    const replacement = vi.fn<FetchOlder>().mockResolvedValue([wc(30_000)])
    const adapter = new FakeAdapter()
    const controller = makeController(fetchOlder)

    controller.reset([wc(60_000)])
    controller.attach(adapter)
    controller.setFetchOlder(replacement)
    controller.reset([wc(60_000)])
    adapter.visibleRange = { from: 0, to: 10 }
    adapter.barsBeforeValue = 0
    controller.handleRangeChange()
    await flush()

    expect(replacement).toHaveBeenCalled()
    expect(fetchOlder).not.toHaveBeenCalled()
  })

  it('setTimeframe changes the older-history page size', async () => {
    const adapter = new FakeAdapter()
    const controller = makeController(fetchOlder)

    controller.reset([wc(600_000)])
    controller.attach(adapter)
    controller.setTimeframe('1h')
    controller.reset([wc(600_000)])
    adapter.visibleRange = { from: 0, to: 10 }
    adapter.barsBeforeValue = 0
    controller.handleRangeChange()
    await flush()

    const firstRange = fetchOlder.mock.calls[0]?.[0]

    expect(firstRange).toEqual({
      start: new Date(600_000 - 600 * TIMEFRAME_SECONDS['1h'] * 1000).toISOString(),
      end: new Date(600_000 - 1).toISOString(),
      limit: 1000,
    })
  })

  describe('applyLive', () => {
    it('ignores a stale bar', () => {
      const adapter = new FakeAdapter()
      const controller = makeController(fetchOlder)

      controller.reset([wc(120_000), wc(180_000)])
      controller.attach(adapter)
      adapter.updateLastCalls = []
      adapter.setDataCalls = []
      controller.applyLive(wc(60_000))

      expect(adapter.updateLastCalls).toHaveLength(0)
      expect(adapter.setDataCalls).toHaveLength(0)
      expect(controller.getState().barCount).toBe(2)
    })

    it('updates the forming last bar', () => {
      const adapter = new FakeAdapter()
      const controller = makeController(fetchOlder)

      controller.reset([wc(60_000, 1), wc(120_000, 2)])
      controller.attach(adapter)
      adapter.updateLastCalls = []
      controller.applyLive(wc(120_000, 9))

      expect(adapter.updateLastCalls.at(-1)).toMatchObject({ time: 120, close: 9 })
    })

    it('appends a newer bar via updateLast when under the cap', () => {
      const adapter = new FakeAdapter()
      const controller = makeController(fetchOlder)

      controller.reset([wc(60_000), wc(120_000)])
      controller.attach(adapter)
      adapter.updateLastCalls = []
      adapter.setDataCalls = []
      controller.applyLive(wc(180_000))

      expect(adapter.updateLastCalls).toHaveLength(1)
      expect(adapter.setDataCalls).toHaveLength(0)
      expect(controller.getState().barCount).toBe(3)
    })

    it('rerenders via setData when an append evicts from the cap', () => {
      const adapter = new FakeAdapter()
      const controller = new MarketChartController({
        timeframe: '1m',
        fetchOlder,
        maxBars: 2,
      })

      controller.reset([wc(60_000), wc(120_000)])
      controller.attach(adapter)
      adapter.setDataCalls = []
      adapter.updateLastCalls = []
      controller.applyLive(wc(180_000))

      expect(adapter.setDataCalls.at(-1)).toHaveLength(2)
      expect(adapter.updateLastCalls).toHaveLength(0)
    })

    it('pins the viewport to the newest bars on an evicting append at the live edge', () => {
      const adapter = new FakeAdapter()
      const controller = new MarketChartController({ timeframe: '1m', fetchOlder, maxBars: 3 })

      controller.reset([wc(60_000), wc(120_000), wc(180_000)])
      controller.attach(adapter)
      adapter.visibleRange = { from: 1, to: 2 }
      adapter.barsAfterValue = 0
      adapter.setVisibleCalls = []
      controller.applyLive(wc(240_000))

      expect(adapter.setVisibleCalls.at(-1)).toEqual({ from: 1, to: 2 })
      expect(controller.getState().barCount).toBe(3)
    })

    it('shifts the viewport left on an evicting append while browsing history', () => {
      const adapter = new FakeAdapter()
      const controller = new MarketChartController({ timeframe: '1m', fetchOlder, maxBars: 3 })

      controller.reset([wc(60_000), wc(120_000), wc(180_000)])
      controller.attach(adapter)
      adapter.visibleRange = { from: 1, to: 2 }
      adapter.barsAfterValue = 5
      adapter.setVisibleCalls = []
      controller.applyLive(wc(240_000))

      expect(adapter.setVisibleCalls.at(-1)).toEqual({ from: 0, to: 1 })
    })

    it('skips an evicting append that would remove the bars under view', () => {
      const adapter = new FakeAdapter()
      const controller = new MarketChartController({ timeframe: '1m', fetchOlder, maxBars: 3 })

      controller.reset([wc(60_000), wc(120_000), wc(180_000)])
      controller.attach(adapter)
      adapter.visibleRange = { from: 0, to: 1 }
      adapter.barsAfterValue = 5
      adapter.setDataCalls = []
      controller.applyLive(wc(240_000))

      expect(adapter.setDataCalls).toHaveLength(0)
      expect(controller.getState().barCount).toBe(3)
    })

    it('updates the window without a chart when detached', () => {
      const controller = makeController(fetchOlder)

      controller.reset([wc(60_000)])
      controller.applyLive(wc(120_000))

      expect(controller.getState().barCount).toBe(2)
    })
  })

  describe('handleRangeChange', () => {
    it('is invoked through the chart subscription on viewport change', async () => {
      fetchOlder.mockResolvedValueOnce([wc(30_000)])
      const adapter = new FakeAdapter()
      const controller = makeController(fetchOlder)

      controller.reset([wc(60_000)])
      controller.attach(adapter)
      adapter.visibleRange = { from: 0, to: 10 }
      adapter.barsBeforeValue = 0
      adapter.handler?.()
      await flush()

      expect(fetchOlder).toHaveBeenCalled()
      expect(controller.getState().barCount).toBe(2)
    })

    it('does nothing without an adapter', () => {
      const controller = makeController(fetchOlder)

      expect(() => {
        controller.handleRangeChange()
      }).not.toThrow()
    })

    it('does nothing when there is no visible range', () => {
      const adapter = new FakeAdapter()
      const controller = makeController(fetchOlder)

      controller.reset([wc(60_000)])
      controller.attach(adapter)
      adapter.visibleRange = null
      controller.handleRangeChange()

      expect(fetchOlder).not.toHaveBeenCalled()
    })

    it('does not fetch when the left edge is far away', async () => {
      const adapter = new FakeAdapter()
      const controller = makeController(fetchOlder)

      controller.reset([wc(60_000)])
      controller.attach(adapter)
      adapter.visibleRange = { from: 0, to: 10 }
      adapter.barsBeforeValue = 500
      controller.handleRangeChange()
      await flush()

      expect(fetchOlder).not.toHaveBeenCalled()
    })
  })

  describe('loadOlder', () => {
    const setupNearEdge = (adapter: FakeAdapter): void => {
      adapter.visibleRange = { from: 0, to: 10 }
      adapter.barsBeforeValue = 0
    }

    it('prepends older history and shifts the viewport', async () => {
      fetchOlder.mockResolvedValueOnce([wc(30_000), wc(45_000)])
      const adapter = new FakeAdapter()
      const controller = makeController(fetchOlder)

      controller.reset([wc(60_000), wc(120_000)])
      controller.attach(adapter)
      setupNearEdge(adapter)
      adapter.setDataCalls = []
      adapter.setVisibleCalls = []
      controller.handleRangeChange()
      await flush()

      expect(adapter.setDataCalls.at(-1)).toHaveLength(4)
      expect(adapter.setVisibleCalls.at(-1)).toEqual({ from: 2, to: 12 })
      expect(controller.getState().historyExhausted).toBe(false)
      expect(controller.getState().barCount).toBe(4)
    })

    it('falls back to the captured range when the live range is gone at apply time', async () => {
      const adapter = new FakeAdapter()
      const controller = makeController(fetchOlder)

      controller.reset([wc(60_000)])
      controller.attach(adapter)
      setupNearEdge(adapter)
      fetchOlder.mockImplementationOnce(async () => {
        adapter.visibleRange = null

        return [wc(30_000)]
      })
      adapter.setVisibleCalls = []
      controller.handleRangeChange()
      await flush()

      expect(adapter.setVisibleCalls.at(-1)).toEqual({ from: 1, to: 11 })
    })

    it('widens the lookback across empty windows before finding history', async () => {
      fetchOlder.mockResolvedValueOnce([]).mockResolvedValueOnce([wc(30_000)])
      const adapter = new FakeAdapter()
      const controller = makeController(fetchOlder)

      controller.reset([wc(60_000)])
      controller.attach(adapter)
      setupNearEdge(adapter)
      controller.handleRangeChange()
      await flush()

      expect(fetchOlder).toHaveBeenCalledTimes(2)
      expect(controller.getState().barCount).toBe(2)
    })

    it('marks history exhausted when nothing older exists', async () => {
      const adapter = new FakeAdapter()
      const controller = makeController(fetchOlder)

      controller.reset([wc(60_000)])
      controller.attach(adapter)
      setupNearEdge(adapter)
      controller.handleRangeChange()
      await flush()

      expect(fetchOlder).toHaveBeenCalledTimes(6)
      expect(fetchOlder.mock.lastCall?.[0].limit).toBe(1)
      expect(controller.getState().historyExhausted).toBe(true)
    })

    it('needs one request when the window already starts after a long empty stretch', async () => {
      const adapter = new FakeAdapter()
      const controller = makeController(fetchOlder)
      const openAtMs = Date.parse('2026-06-15T00:00:00Z')

      controller.reset([wc(openAtMs)], openAtMs - 10 * 86_400_000)
      controller.attach(adapter)
      setupNearEdge(adapter)
      controller.handleRangeChange()
      await flush()

      expect(fetchOlder).toHaveBeenCalledTimes(1)
      expect(controller.getState().historyExhausted).toBe(true)
    })

    it('needs one request to check a known end again, and shows candles added meanwhile', async () => {
      const adapter = new FakeAdapter()
      const controller = makeController(fetchOlder)

      const approachEdge = async (): Promise<void> => {
        adapter.barsBeforeValue = LEFT_PREFETCH_BARS * 2 + 1
        controller.handleRangeChange()
        fetchOlder.mockClear()
        adapter.barsBeforeValue = 0
        controller.handleRangeChange()
        await flush()
      }

      controller.reset([wc(60_000)])
      controller.attach(adapter)
      setupNearEdge(adapter)
      controller.handleRangeChange()
      await flush()
      await approachEdge()

      expect(fetchOlder).toHaveBeenCalledTimes(1)
      expect(controller.getState().historyExhausted).toBe(true)

      fetchOlder.mockResolvedValue([wc(30_000)])
      await approachEdge()

      expect(controller.getState().barCount).toBe(2)
    })

    it.each([
      { change: 'a new window', act: (c: MarketChartController) => c.reset([wc(500_000)]) },
      { change: 'a new timeframe', act: (c: MarketChartController) => c.setTimeframe('1m') },
      { change: 'a new source', act: (c: MarketChartController) => c.setFetchOlder(fetchOlder) },
      { change: 'the end of the chart', act: (c: MarketChartController) => c.destroy() },
    ])('cancels an older page on $change and ignores its late answer', async ({ act }) => {
      const pending = deferred<WindowCandle[]>()

      fetchOlder.mockReturnValueOnce(pending.promise)
      const adapter = new FakeAdapter()
      const controller = makeController(fetchOlder)

      controller.reset([wc(60_000)])
      controller.attach(adapter)
      setupNearEdge(adapter)
      controller.handleRangeChange()

      const signal = fetchOlder.mock.lastCall?.[1]

      expect(signal?.aborted).toBe(false)
      act(controller)
      expect(signal?.aborted).toBe(true)
      adapter.setDataCalls = []
      pending.resolve([])
      await flush()

      expect(fetchOlder).toHaveBeenCalledTimes(1)
      expect(adapter.setDataCalls).toHaveLength(0)
      expect(controller.getState().historyExhausted).toBe(false)
    })

    it('loads no older page between a change of the timeframe and the new window', async () => {
      const adapter = new FakeAdapter()
      const controller = makeController(fetchOlder)

      controller.reset([wc(60_000)])
      controller.attach(adapter)
      setupNearEdge(adapter)
      controller.setTimeframe('1h')
      controller.handleRangeChange()
      await flush()
      expect(fetchOlder).not.toHaveBeenCalled()

      controller.reset([wc(7_200_000)])
      controller.handleRangeChange()
      await flush()
      expect(fetchOlder).toHaveBeenCalled()
    })

    it('drops a page that a live candle has separated from the window', async () => {
      const pending = deferred<WindowCandle[]>()

      fetchOlder.mockReturnValueOnce(pending.promise)
      const adapter = new FakeAdapter()
      const controller = new MarketChartController({ timeframe: '1m', fetchOlder, maxBars: 2 })

      controller.reset([wc(60_000), wc(120_000)])
      controller.attach(adapter)
      adapter.visibleRange = { from: 1, to: 2 }
      adapter.barsBeforeValue = 1
      controller.handleRangeChange()
      controller.applyLive(wc(180_000))
      expect(adapter.setDataCalls.at(-1)).toHaveLength(2)
      adapter.setDataCalls = []
      pending.resolve([wc(0)])
      await flush()

      expect(adapter.setDataCalls).toHaveLength(0)
      expect(controller.getState()).toMatchObject({
        olderInFlight: false,
        historyExhausted: false,
        error: null,
      })
    })

    it('does not fetch when the window is empty', async () => {
      const adapter = new FakeAdapter()
      const controller = makeController(fetchOlder)

      controller.reset([])
      controller.attach(adapter)
      setupNearEdge(adapter)
      controller.handleRangeChange()
      await flush()

      expect(fetchOlder).not.toHaveBeenCalled()
      expect(controller.getState().olderInFlight).toBe(false)
    })

    it('records an Error message on failure', async () => {
      fetchOlder.mockRejectedValueOnce(new Error('boom'))
      const adapter = new FakeAdapter()
      const controller = makeController(fetchOlder)

      controller.reset([wc(60_000)])
      controller.attach(adapter)
      setupNearEdge(adapter)
      controller.handleRangeChange()
      await flush()

      expect(controller.getState().error).toBe('boom')
      expect(controller.getState().olderInFlight).toBe(false)
    })

    it('stringifies a non-Error rejection', async () => {
      fetchOlder.mockRejectedValueOnce('nope')
      const adapter = new FakeAdapter()
      const controller = makeController(fetchOlder)

      controller.reset([wc(60_000)])
      controller.attach(adapter)
      setupNearEdge(adapter)
      controller.handleRangeChange()
      await flush()

      expect(controller.getState().error).toBe('nope')
    })

    it('discards an older page when the window identity changes mid-flight', async () => {
      const pending = deferred<WindowCandle[]>()

      fetchOlder.mockReturnValueOnce(pending.promise)
      const adapter = new FakeAdapter()
      const controller = makeController(fetchOlder)

      controller.reset([wc(60_000)])
      controller.attach(adapter)
      setupNearEdge(adapter)
      controller.handleRangeChange()
      controller.reset([wc(500_000)])
      adapter.setDataCalls = []
      adapter.setVisibleCalls = []

      pending.resolve([wc(30_000)])
      await flush()

      expect(adapter.setDataCalls).toHaveLength(0)
      expect(controller.getState().barCount).toBe(1)
    })

    it('ignores a rejected older fetch from a superseded generation', async () => {
      const pending = deferred<WindowCandle[]>()

      fetchOlder.mockReturnValueOnce(pending.promise)
      const adapter = new FakeAdapter()
      const controller = makeController(fetchOlder)

      controller.reset([wc(60_000)])
      controller.attach(adapter)
      setupNearEdge(adapter)
      controller.handleRangeChange()
      controller.reset([wc(500_000)])

      pending.reject(new Error('late'))
      await flush()

      expect(controller.getState().error).toBeNull()
    })

    it('clears exhaustion after the user scrolls clear of the left edge', async () => {
      const adapter = new FakeAdapter()
      const controller = makeController(fetchOlder)

      controller.reset([wc(60_000)])
      controller.attach(adapter)
      setupNearEdge(adapter)
      controller.handleRangeChange()
      await flush()
      expect(controller.getState().historyExhausted).toBe(true)

      adapter.barsBeforeValue = LEFT_PREFETCH_BARS * 2 + 1
      controller.handleRangeChange()

      expect(controller.getState().historyExhausted).toBe(false)
    })

    it('clamps the viewport onto the data when the cap evicts visible newest bars', async () => {
      const adapter = new FakeAdapter()
      const controller = new MarketChartController({ timeframe: '1m', fetchOlder, maxBars: 5 })

      controller.reset([wc(10_000), wc(20_000), wc(30_000), wc(40_000), wc(50_000)])
      controller.attach(adapter)
      adapter.visibleRange = { from: 3, to: 4 }
      adapter.barsBeforeValue = 0
      fetchOlder.mockResolvedValueOnce([wc(2_000), wc(4_000)])
      controller.handleRangeChange()
      await flush()

      const last = adapter.setVisibleCalls.at(-1)

      expect(last?.to).toBeLessThanOrEqual(4)
      expect(controller.getState().barCount).toBe(5)
    })

    it('does not clamp when eviction leaves the viewport on-data', async () => {
      const adapter = new FakeAdapter()
      const controller = new MarketChartController({ timeframe: '1m', fetchOlder, maxBars: 5 })

      controller.reset([wc(10_000), wc(20_000), wc(30_000), wc(40_000), wc(50_000)])
      controller.attach(adapter)
      adapter.visibleRange = { from: 0, to: 1 }
      adapter.barsBeforeValue = 0
      fetchOlder.mockResolvedValueOnce([wc(2_000), wc(4_000)])
      controller.handleRangeChange()
      await flush()

      expect(adapter.setVisibleCalls.at(-1)).toEqual({ from: 2, to: 3 })
    })

    it('aborts applying history once destroyed mid-fetch', async () => {
      const adapter = new FakeAdapter()
      const controller = makeController(fetchOlder)

      controller.reset([wc(60_000)])
      controller.attach(adapter)
      setupNearEdge(adapter)
      fetchOlder.mockImplementationOnce(async () => {
        controller.destroy()

        return [wc(30_000)]
      })
      adapter.setDataCalls = []
      controller.handleRangeChange()
      await flush()

      expect(adapter.setDataCalls).toHaveLength(0)
      expect(controller.getState().barCount).toBe(1)
    })

    it('skips the chart but grows the window if detached mid-fetch', async () => {
      const adapter = new FakeAdapter()
      const controller = makeController(fetchOlder)

      controller.reset([wc(60_000)])
      controller.attach(adapter)
      setupNearEdge(adapter)
      fetchOlder.mockImplementationOnce(async () => {
        controller.detach()

        return [wc(30_000)]
      })
      adapter.setDataCalls = []
      controller.handleRangeChange()
      await flush()

      expect(adapter.setDataCalls).toHaveLength(0)
      expect(controller.getState().barCount).toBe(2)
    })
  })

  describe('auto-LOD', () => {
    const lodSetup = (
      opts: { timeframe?: '1m' | '5m'; autoLod?: boolean; wire?: boolean; now?: () => number } = {}
    ) => {
      const onLod = vi.fn()
      const adapter = new FakeAdapter()
      const controller = new MarketChartController({
        timeframe: opts.timeframe ?? '1m',
        fetchOlder,
        ...(opts.now ? { now: opts.now } : {}),
      })

      controller.reset([wc(60_000)])
      controller.attach(adapter)

      if (opts.autoLod) {
        controller.setAutoLod(true)
      }

      if (opts.wire !== false) {
        controller.setOnLodTimeframe(onLod)
      }

      return { onLod, adapter, controller }
    }

    it('coarsens the timeframe when zoomed out past the density threshold', () => {
      const { onLod, adapter, controller } = lodSetup({ autoLod: true })

      adapter.visibleRange = { from: 0, to: 600 }
      adapter.widthValue = 1000
      adapter.barsBeforeValue = 0
      controller.handleRangeChange()

      expect(onLod).toHaveBeenCalledWith('5m')
      expect(fetchOlder).not.toHaveBeenCalled()
    })

    it('refines the timeframe when zoomed in past the sparse threshold', () => {
      const { onLod, adapter, controller } = lodSetup({ timeframe: '5m', autoLod: true })

      adapter.visibleRange = { from: 0, to: 50 }
      adapter.widthValue = 1000
      controller.handleRangeChange()

      expect(onLod).toHaveBeenCalledWith('1m')
    })

    it('does not switch within the hysteresis band', () => {
      const { onLod, adapter, controller } = lodSetup({ autoLod: true })

      adapter.visibleRange = { from: 0, to: 300 }
      adapter.widthValue = 1000
      adapter.barsBeforeValue = 500
      controller.handleRangeChange()

      expect(onLod).not.toHaveBeenCalled()
    })

    it('does not switch when auto-LOD is disabled', () => {
      const { onLod, adapter, controller } = lodSetup({ autoLod: false })

      adapter.visibleRange = { from: 0, to: 600 }
      adapter.widthValue = 1000
      adapter.barsBeforeValue = 500
      controller.handleRangeChange()

      expect(onLod).not.toHaveBeenCalled()
    })

    it('does not switch when no LOD callback is registered', () => {
      const { onLod, adapter, controller } = lodSetup({ autoLod: true, wire: false })

      adapter.visibleRange = { from: 0, to: 600 }
      adapter.widthValue = 1000
      adapter.barsBeforeValue = 500
      controller.handleRangeChange()

      expect(onLod).not.toHaveBeenCalled()
    })

    it('respects the dwell lockout after a timeframe switch', () => {
      let clock = 1000
      const { onLod, adapter, controller } = lodSetup({
        autoLod: true,
        now: () => clock,
      })

      controller.setTimeframe('5m')
      adapter.visibleRange = { from: 0, to: 600 }
      adapter.widthValue = 1000
      controller.handleRangeChange()

      expect(onLod).not.toHaveBeenCalled()

      clock = 1000 + LOD_DWELL_MS
      controller.handleRangeChange()

      expect(onLod).toHaveBeenCalledWith('15m')
    })
  })

  it('tolerates a missing onStateChange callback', () => {
    const controller = makeController(fetchOlder)

    expect(() => {
      controller.reset([wc(60_000)])
    }).not.toThrow()
  })
})
