import type { PortfolioAccountState, RealPortfolioReconciliationMethod } from '../types/api'

type PortfolioReconciliationView = PortfolioAccountState['reconciliation']

/** Semantic reconciliation state rendered by the account-row badge. */
export type ReconciliationDisplayStatus =
  | 'reconciled'
  | 'driftDetected'
  | 'openDrift'
  | 'unclassified'
  | 'notReconciled'
  | 'missingBaseline'
  | 'stale'
  | 'clockError'
  | 'reconciliationError'
  | 'unsupported'
  | 'unverified'

/** Localised method-name suffix used by the reconciliation tooltip. */
type ReconciliationMethod =
  | 'futuresPosition'
  | 'spotExecutionReplay'
  | 'marginLedgerReplay'
  | 'unclassified'
  | 'notAssigned'
  | 'unknown'

/** Visual tone families shared by reconciliation badge states. */
export type ReconciliationTone = 'success' | 'danger' | 'warning' | 'neutral'

type MarginIncompleteReason =
  | 'awaitingClosingCapture'
  | 'borrowingVerification'
  | 'startingPointMismatch'
  | 'creditOrLoanActivity'
  | 'leveragedActivity'
  | 'openActivityNotFlat'
  | 'unsupportedLedgerEntry'
  | 'incompleteLedgerHistory'
  | 'checkIncomplete'
  | 'ledgerEvidenceConflict'
  | 'tradeBalanceUnavailable'

const tradeBalanceUnavailableError = 'trade_balance_unavailable'
const marginIncompleteReasons = new Map<string, MarginIncompleteReason>([
  [tradeBalanceUnavailableError, 'tradeBalanceUnavailable'],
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
])

/** Fail-closed presentation derived from the server reconciliation view. */
export interface ReconciliationPresentation {
  displayStatus: ReconciliationDisplayStatus
  method: ReconciliationMethod
  openDriftMismatchCount: number | null
  incompleteReason?: MarginIncompleteReason
}

export const reconciliationMethod = (
  method: PortfolioReconciliationView['method']
): ReconciliationMethod => {
  switch (method) {
    case 'futures_position':
      return 'futuresPosition'
    case 'spot_execution_replay':
      return 'spotExecutionReplay'
    case 'margin_ledger_replay':
      return 'marginLedgerReplay'
    case 'unclassified':
      return 'unclassified'
    case null:
      return 'notAssigned'
    default:
      return 'unknown'
  }
}

/**
 * Derive the compact reconciliation presentation for one account.
 *
 * Only server-authoritative matched/mismatched verdicts retain those meanings.
 * A verdict from a row that has since lost client authority is stale, while
 * any server-non-authoritative or unrecognised verdict fails closed to
 * ``unverified``.
 */
export const deriveReconciliation = (
  reconciliation: PortfolioReconciliationView,
  isClientAuthoritative: boolean
): ReconciliationPresentation => {
  const method = reconciliationMethod(reconciliation.method)

  switch (reconciliation.effective_status) {
    case 'matched':
      if (!reconciliation.is_authoritative) {
        return { displayStatus: 'unverified', method, openDriftMismatchCount: null }
      }

      return {
        displayStatus: isClientAuthoritative ? 'reconciled' : 'stale',
        method,
        openDriftMismatchCount: null,
      }
    case 'mismatched':
      if (!reconciliation.is_authoritative) {
        return { displayStatus: 'unverified', method, openDriftMismatchCount: null }
      }

      if (!isClientAuthoritative) {
        return { displayStatus: 'stale', method, openDriftMismatchCount: null }
      }

      if (reconciliation.open_drift_episode !== null) {
        return {
          displayStatus: 'openDrift',
          method,
          openDriftMismatchCount: reconciliation.open_drift_episode.latest_full_mismatch_count,
        }
      }

      return { displayStatus: 'driftDetected', method, openDriftMismatchCount: null }

    case 'incomplete':
      switch (reconciliation.method) {
        case 'unclassified':
          return { displayStatus: 'unclassified', method, openDriftMismatchCount: null }
        case 'spot_execution_replay':
          return {
            displayStatus:
              reconciliation.error === 'missing_anchor' ? 'missingBaseline' : 'notReconciled',
            method,
            openDriftMismatchCount: null,
          }

        case 'margin_ledger_replay': {
          const incompleteReason = marginIncompleteReasons.get(reconciliation.error ?? '')

          return {
            displayStatus: 'notReconciled',
            method,
            openDriftMismatchCount: null,
            ...(incompleteReason === undefined ? {} : { incompleteReason }),
          }
        }

        case 'futures_position':
        case null:
          return { displayStatus: 'notReconciled', method, openDriftMismatchCount: null }
        default:
          return { displayStatus: 'unverified', method, openDriftMismatchCount: null }
      }

    case 'stale': {
      const tradeBalanceUnavailable =
        reconciliation.method === 'margin_ledger_replay' &&
        reconciliation.error === tradeBalanceUnavailableError

      return {
        displayStatus: 'stale',
        method,
        openDriftMismatchCount: null,
        ...(tradeBalanceUnavailable ? { incompleteReason: 'tradeBalanceUnavailable' } : {}),
      }
    }

    case 'clock_error':
      return { displayStatus: 'clockError', method, openDriftMismatchCount: null }
    case 'corrupt':
    case 'error':
      return { displayStatus: 'reconciliationError', method, openDriftMismatchCount: null }
    case 'unsupported':
      return { displayStatus: 'unsupported', method, openDriftMismatchCount: null }
    default:
      return { displayStatus: 'unverified', method, openDriftMismatchCount: null }
  }
}

/**
 * Client-side mirror of the backend per-venue reconciliation-method policy
 * (src/snapper/infrastructure/exchanges/reconciliation_policy.py). The server
 * remains the enforcer (400 on a prohibited method); this map only decides
 * which classify choices the UI offers. Venues absent from the map (paper,
 * kraken_equities, polygon, unknown) cannot be classified from the UI.
 */
export const CLASSIFIABLE_VENUE_METHODS: Readonly<
  Record<string, readonly RealPortfolioReconciliationMethod[]>
> = {
  kraken: ['spot_execution_replay', 'margin_ledger_replay'],
  kraken_futures: ['futures_position'],
  walutomat: ['spot_execution_replay'],
}

/** Methods the classify UI may offer for one venue (empty = not classifiable). */
export const classifiableMethodsForExchange = (
  exchange: string
): readonly RealPortfolioReconciliationMethod[] => {
  const methods = Object.hasOwn(CLASSIFIABLE_VENUE_METHODS, exchange)
    ? CLASSIFIABLE_VENUE_METHODS[exchange]
    : undefined

  return methods ?? []
}

/** Map a derived reconciliation state to its badge colour family. */
export const reconciliationTone = (displayStatus: string): ReconciliationTone => {
  switch (displayStatus) {
    case 'reconciled':
      return 'success'
    case 'driftDetected':
    case 'openDrift':
    case 'reconciliationError':
      return 'danger'
    case 'unclassified':
    case 'clockError':
      return 'warning'
    case 'notReconciled':
    case 'missingBaseline':
    case 'stale':
    case 'unsupported':
    case 'unverified':
      return 'neutral'
    default:
      return 'neutral'
  }
}
