import { describe, expect, it } from 'vitest'
import {
  CLASSIFIABLE_VENUE_METHODS,
  classifiableMethodsForExchange,
  deriveReconciliation,
  reconciliationTone,
  type ReconciliationDisplayStatus,
  type ReconciliationTone,
} from './reconciliation'
import type { PortfolioAccountState, RealPortfolioReconciliationMethod } from '../types/api'

type Reconciliation = PortfolioAccountState['reconciliation']
type DriftEpisode = NonNullable<Reconciliation['open_drift_episode']>

const makeDriftEpisode = (overrides: Partial<DriftEpisode> = {}): DriftEpisode => ({
  public_id: 'drift-1',
  status: 'open',
  opened_at: '2026-07-15T10:00:00Z',
  trigger_observation_id: 10,
  last_observation_id: 12,
  details_source_observation_id: 12,
  latest_full_mismatch_count: 3,
  ...overrides,
})

const makeReconciliation = (overrides: Partial<Reconciliation> = {}): Reconciliation => ({
  method: 'spot_execution_replay',
  evaluation_status: 'incomplete',
  effective_status: 'incomplete',
  is_authoritative: false,
  evaluated_at: null,
  current_observation_id: null,
  last_full_observation_id: null,
  detail_source_observation_id: null,
  last_full_outcome: null,
  consecutive_full_mismatches: 0,
  anchor_public_id: null,
  venue_account_state_public_id: null,
  venue_account_observation_id: null,
  source_watermark_kind: null,
  source_watermark: null,
  expected: null,
  actual: null,
  difference: null,
  tolerance: null,
  reconciled_at: null,
  authoritative_until: null,
  error: null,
  open_drift_episode: null,
  ...overrides,
})

