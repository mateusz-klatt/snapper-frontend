import { describe, expect, it } from 'vitest'
import type { WindowCandle } from './chartNavigation'
import { findOlderPage, type OlderPage, type OlderRange } from './olderHistory'

const MINUTE_MS = 60_000
const HOUR_MS = 60 * MINUTE_MS
const DAY_MS = 24 * HOUR_MS
const OLDEST = Date.parse('2026-06-15T13:30:00Z')

const candle = (openAtMs: number): WindowCandle => ({
  openAtMs,
  open: 1,
  high: 1,
  low: 1,
  close: 1,
  volume: 1,
  complete: true,
})

/** Open times of `count` bars without a gap. The last one opens `ageMs` before the chart. */
const bars = (ageMs: number, count: number, barMs = MINUTE_MS): number[] =>
  Array.from({ length: count }, (_, index) => OLDEST - ageMs - (count - 1 - index) * barMs)

/** Answer like the backend: the oldest rows of the range first, cut at the limit. */
const server = (opens: readonly number[]) => {
  const ranges: OlderRange[] = []
  const rowCounts: number[] = []

  const read = (range: OlderRange): Promise<WindowCandle[]> => {
    const start = Date.parse(range.start)
    const end = Date.parse(range.end)
    const rows = opens.filter(open => open >= start && open <= end).slice(0, range.limit)

    ranges.push(range)
    rowCounts.push(rows.length)

    return Promise.resolve(rows.map(candle))
  }

  return { ranges, rowCounts, read }
}

const opensOf = (page: OlderPage | null): number[] | undefined =>
  page?.candles.map(({ openAtMs }) => openAtMs)

describe('findOlderPage', () => {
  it('returns the page next to the chart with one request', async () => {
    const opens = bars(MINUTE_MS, 2000)
    const { ranges, read } = server(opens)
    const page = await findOlderPage({ beforeMs: OLDEST, emptyMs: 0, barMs: MINUTE_MS, read })

    expect(opensOf(page)).toEqual(opens.slice(-600))
    expect(page?.fromMs).toBe(OLDEST - 600 * MINUTE_MS)
    expect(ranges).toEqual([
      { start: '2026-06-15T03:30:00.000Z', end: '2026-06-15T13:29:59.999Z', limit: 1000 },
    ])
  })

  it('asks for one row when the chart already starts after a long empty stretch', async () => {
    const { ranges, read } = server([])
    const page = await findOlderPage({
      beforeMs: OLDEST,
      emptyMs: 457 * DAY_MS,
      barMs: DAY_MS,
      read,
    })

    expect(page).toBeNull()
    expect(ranges).toEqual([
      { start: '1900-01-01T00:00:00.000Z', end: '2026-06-15T13:29:59.999Z', limit: 1 },
    ])
  })

  it('finds candles behind a long empty stretch that was already read', async () => {
    const opens = bars(700 * DAY_MS, 100, DAY_MS)
    const { rowCounts, read } = server(opens)
    const page = await findOlderPage({
      beforeMs: OLDEST,
      emptyMs: 457 * DAY_MS,
      barMs: DAY_MS,
      read,
    })

    expect(opensOf(page)).toEqual(opens)
    expect(rowCounts).toEqual([1, 0, 100])
  })

  it.each([
    { closure: 'night', gapMs: 17.5 * HOUR_MS, requests: 2 },
    { closure: 'weekend of a currency market', gapMs: 48 * HOUR_MS, requests: 4 },
    { closure: 'weekend of a stock exchange', gapMs: 65.5 * HOUR_MS, requests: 5 },
  ])('crosses the $closure in full pages that never overlap', async ({ gapMs, requests }) => {
    const { ranges, rowCounts, read } = server(bars(gapMs + MINUTE_MS, 5000))
    const page = await findOlderPage({ beforeMs: OLDEST, emptyMs: 0, barMs: MINUTE_MS, read })

    expect(page?.candles.at(-1)?.openAtMs).toBe(OLDEST - gapMs - MINUTE_MS)
    expect(ranges).toHaveLength(requests)
    expect(rowCounts.slice(0, -1).every(count => count === 0)).toBe(true)
    ranges.slice(1).forEach((range, index) => {
      expect(Date.parse(range.end) + 1).toBe(Date.parse(ranges[index]?.start ?? ''))
    })
  })

  it('proves the end of the history after a long gap', async () => {
    const { ranges, read } = server([])
    const page = await findOlderPage({ beforeMs: OLDEST, emptyMs: 0, barMs: MINUTE_MS, read })

    expect(page).toBeNull()
    expect(ranges.map(({ limit }) => limit)).toEqual([1000, 1000, 1000, 1000, 1000, 1])
  })

  it.each([
    { gap: '4,801 bars', gapMs: 4801 * MINUTE_MS },
    { gap: '5,370 bars', gapMs: 5370 * MINUTE_MS },
    { gap: 'two weeks', gapMs: 14 * DAY_MS },
    { gap: 'a year', gapMs: 365 * DAY_MS },
  ])('does not take a gap of $gap for the end of the history', async ({ gapMs }) => {
    const opens = bars(gapMs + MINUTE_MS, 3000)
    const { ranges, rowCounts, read } = server(opens)
    const page = await findOlderPage({ beforeMs: OLDEST, emptyMs: 0, barMs: MINUTE_MS, read })

    expect(page?.candles.at(-1)?.openAtMs).toBe(opens.at(-1))
    expect(opensOf(page)).toEqual(opens.slice(-(page?.candles.length ?? 0)))
    expect(ranges.length).toBeLessThanOrEqual(20)
    expect(rowCounts.slice(0, -1).every(count => count <= 1)).toBe(true)
  })

  it('reaches every candle of a history with gaps, in order and without a hole', async () => {
    const opens = [
      ...bars(200 * DAY_MS, 3),
      ...bars(90 * DAY_MS, 2500),
      ...bars(30 * DAY_MS, 1),
      ...bars(5 * DAY_MS, 1700),
      ...bars(2 * DAY_MS, 40),
      ...bars(MINUTE_MS, 1100),
    ]
    const { read } = server(opens)
    let loaded: number[] = []
    let emptyMs = 0

    for (;;) {
      const beforeMs = loaded.at(0) ?? OLDEST
      const page = await findOlderPage({ beforeMs, emptyMs, barMs: MINUTE_MS, read })

      if (page === null) break

      loaded = [...page.candles.map(({ openAtMs }) => openAtMs), ...loaded]
      emptyMs = (loaded.at(0) ?? 0) - page.fromMs
    }

    expect(loaded).toEqual(opens)
  })

  it('ends when the known candle is removed during the search', async () => {
    const { ranges, read } = server([])
    const page = await findOlderPage({
      beforeMs: OLDEST,
      emptyMs: 10 * DAY_MS,
      barMs: MINUTE_MS,
      read: async range => {
        const rows = await read(range)

        return ranges.length === 1 ? [candle(OLDEST - 10 * DAY_MS)] : rows
      },
    })

    expect(page).toBeNull()
    expect(ranges.length).toBeLessThanOrEqual(8)
  })

  it('passes a failed read on', async () => {
    const read = () => Promise.reject(new Error('offline'))

    await expect(
      findOlderPage({ beforeMs: OLDEST, emptyMs: 0, barMs: MINUTE_MS, read })
    ).rejects.toThrow('offline')
  })
})
