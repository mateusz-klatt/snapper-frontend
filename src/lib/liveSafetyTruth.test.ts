import { describe, it, expect } from 'vitest'
import { APIError } from './api/error'
import {
  LIVE_SAFETY_CLOCK_SKEW_TOLERANCE_MS,
  LIVE_SAFETY_STALENESS_MS,
  canStopLiveTrading,
  classifyStopLiveTradingError,
  deriveHaltLatchDisplay,
  deriveTradingModeDisplay,
  isLiveSafetyFetchStale,
  summarizeHaltCancels,
} from './liveSafetyTruth'
import { makeUserProfile } from '../test/factories'
import { Permission, ROLE_PERMISSIONS } from '../types/permissions.generated'
import type { LiveHaltSweepReport } from '../types/api'

const NOW = Date.parse('2026-12-20T14:15:00.000Z')

const makeReport = (
  latched: boolean,
  outcomes: Array<'requested' | 'pending' | 'failed' | 'unrequested'> = []
): LiveHaltSweepReport => ({
  state: {
    latched,
    episode_id: latched ? 'ep-1' : null,
    reason: latched ? 'operator stop' : '',
    actor_kind: latched ? 'owner' : 'system',
    actor: latched ? 'owner-1' : 'system',
    latched_at: latched ? '2026-12-20T14:10:00Z' : null,
    changed_at: '2026-12-20T14:10:00Z',
  },
  already_latched: latched,
  results: outcomes.map((outcome, index) => ({
    target_command_public_id: `target-${index}`,
    client_order_id: `cid-${index}`,
    exchange: 'kraken',
    instrument: 'BTC-EUR',
    target_status: 'open',
    cancel_command_public_id: outcome === 'unrequested' ? null : `cancel-${index}`,
    cancel_status: outcome === 'unrequested' ? null : 'created',
    cancel_error: outcome === 'failed' ? 'timeout' : null,
    attempt: outcome === 'unrequested' ? 0 : 1,
    outcome,
  })),
  sweep_error: null,
  protection: {
    protective_cancels_state: 'known',
    cancelled_protective_orders: [],
    open_positions: [],
  },
})