describe('deriveReconciliation', () => {
  it('derives an authoritative match as reconciled', () => {
    expect(
      deriveReconciliation(
        makeReconciliation({ effective_status: 'matched', is_authoritative: true }),
        true
      )
    ).toEqual({
      displayStatus: 'reconciled',
      method: 'spotExecutionReplay',
      openDriftMismatchCount: null,
    })
  })

  it('fails a non-authoritative match closed as unverified', () => {
    expect(
      deriveReconciliation(
        makeReconciliation({ effective_status: 'matched', is_authoritative: false }),
        true
      )
    ).toEqual({
      displayStatus: 'unverified',
      method: 'spotExecutionReplay',
      openDriftMismatchCount: null,
    })
  })

  it('demotes a server-authoritative match when client authority has expired', () => {
    expect(
      deriveReconciliation(
        makeReconciliation({ effective_status: 'matched', is_authoritative: true }),
        false
      )
    ).toEqual({
      displayStatus: 'stale',
      method: 'spotExecutionReplay',
      openDriftMismatchCount: null,
    })
  })

  it('derives an authoritative mismatch without an open episode as drift detected', () => {
    expect(
      deriveReconciliation(
        makeReconciliation({ effective_status: 'mismatched', is_authoritative: true }),
        true
      )
    ).toEqual({
      displayStatus: 'driftDetected',
      method: 'spotExecutionReplay',
      openDriftMismatchCount: null,
    })
  })

  it('derives an authoritative mismatch with an open episode from its latest mismatch count', () => {
    expect(
      deriveReconciliation(
        makeReconciliation({
          effective_status: 'mismatched',
          is_authoritative: true,
          open_drift_episode: makeDriftEpisode({ latest_full_mismatch_count: 0 }),
        }),
        true
      )
    ).toEqual({
      displayStatus: 'openDrift',
      method: 'spotExecutionReplay',
      openDriftMismatchCount: 0,
    })
  })

  it('demotes a server-authoritative mismatch and suppresses open drift when client authority has expired', () => {
    expect(
      deriveReconciliation(
        makeReconciliation({
          effective_status: 'mismatched',
          is_authoritative: true,
          open_drift_episode: makeDriftEpisode({ latest_full_mismatch_count: 7 }),
        }),
        false
      )
    ).toEqual({
      displayStatus: 'stale',
      method: 'spotExecutionReplay',
      openDriftMismatchCount: null,
    })
  })

  it('fails a non-authoritative mismatch without an open episode closed as unverified', () => {
    expect(
      deriveReconciliation(
        makeReconciliation({ effective_status: 'mismatched', is_authoritative: false }),
        true
      )
    ).toEqual({
      displayStatus: 'unverified',
      method: 'spotExecutionReplay',
      openDriftMismatchCount: null,
    })
  })

  it('does not surface an open episode from a non-authoritative mismatch', () => {
    expect(
      deriveReconciliation(
        makeReconciliation({
          effective_status: 'mismatched',
          is_authoritative: false,
          open_drift_episode: makeDriftEpisode(),
        }),
        true
      )
    ).toEqual({
      displayStatus: 'unverified',
      method: 'spotExecutionReplay',
      openDriftMismatchCount: null,
    })
  })

  it('derives an unclassified incomplete result as an operator action', () => {
    expect(
      deriveReconciliation(
        makeReconciliation({ effective_status: 'incomplete', method: 'unclassified' }),
        true
      )
    ).toEqual({
      displayStatus: 'unclassified',
      method: 'unclassified',
      openDriftMismatchCount: null,
    })
  })

  it.each(['futures_position', 'spot_execution_replay', 'margin_ledger_replay'] as const)(
    'derives incomplete %s reconciliation as not yet reconciled',
    method => {
      const expectedMethod = {
        futures_position: 'futuresPosition',
        spot_execution_replay: 'spotExecutionReplay',
        margin_ledger_replay: 'marginLedgerReplay',
      } as const

      expect(
        deriveReconciliation(makeReconciliation({ effective_status: 'incomplete', method }), true)
      ).toEqual({
        displayStatus: 'notReconciled',
        method: expectedMethod[method],
        openDriftMismatchCount: null,
      })
    }
  )

  it('reports the missing opening balance for incomplete spot reconciliation', () => {
    expect(deriveReconciliation(makeReconciliation({ error: 'missing_anchor' }), true)).toEqual({
      displayStatus: 'missingBaseline',
      method: 'spotExecutionReplay',
      openDriftMismatchCount: null,
    })
  })

  it('keeps the generic evidence status for a different incomplete spot result', () => {
    expect(
      deriveReconciliation(makeReconciliation({ error: 'unproven_execution_prefix' }), true)
    ).toEqual({
      displayStatus: 'notReconciled',
      method: 'spotExecutionReplay',
      openDriftMismatchCount: null,
    })
  })

  it('does not use the spot-specific reason for incomplete futures reconciliation', () => {
    expect(
      deriveReconciliation(
        makeReconciliation({ method: 'futures_position', error: 'missing_anchor' }),
        true
      )
    ).toEqual({
      displayStatus: 'notReconciled',
      method: 'futuresPosition',
      openDriftMismatchCount: null,
    })
  })

  it.each([
    ['trade_balance_unavailable', 'tradeBalanceUnavailable'],
    ['awaiting_closing_capture', 'awaitingClosingCapture'],
    ['cash_loan_baseline_missing', 'borrowingVerification'],
    ['cash_loan_observation_expired', 'borrowingVerification'],
    ['cash_loan_baseline_scope_mismatch', 'startingPointMismatch'],
    ['account_capture_credit_not_excluded', 'creditOrLoanActivity'],
    ['cash_loan_credit_not_excluded', 'creditOrLoanActivity'],
    ['cash_loan_posting_seen', 'creditOrLoanActivity'],
    ['credit_line_unsupported', 'creditOrLoanActivity'],
    ['credit_used', 'creditOrLoanActivity'],
    ['flexline_posting_unsupported', 'creditOrLoanActivity'],
    ['margin_conversion_rate_unproven', 'leveragedActivity'],
    ['margin_conversion_unproven', 'leveragedActivity'],
    ['margin_execution', 'leveragedActivity'],
    ['margin_fill_order_unproven', 'leveragedActivity'],
    ['margin_not_excluded', 'leveragedActivity'],
    ['margin_partial_close_unproven', 'leveragedActivity'],
    ['margin_position_open', 'leveragedActivity'],
    ['margin_rollover_unproven', 'leveragedActivity'],
    ['margin_split_opening_unproven', 'leveragedActivity'],
    ['margin_third_asset_conversion_unproven', 'leveragedActivity'],
    ['account_capture_open_orders_not_excluded', 'openActivityNotFlat'],
    ['account_capture_position_not_flat', 'openActivityNotFlat'],
    ['open_orders_not_excluded', 'openActivityNotFlat'],
    ['unknown_asset', 'unsupportedLedgerEntry'],
    ['unsupported_asset_class', 'unsupportedLedgerEntry'],
    ['unsupported_posting', 'unsupportedLedgerEntry'],
    ['unsupported_result_asset', 'unsupportedLedgerEntry'],
    ['ledger_backlog', 'incompleteLedgerHistory'],
    ['ledger_cursor_gap', 'incompleteLedgerHistory'],
    ['account_capture_checks_failed', 'checkIncomplete'],
    ['ambiguous_trade_legs', 'checkIncomplete'],
    ['cash_checkpoint_source_revoked', 'checkIncomplete'],
    ['duplicate_balance', 'checkIncomplete'],
    ['inventory_coverage', 'checkIncomplete'],
    ['receipt_posting_not_stored', 'checkIncomplete'],
    ['rounding_unproven', 'checkIncomplete'],
    ['source_version_conflict', 'checkIncomplete'],
    ['stored_posting_missing', 'checkIncomplete'],
    ['unattributed_trade_legs', 'checkIncomplete'],
    ['balance_scale_mismatch', 'ledgerEvidenceConflict'],
    ['cash_account_holds_disagree', 'ledgerEvidenceConflict'],
    ['cash_account_native_totals_disagree', 'ledgerEvidenceConflict'],
    ['cash_opening_ledger_balance_mismatch', 'ledgerEvidenceConflict'],
    ['posting_scale_mismatch', 'ledgerEvidenceConflict'],
    ['window_chain_overlap_mismatch', 'ledgerEvidenceConflict'],
  ])(
    'derives incomplete margin reason %s without changing its status',
    (error, incompleteReason) => {
      expect(
        deriveReconciliation(makeReconciliation({ method: 'margin_ledger_replay', error }), true)
      ).toEqual({
        displayStatus: 'notReconciled',
        method: 'marginLedgerReplay',
        openDriftMismatchCount: null,
        incompleteReason,
      })
    }
  )

  it.each([
    null,
    'missing_anchor',
    'future_margin_reason',
    '__proto__',
    'trade_balance_unavailable: private venue details',
  ])('keeps the neutral fallback for unrecognised margin reason %s', error => {
    expect(
      deriveReconciliation(makeReconciliation({ method: 'margin_ledger_replay', error }), true)
    ).toEqual({
      displayStatus: 'notReconciled',
      method: 'marginLedgerReplay',
      openDriftMismatchCount: null,
    })
  })

  it.each(['futures_position', 'spot_execution_replay'] as const)(
    'does not use a margin reason for incomplete %s reconciliation',
    method => {
      expect(
        deriveReconciliation(makeReconciliation({ method, error: 'ledger_cursor_gap' }), true)
      ).not.toHaveProperty('incompleteReason')
    }
  )

  it('explains unavailable TradeBalance on a stale margin result without restoring old drift', () => {
    expect(
      deriveReconciliation(
        makeReconciliation({
          method: 'margin_ledger_replay',
          effective_status: 'stale',
          error: 'trade_balance_unavailable',
          open_drift_episode: makeDriftEpisode(),
        }),
        true
      )
    ).toEqual({
      displayStatus: 'stale',
      method: 'marginLedgerReplay',
      openDriftMismatchCount: null,
      incompleteReason: 'tradeBalanceUnavailable',
    })
  })

  it.each(['futures_position', 'spot_execution_replay'] as const)(
    'does not use the TradeBalance diagnostic for stale %s reconciliation',
    method => {
      expect(
        deriveReconciliation(
          makeReconciliation({
            method,
            effective_status: 'stale',
            error: 'trade_balance_unavailable',
          }),
          true
        )
      ).not.toHaveProperty('incompleteReason')
    }
  )

  it.each(['stale', 'unsupported', 'error'] as const)(
    'does not use an incomplete margin reason for a %s verdict',
    effective_status => {
      expect(
        deriveReconciliation(
          makeReconciliation({
            method: 'margin_ledger_replay',
            effective_status,
            error: 'ledger_cursor_gap',
          }),
          true
        )
      ).not.toHaveProperty('incompleteReason')
    }
  )

  it('derives incomplete reconciliation without an assigned method as not yet reconciled', () => {
    expect(
      deriveReconciliation(
        makeReconciliation({ effective_status: 'incomplete', method: null }),
        true
      )
    ).toEqual({
      displayStatus: 'notReconciled',
      method: 'notAssigned',
      openDriftMismatchCount: null,
    })
  })

  it('fails incomplete reconciliation with a forged method closed as unverified', () => {
    const method = 'future_replay' as NonNullable<Reconciliation['method']>

    expect(
      deriveReconciliation(makeReconciliation({ effective_status: 'incomplete', method }), true)
    ).toEqual({
      displayStatus: 'unverified',
      method: 'unknown',
      openDriftMismatchCount: null,
    })
  })

  const effectiveStatusCases: ReadonlyArray<
    readonly [Reconciliation['effective_status'], ReconciliationDisplayStatus]
  > = [
    ['stale', 'stale'],
    ['clock_error', 'clockError'],
    ['corrupt', 'reconciliationError'],
    ['error', 'reconciliationError'],
    ['unsupported', 'unsupported'],
  ]

  it.each(effectiveStatusCases)('derives %s as %s', (effectiveStatus, displayStatus) => {
    expect(
      deriveReconciliation(makeReconciliation({ effective_status: effectiveStatus }), true)
    ).toEqual({
      displayStatus,
      method: 'spotExecutionReplay',
      openDriftMismatchCount: null,
    })
  })

  it('fails a forged effective status closed as unverified', () => {
    const effectiveStatus = 'future_status' as Reconciliation['effective_status']

    expect(
      deriveReconciliation(makeReconciliation({ effective_status: effectiveStatus }), true)
    ).toEqual({
      displayStatus: 'unverified',
      method: 'spotExecutionReplay',
      openDriftMismatchCount: null,
    })
  })
})

