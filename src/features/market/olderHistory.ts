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

type ReadRange = (startMs: number, endMs: number, limit: number) => Promise<WindowCandle[]>

/**
 * Move `endMs` back over empty time until a candle lies at most `pageMs` before it.
 *
 * A candle is known to open at `knownMs`. One row from the newer half of the stretch between both
 * tells which half to keep.
 */
async function skipLongGap(
  readRange: ReadRange,
  knownMs: number,
  endMs: number,
  pageMs: number
): Promise<number> {
  let olderMs = knownMs
  let newerMs = endMs

  while (newerMs - olderMs > pageMs) {
    const middleMs = Math.floor((olderMs + newerMs) / 2)
    const [candle] = await readRange(middleMs, newerMs, 1)

    if (candle === undefined) {
      newerMs = middleMs
    } else {
      olderMs = candle.openAtMs
    }
  }

  return newerMs
}

/**
 * Return the next older page, or null when the history starts with the chart.
 *
 * Pages follow each other without an overlap until one has candles. Empty pages never prove that
 * the history ends. After a long gap, one row is requested from all the time that is left: without
 * a row nothing older exists. With a row the search skips the rest of the gap by halving it.
 */
export async function findOlderPage({
  beforeMs,
  emptyMs,
  barMs,
  read,
}: OlderSearch): Promise<OlderPage | null> {
  const readRange: ReadRange = (startMs, endMs, limit) =>
    read({
      start: new Date(startMs).toISOString(),
      end: new Date(endMs - 1).toISOString(),
      limit,
    })
  const wideMs = WIDE_PAGE_BARS * barMs
  let widthMs = FETCH_PAGE_BARS * barMs
  let endMs = beforeMs
  /** Open time of the first candle of the history, once a long gap made the search ask for it. */
  let firstMs: number | null = null

  while (firstMs === null || endMs > firstMs) {
    if (firstMs === null && Math.max(emptyMs, beforeMs - endMs) >= LONG_GAP_MS) {
      const [first] = await readRange(EARLIEST_OPEN_MS, endMs, 1)

      if (first === undefined) {
        return null
      }

      firstMs = first.openAtMs
    }

    const fromMs = endMs - widthMs
    const candles = await readRange(fromMs, endMs, ROW_LIMIT)

    if (candles.length > 0) {
      return { candles, fromMs }
    }

    endMs = firstMs === null ? fromMs : await skipLongGap(readRange, firstMs, fromMs, wideMs)
    widthMs = wideMs
  }

  return null
}
