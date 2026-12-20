import { describe, it, expect, vi, beforeEach } from 'vitest'
import { apiClient } from '../apiClient'
import {
  LIVE_HALT_STOP_REASON_MAX_LENGTH,
  getLiveHaltStatus,
  getLiveTradingMode,
  stopLiveTrading,
} from './live-safety'
import { getCookie } from '../utils'

vi.mock('../utils', () => ({
  getCookie: vi.fn(() => 'csrf-stop-token'),
}))
import type { LiveHaltSweepReport, SettingListResponse } from '../../types/api'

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

describe('live-safety API client', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    apiClient.setTimeTravelAsOf('2026-01-01T00:00:00Z')
    apiClient.setOperatorScope('op-1')
    apiClient.setWalletScope('wallet-1')
  })

  it.each(['halted', 'reduce_only', 'enabled'] as const)(
    'reads valid live_trading_mode %s via requestJSON without attaching scope or as_of params and discards sibling settings',
    async modeValue => {
      const spy = vi.spyOn(apiClient, 'requestJSON').mockResolvedValueOnce(
        makeSettingList([
          { key: 'egress_tunnel_secret', value: 'do-not-expose' },
          { key: 'live_trading_mode', value: modeValue, updated_at: '2026-12-20T13:59:00Z' },
        ])
      )

      const result = await getLiveTradingMode()

      expect(spy).toHaveBeenCalledWith('/api/settings?category=risk', { method: 'GET' })
      expect(result).toEqual({
        mode: modeValue,
        updatedAt: '2026-12-20T13:59:00Z',
      })
    }
  )

  it('returns null mode when live_trading_mode key is absent', async () => {
    vi.spyOn(apiClient, 'requestJSON').mockResolvedValueOnce(
      makeSettingList([{ key: 'live_max_order_notional_eur', value: '25' }])
    )

    await expect(getLiveTradingMode()).resolves.toEqual({ mode: null, updatedAt: null })
  })

  it('returns null mode when live_trading_mode holds an unexpected value', async () => {
    vi.spyOn(apiClient, 'requestJSON').mockResolvedValueOnce(
      makeSettingList([{ key: 'live_trading_mode', value: 'secret_invalid_mode' }])
    )

    await expect(getLiveTradingMode()).resolves.toEqual({ mode: null, updatedAt: null })
  })

  it('reads durable live halt status directly via requestJSON without scope or as_of params', async () => {
    const report = makeSweepReport(true)
    const spy = vi.spyOn(apiClient, 'requestJSON').mockResolvedValueOnce(report)

    const result = await getLiveHaltStatus()

    expect(spy).toHaveBeenCalledWith('/api/live-halt/status', { method: 'GET' })
    expect(result).toEqual(report)
  })

  it('posts a trimmed strict reason JSON body to /api/live-halt/stop with CSRF header and validates the sweep report', async () => {
    const report = makeSweepReport(true)
    const mockFetch = vi.fn().mockResolvedValueOnce({
      ok: true,
      status: 200,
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
    expect(headers.get('X-CSRF-Token')).toBe('csrf-stop-token')
    expect(headers.get('Content-Type')).toBe('application/json')
    expect(JSON.parse(String(init.body))).toEqual({ reason: 'manual operator halt' })
    vi.unstubAllGlobals()
  })

  it('rejects empty or overlong stop reasons before sending any HTTP request', async () => {
    const spy = vi.spyOn(apiClient, 'requestJSON')

    await expect(stopLiveTrading('   ')).rejects.toThrow()
    await expect(
      stopLiveTrading('x'.repeat(LIVE_HALT_STOP_REASON_MAX_LENGTH + 1))
    ).rejects.toThrow()
    expect(spy).not.toHaveBeenCalled()
  })
})
