import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { apiClient, APIError } from '../apiClient'
import { useLiveHaltFenceStore, useLiveTradingModeFenceStore } from '../liveSafetyFence'
import { getCookie } from '../utils'
import {
  LIVE_HALT_STOP_REASON_MAX_LENGTH,
  LIVE_SAFETY_REQUEST_TIMEOUT_MS,
  OfflineLiveStopError,
  getLiveHaltStatus,
  getLiveTradingMode,
  isBrowserOffline,
  releaseLiveStop,
  stopLiveTrading,
} from './live-safety'
import type { LiveHaltSweepReport, SettingListResponse } from '../../types/api'

vi.mock('../utils', () => ({
  getCookie: vi.fn(() => 'csrf-stop-token'),
}))

const makeSettingList = (
  items: Array<{ key: string; value: string; category?: string; updated_at?: string }>
): SettingListResponse => ({
  type: 'setting_list',
  sequence_id: 1,
  public_id: '01950000-0000-7000-8000-000000000001',
  timestamp: '2026-12-20T14:00:00Z',
  session_id: 'session-1',
  payload: items.map((item, idx) => ({
    type: 'setting_read',
    sequence_id: idx + 1,
    public_id: `01950000-0000-7000-8000-00000000001${idx}`,
    timestamp: '2026-12-20T14:00:00Z',
    session_id: 'session-1',
    key: item.key,
    value: item.value,
    category: item.category ?? 'risk',
    updated_at: item.updated_at ?? '2026-12-20T13:55:00Z',
  })),
  count: items.length,
})

const makeSweepReport = (latched: boolean): LiveHaltSweepReport => ({
  state: {
    latched,
    episode_id: latched ? 'ep-1' : null,
    reason: latched ? 'manual stop' : '',
    actor_kind: latched ? 'owner' : 'system',
    actor: latched ? 'user-1' : 'system',
    latched_at: latched ? '2026-12-20T14:00:00Z' : null,
    changed_at: '2026-12-20T14:00:00Z',
  },
  already_latched: latched,
  results: [],
  sweep_error: null,
  protection: {
    protective_cancels_state: 'known',
    cancelled_protective_orders: [],
    open_positions: [],
  },
})

const okResponse = (body: unknown): Response =>
  ({
    ok: true,
    status: 200,
    statusText: 'OK',
    json: async () => body,
  }) as unknown as Response

const setNavigatorOnline = (online: boolean) => {
  Object.defineProperty(navigator, 'onLine', {
    configurable: true,
    value: online,
  })
}