describe('reconciliationTone', () => {
  const toneCases: ReadonlyArray<readonly [ReconciliationDisplayStatus, ReconciliationTone]> = [
    ['reconciled', 'success'],
    ['driftDetected', 'danger'],
    ['openDrift', 'danger'],
    ['unclassified', 'warning'],
    ['notReconciled', 'neutral'],
    ['missingBaseline', 'neutral'],
    ['stale', 'neutral'],
    ['clockError', 'warning'],
    ['reconciliationError', 'danger'],
    ['unsupported', 'neutral'],
    ['unverified', 'neutral'],
  ]

  it.each(toneCases)('maps %s to the %s tone', (status, tone) => {
    expect(reconciliationTone(status)).toBe(tone)
  })

  it('maps an unknown display status to the neutral tone', () => {
    expect(reconciliationTone('something-new')).toBe('neutral')
  })
})

describe('classifiableMethodsForExchange', () => {
  const venueCases: ReadonlyArray<readonly [string, readonly RealPortfolioReconciliationMethod[]]> =
    [
      ['kraken', ['spot_execution_replay', 'margin_ledger_replay']],
      ['kraken_futures', ['futures_position']],
      ['walutomat', ['spot_execution_replay']],
      ['paper', []],
      ['kraken_equities', []],
      ['polygon', []],
      ['venue-from-the-future', []],
      ['constructor', []],
      ['toString', []],
      ['__proto__', []],
    ]

  it.each(venueCases)('offers %s the methods %j', (exchange, methods) => {
    expect(classifiableMethodsForExchange(exchange)).toEqual(methods)
  })

  it('mirrors the backend policy for exactly the three classifiable venues', () => {
    expect(Object.keys(CLASSIFIABLE_VENUE_METHODS).sort()).toEqual([
      'kraken',
      'kraken_futures',
      'walutomat',
    ])
  })
})
