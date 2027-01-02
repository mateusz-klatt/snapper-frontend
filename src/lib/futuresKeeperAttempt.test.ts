import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useFuturesKeeperOpenAttempt } from './futuresKeeperAttempt'
import type { FuturesKeeperLiveOpenBody } from '../types/api'

const OWNER = 'owner'
const binding = {
  wallet_public_id: 'wallet',
  native_account_id: 'account',
  environment: 'production' as const,
  credential_public_id: 'credential',
  credential_timestamp: '2026-12-29T04:00:00Z',
  identity_proof_public_id: 'proof',
}
const body: Omit<FuturesKeeperLiveOpenBody, 'confirmation_proof'> = {
  wallet_public_id: binding.wallet_public_id,
  credential_public_id: binding.credential_public_id,
  credential_timestamp: binding.credential_timestamp,
  identity_proof_public_id: binding.identity_proof_public_id,
  idempotency_key: 'original-key',
  instrument: 'BTC-USD-PERP',
  side: 'buy',
  size: '0.001',
  reference_price: '10000',
  reference_price_at: '2026-12-29T04:00:00Z',
  valid_for_seconds: 30,
  confirmed_real_money: true,
}
const attempt = { binding, body, expires_at: '2026-12-29T04:02:00Z' }

describe('the Futures keeper attempt journal', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    localStorage.clear()
  })

  it('reserves one submission synchronously and reloads the exact persisted body', () => {
    const first = renderHook(() => useFuturesKeeperOpenAttempt(OWNER))

    act(() => {
      expect(first.result.current.begin(attempt)).toBe(true)
      expect(first.result.current.begin(attempt)).toBe(false)
    })
    first.unmount()

    const recovered = renderHook(() => useFuturesKeeperOpenAttempt(OWNER))
    const otherOwner = renderHook(() => useFuturesKeeperOpenAttempt('other-owner'))

    expect(recovered.result.current.attempt).toEqual(attempt)
    expect(otherOwner.result.current.attempt).toBeNull()
  })

  it('refuses stale journal snapshots and changes to a persisted attempt body', () => {
    const first = renderHook(() => useFuturesKeeperOpenAttempt(OWNER))
    const other = renderHook(() => useFuturesKeeperOpenAttempt(OWNER))

    act(() => {
      expect(first.result.current.begin(attempt)).toBe(true)
      expect(other.result.current.begin(attempt)).toBe(false)
      expect(first.result.current.attemptWrite(attempt)).toBe('conflict')
    })
    expect(other.result.current.attempt).toEqual(attempt)

    act(() => {
      expect(
        other.result.current.begin({
          ...attempt,
          body: { ...body, size: '0.002' },
        })
      ).toBe(false)
    })
    expect(other.result.current.attempt).toEqual(attempt)
  })

  it.each([undefined, 'soon'])(
    'blocks dispatch on a stored attempt whose expiry is %s',
    expires_at => {
      localStorage.setItem(
        `snapper:futures-keeper:attempt:v1:${OWNER}:open`,
        JSON.stringify({ ...attempt, expires_at })
      )
      const { result } = renderHook(() => useFuturesKeeperOpenAttempt(OWNER))

      expect(result.current.available).toBe(false)
      act(() => {
        expect(result.current.attemptWrite(attempt)).toBe('unavailable')
        expect(result.current.begin(attempt)).toBe(false)
      })
    }
  )

  it('blocks dispatch on a malformed journal and on failure to remove a resolved entry', () => {
    vi.spyOn(localStorage, 'getItem').mockReturnValueOnce('{malformed')
    const damaged = renderHook(() => useFuturesKeeperOpenAttempt(OWNER))

    expect(damaged.result.current.available).toBe(false)

    const ok = renderHook(() => useFuturesKeeperOpenAttempt(OWNER))

    act(() => {
      expect(ok.result.current.begin(attempt)).toBe(true)
    })
    vi.spyOn(localStorage, 'removeItem').mockImplementationOnce(() => {
      throw new DOMException('Storage unavailable', 'SecurityError')
    })
    act(() => ok.result.current.end(attempt, true))
    expect(ok.result.current.available).toBe(false)
    expect(renderHook(() => useFuturesKeeperOpenAttempt(OWNER)).result.current.attempt).toEqual(
      attempt
    )
  })
})