describe('live-safety API client', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
    setNavigatorOnline(true)
    useLiveHaltFenceStore.getState().reset()
    useLiveTradingModeFenceStore.getState().reset()
    apiClient.setTimeTravelAsOf('2026-01-01T00:00:00Z')
    apiClient.setOperatorScope('op-1')
    apiClient.setWalletScope('wallet-1')
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    setNavigatorOnline(true)
  })

  it.each(['halted', 'reduce_only', 'enabled'] as const)(
    'reads valid live_trading_mode %s via bounded GET, captures read-start time, and discards sibling settings',
    async modeValue => {
      vi.useFakeTimers()
      vi.setSystemTime(new Date('2026-12-20T14:00:00.000Z'))
      const expectedStart = Date.now()
      const spy = vi.spyOn(apiClient, 'request').mockImplementationOnce(async () => {
        useLiveTradingModeFenceStore.getState().advance(false)
        vi.advanceTimersByTime(5_000)

        return okResponse(
          makeSettingList([
            { key: 'egress_tunnel_secret', value: 'do-not-expose' },
            { key: 'live_trading_mode', value: modeValue, updated_at: '2026-12-20T13:59:00Z' },
          ])
        )
      })

      const result = await getLiveTradingMode()

      expect(spy).toHaveBeenCalledWith(
        '/api/settings?category=risk',
        expect.objectContaining({ method: 'GET', signal: expect.any(AbortSignal) })
      )
      expect(result).toEqual({
        mode: modeValue,
        updatedAt: '2026-12-20T13:59:00Z',
        readStartedAt: expectedStart,
        epoch: 0,
      })
    }
  )

  it('returns null mode when live_trading_mode key is absent or holds an unexpected value', async () => {
    vi.spyOn(apiClient, 'request')
      .mockResolvedValueOnce(
        okResponse(makeSettingList([{ key: 'live_max_order_notional_eur', value: '25' }]))
      )
      .mockResolvedValueOnce(
        okResponse(makeSettingList([{ key: 'live_trading_mode', value: 'secret_invalid_mode' }]))
      )

    const absent = await getLiveTradingMode()
    const invalid = await getLiveTradingMode()

    expect(absent.mode).toBeNull()
    expect(absent.updatedAt).toBeNull()
    expect(invalid.mode).toBeNull()
    expect(invalid.updatedAt).toBeNull()
  })

  it('reads durable live halt status capturing read-start time and pre-request fence epoch', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-20T14:05:00.000Z'))
    const expectedStart = Date.now()
    const report = makeSweepReport(true)
    const spy = vi.spyOn(apiClient, 'request').mockImplementationOnce(async () => {
      useLiveHaltFenceStore.getState().advance(false)
      vi.advanceTimersByTime(2_000)

      return okResponse(report)
    })

    const result = await getLiveHaltStatus()

    expect(spy).toHaveBeenCalledWith(
      '/api/live-halt/status',
      expect.objectContaining({ method: 'GET', signal: expect.any(AbortSignal) })
    )
    expect(result).toEqual({
      report,
      readStartedAt: expectedStart,
      epoch: 0,
    })
  })

  it('aborts delayed headers or stalled JSON body reads at the request timeout deadline', async () => {
    vi.useFakeTimers()
    vi.spyOn(apiClient, 'request').mockImplementationOnce(
      () => new Promise<Response>(() => undefined)
    )

    const headerHang = getLiveHaltStatus()
    const headerExpectation = expect(headerHang).rejects.toThrow('Live safety request timed out')

    await vi.advanceTimersByTimeAsync(LIVE_SAFETY_REQUEST_TIMEOUT_MS)
    await headerExpectation

    vi.spyOn(apiClient, 'request').mockResolvedValueOnce({
      ok: true,
      status: 200,
      statusText: 'OK',
      json: () => new Promise<unknown>(() => undefined),
    } as unknown as Response)

    const bodyHang = getLiveTradingMode()
    const bodyExpectation = expect(bodyHang).rejects.toThrow('Live safety request timed out')

    await vi.advanceTimersByTimeAsync(LIVE_SAFETY_REQUEST_TIMEOUT_MS)
    await bodyExpectation
  })

  it('propagates external AbortSignal cancellation (already-aborted and mid-flight)', async () => {
    const preAborted = new AbortController()

    preAborted.abort(new DOMException('Pre-aborted', 'AbortError'))
    vi.spyOn(apiClient, 'request').mockImplementationOnce(
      () => new Promise<Response>(() => undefined)
    )
    await expect(getLiveHaltStatus(preAborted.signal)).rejects.toThrow('Pre-aborted')

    const midFlight = new AbortController()

    vi.spyOn(apiClient, 'request').mockImplementationOnce(
      () => new Promise<Response>(() => undefined)
    )
    const pending = getLiveHaltStatus(midFlight.signal)

    midFlight.abort(new DOMException('Superseded by alert', 'AbortError'))
    await expect(pending).rejects.toThrow('Superseded by alert')
  })

  it('throws APIError with detail string or fallback status text on HTTP failures', async () => {
    vi.spyOn(apiClient, 'request')
      .mockResolvedValueOnce({
        ok: false,
        status: 403,
        statusText: 'Forbidden',
        json: async () => ({ detail: 'Permission denied' }),
      } as unknown as Response)
      .mockResolvedValueOnce({
        ok: false,
        status: 503,
        statusText: 'Service Unavailable',
        json: async () => ({ detail: { error_code: 'unavailable' } }),
      } as unknown as Response)
      .mockResolvedValueOnce({
        ok: false,
        status: 502,
        statusText: 'Bad Gateway',
        json: async () => {
          throw new SyntaxError('invalid json')
        },
      } as unknown as Response)
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))

    await expect(getLiveHaltStatus()).rejects.toMatchObject({
      name: 'APIError',
      status: 403,
      message: 'Permission denied',
    })
    await expect(getLiveHaltStatus()).rejects.toMatchObject({
      name: 'APIError',
      status: 503,
      message: 'HTTP 503: Service Unavailable',
      details: { error_code: 'unavailable' },
    })
    await expect(getLiveHaltStatus()).rejects.toBeInstanceOf(APIError)
    await expect(getLiveHaltStatus()).rejects.toThrow('Failed to fetch')
  })

  it('rejects stopLiveTrading immediately while offline without sending any HTTP request', async () => {
    setNavigatorOnline(false)
    expect(isBrowserOffline()).toBe(true)
    const mockFetch = vi.fn()

    vi.stubGlobal('fetch', mockFetch)
    await expect(stopLiveTrading('manual stop')).rejects.toBeInstanceOf(OfflineLiveStopError)
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it('posts a trimmed strict reason JSON body to /api/live-halt/stop with CSRF header, bounded timeout, and skipRetry=true', async () => {
    const report = makeSweepReport(true)
    const mockFetch = vi.fn().mockResolvedValueOnce({
      ok: true,
      status: 200,
      statusText: 'OK',
      json: async () => report,
    })

    vi.stubGlobal('fetch', mockFetch)
    vi.mocked(getCookie).mockReturnValue('csrf-stop-token')

    const result = await stopLiveTrading('  manual operator halt  ')

    expect(result).toEqual(report)
    expect(mockFetch).toHaveBeenCalledTimes(1)
    const [url, init] = mockFetch.mock.calls[0] as [string, RequestInit]
    const headers = init.headers as Headers

    expect(url).toBe('/api/live-halt/stop')
    expect(init.method).toBe('POST')
    expect(init.credentials).toBe('include')
    expect(init.signal).toBeInstanceOf(AbortSignal)
    expect(headers.get('X-CSRF-Token')).toBe('csrf-stop-token')
    expect(headers.get('Content-Type')).toBe('application/json')
    expect(JSON.parse(String(init.body))).toEqual({ reason: 'manual operator halt' })
  })

  it('does not trigger generic 401 refresh or 403 CSRF retry on stopLiveTrading', async () => {
    const mockFetch = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 401,
        statusText: 'Unauthorized',
        json: async () => ({ detail: 'Session expired' }),
        clone() {
          return this
        },
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 403,
        statusText: 'Forbidden',
        json: async () => ({ detail: 'CSRF token mismatch' }),
        clone() {
          return this
        },
      })

    vi.stubGlobal('fetch', mockFetch)
    vi.mocked(getCookie).mockReturnValue('csrf-stop-token')

    await expect(stopLiveTrading('stop now')).rejects.toMatchObject({
      name: 'APIError',
      status: 401,
      message: 'Session expired',
    })
    await expect(stopLiveTrading('stop now')).rejects.toMatchObject({
      name: 'APIError',
      status: 403,
      message: 'CSRF token mismatch',
    })
    expect(mockFetch).toHaveBeenCalledTimes(2)
  })

  it('aborts hung stopLiveTrading POST headers or body reads at the bounded timeout deadline', async () => {
    vi.useFakeTimers()
    vi.spyOn(apiClient, 'request').mockImplementationOnce(
      () => new Promise<Response>(() => undefined)
    )

    const stopHang = stopLiveTrading('bounded stop')
    const stopExpectation = expect(stopHang).rejects.toThrow('Live safety request timed out')

    await vi.advanceTimersByTimeAsync(LIVE_SAFETY_REQUEST_TIMEOUT_MS)
    await stopExpectation
  })

  it('rejects empty or overlong stop reasons before sending any HTTP request', async () => {
    const spy = vi.spyOn(apiClient, 'request')

    await expect(stopLiveTrading('   ')).rejects.toThrow()
    await expect(
      stopLiveTrading('x'.repeat(LIVE_HALT_STOP_REASON_MAX_LENGTH + 1))
    ).rejects.toThrow()
    expect(spy).not.toHaveBeenCalled()
  })

  it('sends one release of the reviewed stop and never overrides unresolved orders', async () => {
    const { state } = makeSweepReport(false)
    const spy = vi.spyOn(apiClient, 'request').mockResolvedValueOnce(okResponse(state))

    await expect(
      releaseLiveStop({ episodeId: 'ep-1', reason: '  Spread is normal again  ' })
    ).resolves.toEqual(state)

    expect(spy).toHaveBeenCalledTimes(1)
    const [url, init] = spy.mock.calls[0] ?? []

    expect(url).toBe('/api/live-halt/reset')
    expect(init).toMatchObject({ method: 'POST' })
    expect(init?.signal).toBeInstanceOf(AbortSignal)
    expect(JSON.parse(String(init?.body))).toEqual({
      reason: 'Spread is normal again',
      episode_id: 'ep-1',
      override_unresolved: false,
    })
  })

  it.each([
    [
      'an expired session',
      { status: 401, detail: 'Session expired' },
      ['/api/live-halt/reset', '/api/auth/refresh', '/api/live-halt/reset'],
    ],
    [
      'an old CSRF token',
      { status: 403, detail: 'CSRF token mismatch' },
      ['/api/live-halt/reset', '/api/live-halt/reset'],
    ],
  ])('sends the release again after %s', async (_reason, { status, detail }, urls) => {
    const { state } = makeSweepReport(false)
    const mockFetch = vi.fn((url: string) => {
      const isRefused = mockFetch.mock.calls.length === 1

      if (isRefused) {
        return Promise.resolve(Response.json({ detail }, { status }))
      }

      return Promise.resolve(Response.json(url === '/api/live-halt/reset' ? state : {}))
    })

    apiClient.setTimeTravelAsOf(null)
    vi.stubGlobal('fetch', mockFetch)

    await expect(
      releaseLiveStop({ episodeId: 'ep-1', reason: 'Spread is normal again' })
    ).resolves.toEqual(state)
    expect(mockFetch.mock.calls.map(([url]) => url)).toEqual(urls)
  })

  it('takes no answer for a release that still shows a stop', async () => {
    vi.spyOn(apiClient, 'request').mockResolvedValueOnce(okResponse(makeSweepReport(true).state))

    await expect(
      releaseLiveStop({ episodeId: 'ep-1', reason: 'Spread is normal again' })
    ).rejects.toThrow('The answer to the release still shows a stop')
  })

  it('sends no release while offline, without a reason, or with a reason that is too long', async () => {
    const spy = vi.spyOn(apiClient, 'request')

    await expect(releaseLiveStop({ episodeId: 'ep-1', reason: '   ' })).rejects.toThrow()
    await expect(
      releaseLiveStop({
        episodeId: 'ep-1',
        reason: 'x'.repeat(LIVE_HALT_STOP_REASON_MAX_LENGTH + 1),
      })
    ).rejects.toThrow()

    setNavigatorOnline(false)
    await expect(
      releaseLiveStop({ episodeId: 'ep-1', reason: 'Spread is normal again' })
    ).rejects.toBeInstanceOf(OfflineLiveStopError)
    expect(spy).not.toHaveBeenCalled()
  })

  it('keeps the reason why the server refused a release', async () => {
    const detail = {
      error_code: 'live_halt_unresolved_orders',
      message: 'Two orders are not settled',
    }

    vi.spyOn(apiClient, 'request').mockResolvedValueOnce({
      ok: false,
      status: 409,
      statusText: 'Conflict',
      json: async () => ({ detail }),
    } as unknown as Response)

    await expect(
      releaseLiveStop({ episodeId: 'ep-1', reason: 'Spread is normal again' })
    ).rejects.toMatchObject({ name: 'APIError', status: 409, details: detail })
  })
})
