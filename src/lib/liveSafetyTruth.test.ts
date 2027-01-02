import { describe, it, expect } from 'vitest'
import { APIError } from './api/error'
import { OfflineLiveStopError } from './api/live-safety'
import {
  LIVE_SAFETY_CLOCK_SKEW_TOLERANCE_MS,
  LIVE_SAFETY_STALENESS_MS,
  canOperateFuturesKeeperLive,
  canReleaseLiveStop,
  canStopLiveTrading,
  classifyReleaseLiveStopError,
  classifyStopLiveTradingError,
  deriveHaltLatchDisplay,
  deriveHaltProtectionWarning,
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
  outcomes: Array<'requested' | 'pending' | 'failed' | 'unrequested'> = [],
  protectionOverrides: Partial<LiveHaltSweepReport['protection']> = {}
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
    ...protectionOverrides,
  },
})

describe('liveSafetyTruth', () => {
  describe('isLiveSafetyFetchStale', () => {
    it('treats recent reads and small sub-tick clock skew as fresh', () => {
      expect(isLiveSafetyFetchStale(NOW, NOW)).toBe(false)
      expect(isLiveSafetyFetchStale(NOW - LIVE_SAFETY_STALENESS_MS, NOW)).toBe(false)
      expect(isLiveSafetyFetchStale(NOW + LIVE_SAFETY_CLOCK_SKEW_TOLERANCE_MS, NOW)).toBe(false)
    })

    it('fails closed on expired, zero, non-finite, or far-future read-start timestamps', () => {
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
            isFetching: false,
            data: {
              mode: 'enabled',
              updatedAt: '2026-12-20T14:00:00Z',
              readStartedAt: NOW,
              epoch: 0,
            },
            error: null,
          },
          NOW,
          0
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
              isFetching: false,
              data: {
                mode: 'enabled',
                updatedAt: '2026-12-20T14:00:00Z',
                readStartedAt: NOW,
                epoch: 0,
              },
              error: new APIError('Forbidden', status, 'Forbidden'),
            },
            NOW,
            0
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
            isFetching: false,
            data: {
              mode: 'halted',
              updatedAt: '2026-12-20T14:00:00Z',
              readStartedAt: NOW,
              epoch: 0,
            },
            error: new APIError('Server error', 503, 'Service Unavailable'),
          },
          NOW,
          0
        )
      ).toEqual({
        status: 'unknown',
        unknownReason: 'failed',
        fetchedAt: null,
        updatedAt: null,
      })
    })

    it('returns loading, missing, and fenced unknown states accurately', () => {
      expect(
        deriveTradingModeDisplay(
          {
            authorized: true,
            isPending: true,
            isFetching: true,
            data: undefined,
            error: null,
          },
          NOW,
          0
        )
      ).toEqual({
        status: 'unknown',
        unknownReason: 'loading',
        fetchedAt: null,
        updatedAt: null,
      })

      expect(
        deriveTradingModeDisplay(
          {
            authorized: true,
            isPending: false,
            isFetching: false,
            data: undefined,
            error: null,
          },
          NOW,
          0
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
            isFetching: false,
            data: { mode: null, updatedAt: null, readStartedAt: NOW, epoch: 0 },
            error: null,
          },
          NOW,
          0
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
            isFetching: true,
            data: {
              mode: 'enabled',
              updatedAt: '2026-12-20T14:00:00Z',
              readStartedAt: NOW,
              epoch: 0,
            },
            error: null,
          },
          NOW,
          1
        )
      ).toEqual({
        status: 'unknown',
        unknownReason: 'loading',
        fetchedAt: null,
        updatedAt: null,
      })

      expect(
        deriveTradingModeDisplay(
          {
            authorized: true,
            isPending: false,
            isFetching: false,
            data: {
              mode: 'enabled',
              updatedAt: '2026-12-20T14:00:00Z',
              readStartedAt: NOW,
              epoch: 0,
            },
            error: null,
          },
          NOW,
          1
        )
      ).toEqual({
        status: 'unknown',
        unknownReason: 'stale',
        fetchedAt: null,
        updatedAt: null,
      })
    })

    it('demotes responses delayed past staleness ceiling using read-start time', () => {
      const started95sAgo = NOW - 95_000

      expect(
        deriveTradingModeDisplay(
          {
            authorized: true,
            isPending: false,
            isFetching: false,
            data: {
              mode: 'enabled',
              updatedAt: '2026-12-20T14:00:00Z',
              readStartedAt: started95sAgo,
              epoch: 1,
            },
            error: null,
          },
          NOW,
          1
        )
      ).toEqual({
        status: 'unknown',
        unknownReason: 'stale',
        fetchedAt: started95sAgo,
        updatedAt: null,
      })

      expect(
        deriveTradingModeDisplay(
          {
            authorized: true,
            isPending: false,
            isFetching: false,
            data: {
              mode: 'enabled',
              updatedAt: '2026-12-20T14:00:00Z',
              readStartedAt: 0,
              epoch: 1,
            },
            error: null,
          },
          NOW,
          1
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
              isFetching: false,
              data: { mode, updatedAt: '2026-12-20T14:00:00Z', readStartedAt: NOW, epoch: 1 },
              error: null,
            },
            NOW,
            1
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
            isFetching: false,
            data: { report: makeReport(false), readStartedAt: NOW, epoch: 0 },
            error: null,
          },
          NOW,
          0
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
            isFetching: false,
            data: undefined,
            error: new APIError('Forbidden', 403, 'Forbidden'),
          },
          NOW,
          0
        )
      ).toEqual({
        status: 'unknown',
        unknownReason: 'restricted',
        fetchedAt: null,
        report: null,
      })
    })

    it('returns failed, loading, missing, fenced, and stale unknown states independently', () => {
      expect(
        deriveHaltLatchDisplay(
          {
            authorized: true,
            isPending: false,
            isFetching: false,
            data: { report: makeReport(true), readStartedAt: NOW, epoch: 1 },
            error: new Error('network lost'),
          },
          NOW,
          1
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
            isFetching: true,
            data: undefined,
            error: null,
          },
          NOW,
          0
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
            isFetching: false,
            data: undefined,
            error: null,
          },
          NOW,
          0
        )
      ).toEqual({
        status: 'unknown',
        unknownReason: 'missing',
        fetchedAt: null,
        report: null,
      })

      expect(
        deriveHaltLatchDisplay(
          {
            authorized: true,
            isPending: false,
            isFetching: true,
            data: { report: makeReport(false), readStartedAt: NOW, epoch: 0 },
            error: null,
          },
          NOW,
          1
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
            isFetching: false,
            data: { report: makeReport(false), readStartedAt: NOW, epoch: 0 },
            error: null,
          },
          NOW,
          1
        )
      ).toEqual({
        status: 'unknown',
        unknownReason: 'stale',
        fetchedAt: null,
        report: null,
      })

      const started95sAgo = NOW - 95_000

      expect(
        deriveHaltLatchDisplay(
          {
            authorized: true,
            isPending: false,
            isFetching: false,
            data: { report: makeReport(false), readStartedAt: started95sAgo, epoch: 1 },
            error: null,
          },
          NOW,
          1
        )
      ).toEqual({
        status: 'unknown',
        unknownReason: 'stale',
        fetchedAt: started95sAgo,
        report: null,
      })
    })

    it('distinguishes fresh post-fence latched and released states', () => {
      const latchedReport = makeReport(true)
      const releasedReport = makeReport(false)

      expect(
        deriveHaltLatchDisplay(
          {
            authorized: true,
            isPending: false,
            isFetching: false,
            data: { report: latchedReport, readStartedAt: NOW, epoch: 2 },
            error: null,
          },
          NOW,
          2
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
            isFetching: false,
            data: { report: releasedReport, readStartedAt: NOW, epoch: 2 },
            error: null,
          },
          NOW,
          2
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

  describe('deriveHaltProtectionWarning', () => {
    it('warns on unconfirmed protection and on confirmed protective cancels with open positions', () => {
      expect(
        deriveHaltProtectionWarning(makeReport(true, [], { protective_cancels_state: 'pending' }))
      ).toBe('unconfirmed')
      expect(
        deriveHaltProtectionWarning(makeReport(true, [], { protective_cancels_state: 'unknown' }))
      ).toBe('unconfirmed')
      expect(
        deriveHaltProtectionWarning(
          makeReport(true, [], {
            protective_cancels_state: 'known',
            cancelled_protective_orders: [
              {
                wallet_public_id: 'w-1',
                exchange: 'kraken',
                instrument: 'BTC-EUR',
                client_order_id: 'cid-1',
                exchange_order_id: 'ex-1',
                order_type: 'stop_loss',
                reduce_only: true,
              },
            ],
            open_positions: [
              {
                wallet_public_id: 'w-1',
                instrument: 'BTC-EUR',
                side: 'long',
                quantity: 0.01,
              },
            ],
          })
        )
      ).toBe('cancelled_with_open_positions')
      expect(
        deriveHaltProtectionWarning(
          makeReport(true, [], {
            protective_cancels_state: 'known',
            cancelled_protective_orders: null,
            open_positions: null,
          })
        )
      ).toBeNull()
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
    it('classifies offline, 401/403, 422, and ambiguous errors fail-closed', () => {
      expect(classifyStopLiveTradingError(new OfflineLiveStopError())).toBe('offline')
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

  describe('canReleaseLiveStop', () => {
    const admin = makeUserProfile({
      username: 'owner',
      role: 'admin',
      is_active: true,
      delegate_public_id: null,
      effective_permissions: [...ROLE_PERMISSIONS.admin],
    })

    it('permits an active human administrator', () => {
      expect(canReleaseLiveStop(true, admin)).toBe(true)
    })

    it('denies everybody else, also somebody who may only set the stop', () => {
      expect(canReleaseLiveStop(false, admin)).toBe(false)
      expect(canReleaseLiveStop(true, null)).toBe(false)
      expect(canReleaseLiveStop(true, { ...admin, is_active: false })).toBe(false)
      expect(canReleaseLiveStop(true, { ...admin, delegate_public_id: 'del-1' })).toBe(false)
      expect(canReleaseLiveStop(true, { ...admin, role: 'ai_delegate' })).toBe(false)
      expect(
        canReleaseLiveStop(true, {
          ...admin,
          effective_permissions: [Permission.STOP_LIVE_TRADING],
        })
      ).toBe(false)
    })
  })

  describe('canOperateFuturesKeeperLive', () => {
    const owner = makeUserProfile({
      username: 'owner',
      role: 'admin',
      is_active: true,
      delegate_public_id: null,
      effective_permissions: [...ROLE_PERMISSIONS.admin],
    })

    it('permits only an active human holding operate:futures_keeper_live', () => {
      expect(canOperateFuturesKeeperLive(true, owner)).toBe(true)
      expect(canOperateFuturesKeeperLive(false, owner)).toBe(false)
      expect(canOperateFuturesKeeperLive(true, null)).toBe(false)
      expect(canOperateFuturesKeeperLive(true, { ...owner, is_active: false })).toBe(false)
      expect(
        canOperateFuturesKeeperLive(true, {
          ...owner,
          role: 'operator',
          effective_permissions: [...ROLE_PERMISSIONS.operator],
        })
      ).toBe(false)
      expect(canOperateFuturesKeeperLive(true, { ...owner, delegate_public_id: 'del-1' })).toBe(
        false
      )
      expect(canOperateFuturesKeeperLive(true, { ...owner, role: 'ai_delegate' })).toBe(false)
      expect(
        canOperateFuturesKeeperLive(true, {
          ...owner,
          effective_permissions: [Permission.STOP_LIVE_TRADING],
        })
      ).toBe(false)
    })
  })

  describe('classifyReleaseLiveStopError', () => {
    const conflict = (details: unknown) => new APIError('Conflict', 409, 'Conflict', details)

    it.each([
      ['live_halt_episode_mismatch', 'episode_mismatch'],
      ['live_halt_not_latched', 'not_latched'],
      ['live_halt_reset_requires_halted_mode', 'mode_not_halted'],
      ['live_halt_unresolved_orders', 'unresolved_orders'],
      ['live_loss_limit_reached', 'loss_limit_reached'],
      ['live_loss_sample_stale', 'loss_sample_stale'],
      ['live_loss_budget_displaced', 'budget_displaced'],
      ['something_new', 'refused'],
    ])('reads the refusal %s as %s', (code, kind) => {
      expect(classifyReleaseLiveStopError(conflict({ error_code: code }))).toBe(kind)
    })

    it.each([undefined, null, 'plain text', {}])(
      'keeps a refusal without a known reason a refusal: %j',
      details => {
        expect(classifyReleaseLiveStopError(conflict(details))).toBe('refused')
      }
    )

    it('never calls an unclear answer a refusal', () => {
      expect(classifyReleaseLiveStopError(new OfflineLiveStopError())).toBe('offline')
      expect(classifyReleaseLiveStopError(new APIError('Forbidden', 403, 'Forbidden'))).toBe(
        'denied'
      )
      expect(classifyReleaseLiveStopError(new APIError('Invalid', 422, 'Unprocessable'))).toBe(
        'refused'
      )
      expect(classifyReleaseLiveStopError(new APIError('Unavailable', 503, 'Unavailable'))).toBe(
        'unknown_outcome'
      )
      expect(classifyReleaseLiveStopError(new TypeError('Failed to fetch'))).toBe('unknown_outcome')
    })
  })
})
