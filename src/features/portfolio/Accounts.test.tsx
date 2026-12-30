import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Accounts } from './Accounts'
import { usePortfolioAccounts } from '../../hooks/queries/portfolio'
import { CLIENT_AUTHORITY_STALENESS_MS } from '../../lib/accountTruth'
import { Permission } from '../../types/permissions.generated'
import type { PortfolioAccountState } from '../../types/api'

const FIXED_NOW = Date.parse('2026-07-13T12:00:00Z')
const FUTURE = '2026-07-13T12:05:00Z'

const control = vi.hoisted(() => ({ asOf: null as string | null, now: 0 }))
const authControl = vi.hoisted(() => ({ granted: true, requested: [] as string[] }))

vi.mock('../../stores/app', () => ({
  useAppStore: vi.fn((selector: (s: { asOf: string | null }) => unknown) =>
    selector({ asOf: control.asOf })
  ),
}))
vi.mock('../../stores/auth', () => ({
  useAuthStore: vi.fn(() => ({
    hasPermission: (permission: string) => {
      authControl.requested.push(permission)

      return authControl.granted && permission === 'manage:wallet_credentials'
    },
  })),
}))
vi.mock('../../hooks/useNow', () => ({
  useNow: vi.fn(() => control.now),
}))
vi.mock('../../hooks/queries/portfolio', () => ({
  usePortfolioAccounts: vi.fn(),
}))
vi.mock('./ClassifyReconciliationDialog', () => ({
  ClassifyReconciliationDialog: ({
    open,
    onClose,
    onClassified,
  }: {
    open: boolean
    onClose: () => void
    onClassified?: (() => void) | undefined
  }) =>
    open ? (
      <div data-testid='classify-dialog'>
        <button type='button' data-testid='classify-dialog-close' onClick={onClose}>
          close
        </button>
        <button
          type='button'
          data-testid='classify-dialog-success'
          onClick={() => {
            onClassified?.()
            onClose()
          }}
        >
          success
        </button>
      </div>
    ) : null,
}))

type PortfolioReconciliationView = PortfolioAccountState['reconciliation']

