/**
 * Search for the candles directly before the oldest bar of the chart.
 *
 * A range read returns its oldest rows first and is cut at the row limit. A range with more bars
 * than that would lose the rows next to the chart and leave a hole, so a page is always narrower
 * than the limit.
 */
import { FETCH_PAGE_BARS, type WindowCandle } from './chartNavigation'

/** Largest number of rows the server returns for one range. */
const ROW_LIMIT = 1000

/** Width of the pages behind an empty one. Stays below the limit for bars off the exact grid. */
const WIDE_PAGE_BARS = 960

/** Longer than a normal weekend closure. */
const LONG_GAP_MS = 3 * 86_400_000

/** Earlier than any candle a venue offers. */
const EARLIEST_OPEN_MS = Date.UTC(1900, 0, 1)

export interface OlderRange {
  start: string
  end: string
  limit: number
}

export interface OlderPage {
  candles: WindowCandle[]
  /** No candle is missing between this instant and the chart. */
  fromMs: number
}

interface OlderSearch {
  /** Open time of the oldest bar on the chart. */
  beforeMs: number
  /** Length of the stretch before that bar which was empty when it was last read. */
  emptyMs: number
  barMs: number
  read: (range: OlderRange) => Promise<WindowCandle[]>
}

/**
 * Return the next older page, or null when the history starts with the chart.
 *
 * Pages follow each other without an overlap until one has candles. Empty pages never prove that
 * the history ends. After a long gap, one row is requested from all the time that is left: without
 * a row nothing older exists. With a row the search halves the stretch up to that candle, again one
 * row at a time, until the rest fits into a page.
 */
export async function findOlderPage({
  beforeMs,
  emptyMs,
  barMs,
  read,
}: OlderSearch): Promise<OlderPage | null> {
  const readRange = (startMs: number, endMs: number, limit: number): Promise<WindowCandle[]> =>
    read({
      start: new Date(startMs).toISOString(),
      end: new Date(endMs - 1).toISOString(),
      limit,
    })
  const wideMs = WIDE_PAGE_BARS * barMs
  let widthMs = FETCH_PAGE_BARS * barMs
  let endMs = beforeMs
  /** Open time of a candle that is known to lie before `endMs`. */
  let knownMs: number | null = null

  while (knownMs === null || endMs > knownMs) {
    if (knownMs === null && Math.max(emptyMs, beforeMs - endMs) >= LONG_GAP_MS) {
      const [first] = await readRange(EARLIEST_OPEN_MS, endMs, 1)

      if (first === undefined) {
        return null
      }

      knownMs = first.openAtMs
    }

    const fromMs = endMs - widthMs
    const candles = await readRange(fromMs, endMs, ROW_LIMIT)

    if (candles.length > 0) {
      return { candles, fromMs }
    }

    endMs = fromMs
    widthMs = wideMs

    while (knownMs !== null && endMs - knownMs > wideMs) {
      const middleMs = Math.floor((knownMs + endMs) / 2)
      const [newer] = await readRange(middleMs, endMs, 1)

      if (newer === undefined) {
        endMs = middleMs
      } else {
        knownMs = newer.openAtMs
      }
    }
  }

  return null
}
