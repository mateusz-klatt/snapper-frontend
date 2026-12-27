import { describe, expect, it } from 'vitest'
import { APIError } from './error'
import { liveGuardMessageKey, liveGuardQuery } from './liveGuard'

const refusal = (details?: unknown, status = 409) =>
  new APIError('refused', status, 'Conflict', details)

describe('liveGuardMessageKey', () => {
  it('maps both refusals of the live guard', () => {
    expect(liveGuardMessageKey(refusal({ error_code: 'live_strategy_exposed' }))).toBe(
      'liveGuard.exposed'
    )
    expect(liveGuardMessageKey(refusal({ error_code: 'live_strategy_exposure_unavailable' }))).toBe(
      'liveGuard.unknown'
    )
  })
  it('ignores every other error', () => {
    expect(liveGuardMessageKey(new Error('live_strategy_exposed'))).toBeNull()
    expect(liveGuardMessageKey(refusal())).toBeNull()
    expect(liveGuardMessageKey(refusal({ error_code: 'not_running' }))).toBeNull()
    expect(liveGuardMessageKey(refusal({ error_code: 'live_strategy_exposed' }, 500))).toBeNull()
  })
})

describe('liveGuardQuery', () => {
  it('adds the override only when it was accepted', () => {
    expect(liveGuardQuery(true)).toBe('?override_live_guard=true')
    expect(liveGuardQuery(false)).toBe('')
  })
})