const makeReconciliation = (
  overrides: Partial<PortfolioReconciliationView> = {}
): PortfolioReconciliationView => ({
  method: null,
  evaluation_status: null,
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

const makeState = (overrides: Partial<PortfolioAccountState> = {}): PortfolioAccountState => ({
  type: 'portfolio_account_state',
  sequence_id: 1,
  public_id: 'acct-1',
  timestamp: '2026-07-13T12:00:00Z',
  session_id: 'sess-1',
  wallet_public_id: 'w-1',
  exchange: 'kraken',
  mode: 'live',
  sync_status: 'observed',
  effective_status: 'observed',
  is_authoritative: true,
  balance_status: 'observed',
  position_status: 'not_applicable',
  valuation_status: 'native_only',
  balances: null,
  open_positions: null,
  balance_observed_at: null,
  position_observed_at: null,
  authoritative_until: FUTURE,
  current_attempt_observation_id: 1,
  balance_payload_source_observation_id: null,
  position_payload_source_observation_id: null,
  error: null,
  reconciliation: makeReconciliation(),
  ...overrides,
})

const mockAccounts = (
  data: PortfolioAccountState[] | undefined,
  isLoading: boolean,
  dataUpdatedAt: number,
  isError = false
): void => {
  vi.mocked(usePortfolioAccounts).mockReturnValue({
    data,
    isLoading,
    isError,
    dataUpdatedAt,
  } as never)
}

describe('Accounts', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    control.asOf = null
    control.now = FIXED_NOW
    authControl.granted = true
    authControl.requested = []
  })

  it('shows loading skeletons while the first fetch is in flight', () => {
    mockAccounts(undefined, true, 0)
    render(<Accounts />)

    expect(screen.getAllByTestId('order-card-skeleton').length).toBeGreaterThan(0)
    expect(screen.queryByTestId('portfolio-truth-banner')).not.toBeInTheDocument()
  })

  it('renders the honest empty state when there are no accounts', () => {
    mockAccounts([], false, FIXED_NOW)
    render(<Accounts />)

    expect(screen.getByText('No venue accounts')).toBeInTheDocument()
  })

  it('renders authoritative rows with balances and positions, no truth banner', () => {
    mockAccounts(
      [
        makeState({
          position_status: 'observed',
          balances: [
            { currency: 'USD', total: 1000, free: 800, used: 200 },
            { currency: 'BTC', total: 0.5, free: null, used: null },
          ],
          open_positions: [
            {
              symbol: 'BTC/USD',
              side: 'buy',
              size: 1,
              entry_price: 50000,
              mark_price: 51000,
              unrealized_pnl: 1000,
              unrealized_funding: -5,
              timestamp: '2026-07-13T11:59:00Z',
            },
            {
              symbol: 'ETH/USD',
              side: 'sell',
              size: 2,
              entry_price: 3000,
              mark_price: 2900,
              unrealized_pnl: -200,
              unrealized_funding: 0,
              timestamp: '2026-07-13T11:59:00Z',
            },
          ],
          balance_observed_at: '2026-07-13T11:59:00Z',
          position_observed_at: '2026-07-13T11:59:00Z',
          reconciliation: makeReconciliation({
            method: 'futures_position',
            evaluation_status: 'matched',
            effective_status: 'matched',
            is_authoritative: true,
            last_full_outcome: 'matched',
            reconciled_at: '2026-07-13T11:59:00Z',
            authoritative_until: FUTURE,
          }),
        }),
        makeState({
          wallet_public_id: 'w-2',
          balances: [],
          open_positions: [],
          balance_observed_at: '2026-07-13T11:59:00Z',
        }),
      ],
      false,
      FIXED_NOW
    )
    render(<Accounts />)

    expect(screen.getAllByTestId('account-truth-badge-observed')).toHaveLength(2)
    expect(screen.getByTestId('reconciliation-badge-reconciled')).toHaveTextContent('Reconciled')
    expect(screen.getByTestId('reconciliation-badge-notReconciled')).toHaveTextContent(
      'Not yet reconciled'
    )
    expect(screen.queryByTestId('portfolio-truth-banner')).not.toBeInTheDocument()
    expect(screen.getByTestId('account-balance-w-1-kraken-live-USD')).toBeInTheDocument()
    expect(screen.getByTestId('account-position-w-1-kraken-live-BTC/USD')).toHaveTextContent('Buy')
    expect(screen.getByTestId('account-position-w-1-kraken-live-ETH/USD')).toHaveTextContent('Sell')
    expect(screen.getByTestId('account-balances-observed-w-1-kraken-live')).toBeInTheDocument()
    expect(screen.getByTestId('account-authoritative-until-w-1-kraken-live')).toBeInTheDocument()
    expect(screen.getByTestId('account-balances-empty-w-2-kraken-live')).toBeInTheDocument()
    expect(screen.getByTestId('account-positions-empty-w-2-kraken-live')).toBeInTheDocument()
  })

  it('formats fiat balances in minor units and crypto balances at asset precision', () => {
    const eth = Object.assign(
      { currency: 'ETH', total: 1, free: null, used: null },
      {
        quantityDecimals: 2,
      }
    )

    mockAccounts(
      [
        makeState({
          balances: [
            { currency: 'EUR', total: 1.2, free: 1.2, used: 0 },
            { currency: 'BTC', total: 0.004, free: 0.004, used: 0 },
            { currency: 'XRP', total: 1e-8, free: 1e-8, used: 0 },
            eth,
          ],
        }),
      ],
      false,
      FIXED_NOW
    )
    render(<Accounts />)

    expect(screen.getByTestId('account-balance-w-1-kraken-live-EUR')).toHaveTextContent('1.20')
    expect(screen.getByTestId('account-balance-w-1-kraken-live-BTC')).toHaveTextContent('0.004')
    expect(screen.getByTestId('account-balance-w-1-kraken-live-BTC').textContent).not.toContain('≈')
    expect(screen.getByTestId('account-balance-w-1-kraken-live-XRP')).toHaveTextContent(
      '0.00000001'
    )
    expect(screen.getByTestId('account-balance-w-1-kraken-live-ETH')).toHaveTextContent('1.00')
  })

  it('demotes authoritative account and reconciliation truth when polling stalls', () => {
    mockAccounts(
      [
        makeState({
          balance_observed_at: '2026-07-13T11:59:00Z',
          reconciliation: makeReconciliation({
            method: 'futures_position',
            evaluation_status: 'matched',
            effective_status: 'matched',
            is_authoritative: true,
            last_full_outcome: 'matched',
            reconciled_at: '2026-07-13T11:59:00Z',
            authoritative_until: FUTURE,
          }),
        }),
      ],
      false,
      FIXED_NOW - CLIENT_AUTHORITY_STALENESS_MS - 1
    )
    render(<Accounts />)

    expect(screen.getByTestId('account-truth-badge-stale')).toBeInTheDocument()
    expect(screen.getByTestId('reconciliation-badge-stale')).toHaveTextContent('Stale')
    expect(screen.queryByTestId('reconciliation-badge-reconciled')).not.toBeInTheDocument()
  })

  it('demotes a malformed-timestamp row to stale, shows the banner, and prints the raw value', () => {
    mockAccounts([makeState({ balance_observed_at: 'not-a-date' })], false, FIXED_NOW)
    render(<Accounts />)

    expect(screen.getByTestId('account-truth-badge-stale')).toBeInTheDocument()
    expect(screen.getByTestId('portfolio-truth-banner')).toBeInTheDocument()
    expect(screen.getByTestId('account-balances-observed-w-1-kraken-live')).toHaveTextContent(
      'not-a-date'
    )
  })

  it('shows the truth banner and error for a non-authoritative simulated row', () => {
    mockAccounts(
      [
        makeState({
          exchange: 'paper',
          mode: 'paper',
          sync_status: 'simulated',
          effective_status: 'simulated',
          is_authoritative: false,
          authoritative_until: null,
          error: 'connection refused',
        }),
      ],
      false,
      FIXED_NOW
    )
    render(<Accounts />)

    expect(screen.getByTestId('portfolio-truth-banner')).toBeInTheDocument()
    expect(screen.getByTestId('account-truth-badge-simulated')).toBeInTheDocument()
    expect(screen.getByTestId('account-balances-empty-w-1-paper-paper')).toBeInTheDocument()
    expect(screen.getByTestId('account-positions-empty-w-1-paper-paper')).toBeInTheDocument()
    expect(screen.getByTestId('account-error-w-1-paper-paper')).toHaveTextContent(
      'connection refused'
    )
    expect(
      screen.queryByTestId('account-authoritative-until-w-1-paper-paper')
    ).not.toBeInTheDocument()
  })

  it('renders a live-only notice and no account rows while time traveling', () => {
    control.asOf = '2026-07-13T12:00:00Z'
    mockAccounts([makeState({ authoritative_until: FUTURE })], false, 0)
    render(<Accounts />)

    expect(screen.getByTestId('accounts-live-only')).toBeInTheDocument()
    expect(screen.queryByTestId('account-truth-badge-observed')).not.toBeInTheDocument()
    expect(screen.queryByTestId('portfolio-truth-banner')).not.toBeInTheDocument()
  })

  it('shows a truth-unavailable notice when the first fetch fails', () => {
    mockAccounts([], false, 0, true)
    render(<Accounts />)

    expect(screen.getByTestId('accounts-unavailable')).toBeInTheDocument()
    expect(screen.queryByText('No venue accounts')).not.toBeInTheDocument()
  })

  it('shows the classify action for an unclassified live classifiable row and toggles the dialog', async () => {
    const user = userEvent.setup()

    mockAccounts(
      [makeState({ reconciliation: makeReconciliation({ method: 'unclassified' }) })],
      false,
      FIXED_NOW
    )
    render(<Accounts />)

    expect(screen.getByTestId('reconciliation-badge-unclassified')).toBeInTheDocument()
    expect(screen.queryByTestId('classify-dialog')).not.toBeInTheDocument()
    expect(authControl.requested).toContain(Permission.MANAGE_WALLET_CREDENTIALS)
    expect(
      authControl.requested.every(permission => permission === Permission.MANAGE_WALLET_CREDENTIALS)
    ).toBe(true)
    await user.click(screen.getByTestId('classify-action-w-1-kraken-live'))
    expect(screen.getByTestId('classify-dialog')).toBeInTheDocument()
    await user.click(screen.getByTestId('classify-dialog-close'))
    expect(screen.queryByTestId('classify-dialog')).not.toBeInTheDocument()
  })

  it('latches a known classification success and removes the affordance without a refetch', async () => {
    const user = userEvent.setup()

    mockAccounts(
      [makeState({ reconciliation: makeReconciliation({ method: 'unclassified' }) })],
      false,
      FIXED_NOW
    )
    render(<Accounts />)

    await user.click(screen.getByTestId('classify-action-w-1-kraken-live'))
    await user.click(screen.getByTestId('classify-dialog-success'))
    expect(screen.queryByTestId('classify-dialog')).not.toBeInTheDocument()
    expect(screen.queryByTestId('classify-action-w-1-kraken-live')).not.toBeInTheDocument()
    expect(screen.getByTestId('reconciliation-badge-unclassified')).toBeInTheDocument()
  })

  it('hides the classify action when the row is not unclassified', () => {
    mockAccounts([makeState()], false, FIXED_NOW)
    render(<Accounts />)

    expect(screen.queryByTestId('classify-action-w-1-kraken-live')).not.toBeInTheDocument()
  })

  it('hides the classify action for an already-classified real method', () => {
    mockAccounts(
      [makeState({ reconciliation: makeReconciliation({ method: 'futures_position' }) })],
      false,
      FIXED_NOW
    )
    render(<Accounts />)

    expect(screen.getByTestId('reconciliation-badge-notReconciled')).toBeInTheDocument()
    expect(screen.queryByTestId('classify-action-w-1-kraken-live')).not.toBeInTheDocument()
  })

  it('hides the classify action for a paper-mode row', () => {
    mockAccounts(
      [
        makeState({
          mode: 'paper',
          reconciliation: makeReconciliation({ method: 'unclassified' }),
        }),
      ],
      false,
      FIXED_NOW
    )
    render(<Accounts />)

    expect(screen.getByTestId('reconciliation-badge-unclassified')).toBeInTheDocument()
    expect(screen.queryByTestId('classify-action-w-1-kraken-paper')).not.toBeInTheDocument()
  })

  it('hides the classify action for a non-classifiable venue', () => {
    mockAccounts(
      [
        makeState({
          exchange: 'paper',
          reconciliation: makeReconciliation({ method: 'unclassified' }),
        }),
      ],
      false,
      FIXED_NOW
    )
    render(<Accounts />)

    expect(screen.getByTestId('reconciliation-badge-unclassified')).toBeInTheDocument()
    expect(screen.queryByTestId('classify-action-w-1-paper-live')).not.toBeInTheDocument()
  })

  it('hides the classify action without the manage-credentials permission', () => {
    authControl.granted = false
    mockAccounts(
      [makeState({ reconciliation: makeReconciliation({ method: 'unclassified' }) })],
      false,
      FIXED_NOW
    )
    render(<Accounts />)

    expect(screen.getByTestId('reconciliation-badge-unclassified')).toBeInTheDocument()
    expect(screen.queryByTestId('classify-action-w-1-kraken-live')).not.toBeInTheDocument()
  })

  it('renders localized human labels and em-dashes for synthetic collateral valuation rows', () => {
    mockAccounts(
      [
        makeState({
          balances: [
            { currency: 'flex_collateral_value', total: 42.5, free: null, used: null },
            { currency: 'cash_collateral_value', total: 10, free: null, used: null },
            { currency: 'toString', total: 7, free: null, used: null },
          ],
        }),
      ],
      false,
      FIXED_NOW
    )
    render(<Accounts />)

    const flexRow = screen.getByTestId('account-balance-w-1-kraken-live-flex_collateral_value')
    const cashRow = screen.getByTestId('account-balance-w-1-kraken-live-cash_collateral_value')
    const inheritedRow = screen.getByTestId('account-balance-w-1-kraken-live-toString')
    const flexCells = flexRow.querySelectorAll('td')
    const cashCells = cashRow.querySelectorAll('td')
    const inheritedCells = inheritedRow.querySelectorAll('td')

    expect(flexCells[0]).toHaveTextContent(/^Flex collateral value$/)
    expect(flexCells[0]).toHaveClass('font-sans')
    expect(flexCells[1]).toHaveTextContent(/^42\.5$/)
    expect(flexCells[2]).toHaveTextContent(/^—$/)
    expect(flexCells[3]).toHaveTextContent(/^—$/)
    expect(cashCells[0]).toHaveTextContent(/^Cash collateral value$/)
    expect(cashCells[0]).toHaveClass('font-sans')
    expect(cashCells[1]).toHaveTextContent(/^10$/)
    expect(cashCells[2]).toHaveTextContent(/^—$/)
    expect(cashCells[3]).toHaveTextContent(/^—$/)
    expect(inheritedCells[0]).toHaveTextContent(/^toString$/)
    expect(inheritedCells[0]).not.toHaveClass('font-sans')
    expect(inheritedCells[1]).toHaveTextContent(/^7$/)
    expect(inheritedCells[2]).toHaveTextContent(/^N\/A$/)
    expect(inheritedCells[3]).toHaveTextContent(/^N\/A$/)
  })

  it('keeps open positions visible when mark_price or funding is null and formats ticker marks', () => {
    mockAccounts(
      [
        makeState({
          exchange: 'kraken_futures',
          position_status: 'observed',
          open_positions: [
            {
              symbol: 'ETH-USD-PERP',
              side: 'sell',
              size: 0.001,
              entry_price: 1536.1,
              mark_price: null,
              mark_source: null,
              mark_as_of: null,
              unrealized_pnl: -0.0012,
              unrealized_funding: null,
              timestamp: '2026-12-30T01:17:00Z',
            },
            {
              symbol: 'BTC-USD-PERP',
              side: 'buy',
              size: 0.002,
              entry_price: 60000,
              mark_price: 60500,
              mark_source: 'futures_ticker',
              mark_as_of: '2026-12-30T01:16:15Z',
              unrealized_pnl: 1,
              unrealized_funding: 0,
              timestamp: '2026-12-30T01:17:00Z',
            },
            {
              symbol: 'SOL-USD-PERP',
              side: 'buy',
              size: 0.1,
              entry_price: 150,
              mark_price: 150,
              mark_source: 'futures_ticker',
              mark_as_of: null,
              unrealized_pnl: 0,
              unrealized_funding: 0,
              timestamp: '2026-12-30T01:17:00Z',
            },
          ],
          position_observed_at: '2026-12-30T01:17:00Z',
        }),
      ],
      false,
      FIXED_NOW
    )
    render(<Accounts />)

    const ethRow = screen.getByTestId('account-position-w-1-kraken_futures-live-ETH-USD-PERP')
    const btcRow = screen.getByTestId('account-position-w-1-kraken_futures-live-BTC-USD-PERP')
    const ethCells = ethRow.querySelectorAll('td')
    const btcCells = btcRow.querySelectorAll('td')

    expect(ethCells[4]).toHaveTextContent('Mark unavailable')
    expect(ethCells[4]).toHaveAttribute('data-mark-source', 'unavailable')
    expect(ethCells[6]).toHaveTextContent('N/A')
    expect(btcCells[4]).toHaveAttribute('data-mark-source', 'futures_ticker')
    expect(btcCells[4]).toHaveTextContent('60,500')

    const badge = screen.getByTestId(
      'account-position-mark-source-w-1-kraken_futures-live-BTC-USD-PERP'
    )

    expect(badge).toHaveTextContent('Market Data')
    expect(badge).toHaveTextContent('Mark as of')
    expect(
      screen.getByTestId('account-position-mark-source-w-1-kraken_futures-live-SOL-USD-PERP')
    ).toHaveTextContent(/^Market Data$/)
  })
})