describe('liveSafetyTruth', () => {
  describe('isLiveSafetyFetchStale', () => {
    it('treats recent reads and small sub-tick clock skew as fresh', () => {
      expect(isLiveSafetyFetchStale(NOW, NOW)).toBe(false)
      expect(isLiveSafetyFetchStale(NOW - LIVE_SAFETY_STALENESS_MS, NOW)).toBe(false)
      expect(isLiveSafetyFetchStale(NOW + LIVE_SAFETY_CLOCK_SKEW_TOLERANCE_MS, NOW)).toBe(false)
    })

    it('fails closed on expired, zero, non-finite, or far-future timestamps', () => {
      expect(isLiveSafetyFetchStale(NOW - LIVE_SAFETY_STALENESS_MS - 1, NOW)).toBe(true)
      expect(isLiveSafetyFetchStale(0, NOW)).toBe(true)
      expect(isLiveSafetyFetchStale(Number.NaN, NOW)).toBe(true)
      expect(isLiveSafetyFetchStale(NOW, Number.NaN)).toBe(true)
      expect(isLiveSafetyFetchStale(NOW + LIVE_SAFETY_CLOCK_SKEW_TOLERANCE_MS + 1, NOW)).toBe(true)
    })
  })

  describe('deriveTradingModeDisplay', () => {
    it('returns restricted unknown when caller lacks permission', () => {
      expect(
        deriveTradingModeDisplay(
          {
            authorized: false,
            isPending: false,
            data: { mode: 'enabled', updatedAt: '2026-12-20T14:00:00Z' },
            error: null,
            dataUpdatedAt: NOW,
          },
          NOW
        )
      ).toEqual({
        status: 'unknown',
        unknownReason: 'restricted',
        fetchedAt: null,
        updatedAt: null,
      })
    })

    it('maps 401 and 403 API errors to restricted unknown even when cached data exists', () => {
      for (const status of [401, 403]) {
        expect(
          deriveTradingModeDisplay(
            {
              authorized: true,
              isPending: false,
              data: { mode: 'enabled', updatedAt: '2026-12-20T14:00:00Z' },
              error: new APIError('Forbidden', status, 'Forbidden'),
              dataUpdatedAt: NOW,
            },
            NOW
          )
        ).toEqual({
          status: 'unknown',
          unknownReason: 'restricted',
          fetchedAt: null,
          updatedAt: null,
        })
      }
    })

    it('maps non-auth errors to failed unknown and overrides stale cached data', () => {
      expect(
        deriveTradingModeDisplay(
          {
            authorized: true,
            isPending: false,
            data: { mode: 'halted', updatedAt: '2026-12-20T14:00:00Z' },
            error: new APIError('Server error', 503, 'Service Unavailable'),
            dataUpdatedAt: NOW,
          },
          NOW
        )
      ).toEqual({
        status: 'unknown',
        unknownReason: 'failed',
        fetchedAt: null,
        updatedAt: null,
      })
    })

    it('returns loading unknown while initial read is pending', () => {
      expect(
        deriveTradingModeDisplay(
          {
            authorized: true,
            isPending: true,
            data: undefined,
            error: null,
            dataUpdatedAt: 0,
          },
          NOW
        )
      ).toEqual({
        status: 'unknown',
        unknownReason: 'loading',
        fetchedAt: null,
        updatedAt: null,
      })
    })

    it('returns missing unknown when data or mode is absent', () => {
      expect(
        deriveTradingModeDisplay(
          {
            authorized: true,
            isPending: false,
            data: undefined,
            error: null,
            dataUpdatedAt: NOW,
          },
          NOW
        )
      ).toEqual({
        status: 'unknown',
        unknownReason: 'missing',
        fetchedAt: null,
        updatedAt: null,
      })

      expect(
        deriveTradingModeDisplay(
          {
            authorized: true,
            isPending: false,
            data: { mode: null, updatedAt: null },
            error: null,
            dataUpdatedAt: NOW,
          },
          NOW
        )
      ).toEqual({
        status: 'unknown',
        unknownReason: 'missing',
        fetchedAt: null,
        updatedAt: null,
      })
    })

    it('demotes stale reads to unknown while preserving valid last fetch timestamp', () => {
      const staleAt = NOW - LIVE_SAFETY_STALENESS_MS - 10_000

      expect(
        deriveTradingModeDisplay(
          {
            authorized: true,
            isPending: false,
            data: { mode: 'enabled', updatedAt: '2026-12-20T14:00:00Z' },
            error: null,
            dataUpdatedAt: staleAt,
          },
          NOW
        )
      ).toEqual({
        status: 'unknown',
        unknownReason: 'stale',
        fetchedAt: staleAt,
        updatedAt: null,
      })

      expect(
        deriveTradingModeDisplay(
          {
            authorized: true,
            isPending: false,
            data: { mode: 'enabled', updatedAt: '2026-12-20T14:00:00Z' },
            error: null,
            dataUpdatedAt: 0,
          },
          NOW
        )
      ).toEqual({
        status: 'unknown',
        unknownReason: 'stale',
        fetchedAt: null,
        updatedAt: null,
      })
    })

    it.each(['halted', 'reduce_only', 'enabled'] as const)(
      'returns %s when authorized and fresh',
      mode => {
        expect(
          deriveTradingModeDisplay(
            {
              authorized: true,
              isPending: false,
              data: { mode, updatedAt: '2026-12-20T14:00:00Z' },
              error: null,
              dataUpdatedAt: NOW,
            },
            NOW
          )
        ).toEqual({
          status: mode,
          unknownReason: null,
          fetchedAt: NOW,
          updatedAt: '2026-12-20T14:00:00Z',
        })
      }
    )
  })

  describe('deriveHaltLatchDisplay', () => {
    it('returns restricted unknown when unauthorized or denied with 403', () => {
      expect(
        deriveHaltLatchDisplay(
          {
            authorized: false,
            isPending: false,
            data: makeReport(false),
            error: null,
            dataUpdatedAt: NOW,
          },
          NOW
        )
      ).toEqual({
        status: 'unknown',
        unknownReason: 'restricted',
        fetchedAt: null,
        report: null,
      })

      expect(
        deriveHaltLatchDisplay(
          {
            authorized: true,
            isPending: false,
            data: undefined,
            error: new APIError('Forbidden', 403, 'Forbidden'),
            dataUpdatedAt: 0,
          },
          NOW
        )
      ).toEqual({
        status: 'unknown',
        unknownReason: 'restricted',
        fetchedAt: null,
        report: null,
      })
    })

    it('returns failed, loading, missing, and stale unknown states independently', () => {
      expect(
        deriveHaltLatchDisplay(
          {
            authorized: true,
            isPending: false,
            data: makeReport(true),
            error: new Error('network lost'),
            dataUpdatedAt: NOW,
          },
          NOW
        )
      ).toEqual({
        status: 'unknown',
        unknownReason: 'failed',
        fetchedAt: null,
        report: null,
      })

      expect(
        deriveHaltLatchDisplay(
          {
            authorized: true,
            isPending: true,
            data: undefined,
            error: null,
            dataUpdatedAt: 0,
          },
          NOW
        )
      ).toEqual({
        status: 'unknown',
        unknownReason: 'loading',
        fetchedAt: null,
        report: null,
      })

      expect(
        deriveHaltLatchDisplay(
          {
            authorized: true,
            isPending: false,
            data: undefined,
            error: null,
            dataUpdatedAt: NOW,
          },
          NOW
        )
      ).toEqual({
        status: 'unknown',
        unknownReason: 'missing',
        fetchedAt: null,
        report: null,
      })

      const staleAt = NOW - LIVE_SAFETY_STALENESS_MS - 5_000

      expect(
        deriveHaltLatchDisplay(
          {
            authorized: true,
            isPending: false,
            data: makeReport(true),
            error: null,
            dataUpdatedAt: staleAt,
          },
          NOW
        )
      ).toEqual({
        status: 'unknown',
        unknownReason: 'stale',
        fetchedAt: staleAt,
        report: null,
      })
    })

    it('distinguishes fresh latched and released states', () => {
      const latchedReport = makeReport(true)
      const releasedReport = makeReport(false)

      expect(
        deriveHaltLatchDisplay(
          {
            authorized: true,
            isPending: false,
            data: latchedReport,
            error: null,
            dataUpdatedAt: NOW,
          },
          NOW
        )
      ).toEqual({
        status: 'latched',
        unknownReason: null,
        fetchedAt: NOW,
        report: latchedReport,
      })

      expect(
        deriveHaltLatchDisplay(
          {
            authorized: true,
            isPending: false,
            data: releasedReport,
            error: null,
            dataUpdatedAt: NOW,
          },
          NOW
        )
      ).toEqual({
        status: 'released',
        unknownReason: null,
        fetchedAt: NOW,
        report: releasedReport,
      })
    })
  })

  describe('summarizeHaltCancels', () => {
    it('counts pending and failed cancel outcomes separately', () => {
      const report = makeReport(true, ['requested', 'pending', 'failed', 'unrequested'])

      expect(summarizeHaltCancels(report)).toEqual({
        total: 4,
        pendingCount: 2,
        failedCount: 2,
      })
    })
  })

  describe('canStopLiveTrading', () => {
    it('permits an active human principal with stop:live_trading', () => {
      const admin = makeUserProfile({
        username: 'owner',
        role: 'admin',
        is_active: true,
        delegate_public_id: null,
        effective_permissions: [...ROLE_PERMISSIONS.admin],
      })

      expect(canStopLiveTrading(true, admin)).toBe(true)
      expect(
        canStopLiveTrading(
          true,
          makeUserProfile({
            username: 'owner2',
            role: 'admin',
            is_active: true,
            effective_permissions: [Permission.STOP_LIVE_TRADING],
          })
        )
      ).toBe(true)
    })

    it('denies unauthenticated, null, inactive, delegated, AI-role, and unpermitted actors', () => {
      const admin = makeUserProfile({
        username: 'owner',
        role: 'admin',
        is_active: true,
        effective_permissions: [...ROLE_PERMISSIONS.admin],
      })

      expect(canStopLiveTrading(false, admin)).toBe(false)
      expect(canStopLiveTrading(true, null)).toBe(false)
      expect(canStopLiveTrading(true, { ...admin, is_active: false })).toBe(false)
      expect(canStopLiveTrading(true, { ...admin, delegate_public_id: 'del-1' })).toBe(false)
      expect(canStopLiveTrading(true, { ...admin, role: 'ai_delegate' })).toBe(false)
      expect(
        canStopLiveTrading(
          true,
          makeUserProfile({
            username: 'operator',
            role: 'operator',
            is_active: true,
            effective_permissions: [...ROLE_PERMISSIONS.operator],
          })
        )
      ).toBe(false)
    })
  })

  describe('classifyStopLiveTradingError', () => {
    it('classifies 401/403 as denied, 422 as invalid_reason, and all ambiguous errors as unknown_outcome', () => {
      expect(classifyStopLiveTradingError(new APIError('Unauthorized', 401, 'Unauthorized'))).toBe(
        'denied'
      )
      expect(classifyStopLiveTradingError(new APIError('Forbidden', 403, 'Forbidden'))).toBe(
        'denied'
      )
      expect(classifyStopLiveTradingError(new APIError('Invalid', 422, 'Unprocessable'))).toBe(
        'invalid_reason'
      )
      expect(classifyStopLiveTradingError(new APIError('Unavailable', 503, 'Unavailable'))).toBe(
        'unknown_outcome'
      )
      expect(classifyStopLiveTradingError(new TypeError('Failed to fetch'))).toBe('unknown_outcome')
    })
  })
})
