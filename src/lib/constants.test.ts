import { describe, it, expect } from 'vitest'
import { HEARTBEAT_STALE_THRESHOLD_MS, HEARTBEAT_PRUNE_INTERVAL_MS } from './constants'

describe('constants', () => {
  it('defines heartbeat stale threshold as 10 seconds', () => {
    expect(HEARTBEAT_STALE_THRESHOLD_MS).toBe(10_000)
  })

  it('defines heartbeat prune interval as 5 seconds', () => {
    expect(HEARTBEAT_PRUNE_INTERVAL_MS).toBe(5_000)
  })
})
