import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { PortfolioTimeline } from './PortfolioTimeline'
import { usePortfolioPnlTimeline } from '../../hooks/queries/portfolio'
import { useWallets } from '../../hooks/queries/wallets'
import { APIError } from '../../lib/api/error'
import { getIntlLocale } from '../../i18n/countryLanguages'
import type { AppLocale } from '../../i18n/types'
import type {
  PnlEquityCoverageData,
  PnlExecutionHistoryData,
  PnlInstrumentContributionData,
  PnlTimelineData,
  PnlTimelineMarkerData,
  PnlTimelinePointData,
} from '../../types/api'

const WORK_LIMIT_DETAIL =
  'Requested timeline requires 6,480,050 minute-instrument work units; maximum is 2,000,000. Shorten the window or narrow the wallet scope.'

const TIME_LIMIT_DETAIL =
  'Requested timeline took longer than 60 seconds. Shorten the window or narrow the wallet scope.'

const scope = vi.hoisted(() => ({
  walletPublicId: 'wallet-1' as string | null,
  asOf: null as string | null,
}))

vi.mock('../../stores/app', () => ({
  useAppStore: vi.fn(
    (
      selector: (state: {
        currentWalletPublicId: string | null
        asOf: string | null
        locale: AppLocale
      }) => unknown
    ) =>
      selector({
        currentWalletPublicId: scope.walletPublicId,
        asOf: scope.asOf,
        locale: 'ie',
      })
  ),
}))

vi.mock('../../hooks/queries/portfolio', () => ({
  usePortfolioPnlTimeline: vi.fn(),
}))

vi.mock('../../hooks/queries/wallets', () => ({
  useWallets: vi.fn(),
}))

vi.mock('./PnlChart', () => ({
  PnlChart: ({
    points,
    markers,
    showMarkers,
    valuationCcy,
    dailyPoints,
    equitySampled,
    equityVenueScope,
  }: {
    points: PnlTimelinePointData[]
    markers: PnlTimelineMarkerData[]
    showMarkers: boolean
    valuationCcy: string
    dailyPoints: boolean
    equitySampled: boolean
    equityVenueScope: PnlEquityCoverageData['venue_scope']
  }) => (
    <div data-testid='mock-pnl-chart' data-daily-points={dailyPoints}>
      {`${points.length}:${markers.length}:${String(showMarkers)}:${valuationCcy}`}
      <span data-testid='mock-pnl-chart-equity'>
        {`${String(equitySampled)}:${String(equityVenueScope)}`}
      </span>
    </div>
  ),
}))

vi.mock('./EquityCoverageSummary', () => ({
  EquityCoverageSummary: ({
    coverage,
    points,
  }: {
    coverage: PnlEquityCoverageData
    points: PnlTimelinePointData[]
  }) => (
    <div data-testid='mock-equity-coverage'>{`${String(coverage.sampled)}:${points.length}`}</div>
  ),
}))

vi.mock('./CashPositionSplit', () => ({
  CashPositionSplit: ({
    coverage,
    points,
    valuationCcy,
  }: {
    coverage: PnlEquityCoverageData
    points: PnlTimelinePointData[]
    valuationCcy: string
  }) => (
    <div data-testid='mock-cash-position-split'>
      {`${String(coverage.sampled)}:${points.length}:${valuationCcy}`}
    </div>
  ),
}))

vi.mock('./ContributionTable', () => ({
  ContributionTable: ({
    contributions,
    valuationCcy,
  }: {
    contributions: PnlInstrumentContributionData[]
    valuationCcy: string
  }) => (
    <div data-testid='mock-contribution-table'>
      {`${contributions.map(value => value.instrument_public_id).join(',')}:${valuationCcy}`}
    </div>
  ),
}))

vi.mock('./AttributionBreakdown', () => ({
  AttributionBreakdown: ({
    attribution,
    valuationCcy,
  }: {
    attribution: PnlTimelinePointData['attribution']
    valuationCcy: string
  }) => (
    <div data-testid='mock-attribution-breakdown'>
      {`${attribution
        .map(value => `${value.origin}:${value.strategy_name ?? 'none'}`)
        .join(',')}:${valuationCcy}`}
    </div>
  ),
}))

const contribution: PnlInstrumentContributionData = {
  instrument_public_id: 'instrument-latest',
  native_symbol: 'BTC-USD',
  exchange: 'kraken',
  realized_pnl: 2,
  fee_pnl: -1,
  accrual_pnl: 0,
  unrealized_pnl: 3,
}

const point = (
  pointTime: string,
  valuationStatus: 'complete' | 'incomplete',
  incompletenessReasons: PnlTimelinePointData['incompleteness_reasons'] = [],
  perInstrument: PnlInstrumentContributionData[] = [],
  attribution: PnlTimelinePointData['attribution'] = [
    {
      origin: 'manual',
      strategy_name: null,
      realized_pnl: valuationStatus === 'complete' ? 2 : null,
      fee_pnl: valuationStatus === 'complete' ? -1 : null,
      accrual_pnl: valuationStatus === 'complete' ? 0 : null,
      unrealized_pnl: valuationStatus === 'complete' ? 3 : null,
    },
  ]
): PnlTimelinePointData => ({
  point_time: pointTime,
  realized_pnl: valuationStatus === 'complete' ? 2 : null,
  fee_pnl: valuationStatus === 'complete' ? -1 : null,
  accrual_pnl: valuationStatus === 'complete' ? 0 : null,
  unrealized_pnl: valuationStatus === 'complete' ? 3 : null,
  net_pnl: valuationStatus === 'complete' ? 4 : null,
  equity: null,
  cash: null,
  position_value: null,
  drawdown: null,
  valuation_status: valuationStatus,
  incompleteness_reasons: incompletenessReasons,
  per_instrument: perInstrument,
  attribution,
})

const noFillSignal: PnlTimelineMarkerData = {
  kind: 'signal',
  marker_time: '2026-07-20T11:58:30Z',
  instrument_public_id: 'instrument-signal',
  side: 'buy',
  strategy_name: null,
  strength: 0.7,
  reason: 'candidate rejected before order',
  price: null,
  signal_public_id: 'signal-1',
  outcome: 'no_fill',
  status: 'no_fill',
}

const beforeActivation = (time: string): PnlTimelinePointData =>
  point(time, 'incomplete', [
    {
      reason: 'before_activation',
      withholding_tier: 'untrusted',
      withholding_scope: 'global',
      trigger_instrument_public_id: null,
    },
  ])

const localDateTime = (time: string): string =>
  new Intl.DateTimeFormat(getIntlLocale('ie'), {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'shortOffset',
  }).format(new Date(time))

const UNSAMPLED_COVERAGE: PnlEquityCoverageData = {
  sampled: false,
  venue_scope: null,
  external_flows_adjusted: null,
  complete_minutes: 0,
  first_minute: null,
  last_minute: null,
  sample_calc_version: null,
  valuation_basis: null,
  converted_from: null,
  conversion_rate_source: null,
  conversion_withheld_minutes: 0,
  drawdown_withheld_reason: null,
}

const AS_RECORDED_HISTORY: PnlExecutionHistoryData = {
  status: 'as_recorded',
  corrections: [],
}

const CORRECTED_HISTORY: PnlExecutionHistoryData = {
  status: 'operator_corrected',
  corrections: [
    {
      correction_public_id: 'correction-1',
      target_execution_public_id: 'execution-9',
      exchange: 'kraken',
      scope_sequence: 7,
      reason: 'unwitnessed_phantom',
      correction_time: '2026-07-19T21:54:00Z',
    },
  ],
}

const timeline = (
  points: PnlTimelinePointData[],
  markers: PnlTimelineMarkerData[] = [],
  markersTruncated = false,
  valuationCcy = 'USD',
  equityCoverage: PnlEquityCoverageData = UNSAMPLED_COVERAGE,
  executionHistory: PnlExecutionHistoryData = AS_RECORDED_HISTORY
): PnlTimelineData => ({
  type: 'pnl_timeline',
  sequence_id: 1,
  public_id: 'timeline-1',
  timestamp: '2026-07-20T12:00:00Z',
  session_id: 'session-1',
  wallet_public_id: 'wallet-1',
  mode: 'live',
  granularity: '1m',
  valuation_ccy: valuationCcy,
  from_time: '2026-07-19T12:00:00Z',
  to_time: '2026-07-20T12:00:00Z',
  as_of: '2026-07-20T12:00:00Z',
  mark_source: 'test-marks',
  rate_sources: [],
  calc_version: 'test-version',
  equity_coverage: equityCoverage,
  execution_history: executionHistory,
  points,
  marker_limit: 500,
  markers_truncated: markersTruncated,
  markers,
})

const mockQuery = (
  data: PnlTimelineData | undefined,
  isLoading = false,
  isError = false,
  isFetching = false,
  error: Error | null = null
): void => {
  vi.mocked(usePortfolioPnlTimeline).mockReturnValue({
    data,
    isLoading,
    isError,
    isFetching,
    error,
  } as never)
}

const mockWalletQuery = (
  wallets: { public_id: string; is_paper: boolean }[] | undefined,
  isError = false
): void => {
  vi.mocked(useWallets).mockReturnValue({
    data: wallets === undefined ? undefined : { payload: wallets },
    isError,
  } as never)
}

describe('PortfolioTimeline', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-07-20T12:00:00Z'))
    scope.walletPublicId = 'wallet-1'
    scope.asOf = null
    mockWalletQuery([{ public_id: 'wallet-1', is_paper: false }])
    mockQuery(undefined)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('prompts for a required wallet when no single wallet is selected', () => {
    scope.walletPublicId = null

    render(<PortfolioTimeline />)

    expect(screen.getByText('Select a wallet')).toBeInTheDocument()
    expect(screen.getByText('Choose a wallet to view its P&L timeline.')).toBeInTheDocument()
    expect(screen.queryByTestId('portfolio-timeline')).not.toBeInTheDocument()
  })

  it('renders the translated loading state', () => {
    mockQuery(undefined, true)

    render(<PortfolioTimeline />)

    expect(screen.getByRole('status')).toHaveAccessibleName('Loading...')
    expect(screen.getByText('Loading P&L timeline…')).toBeInTheDocument()
    expect(screen.queryByText(/^P&L change since/)).not.toBeInTheDocument()
  })

  it('marks retained data as refreshing while preserving its incompleteness evidence', () => {
    mockQuery(timeline([point('2026-07-20T11:59:00Z', 'incomplete')]), false, false, true)

    render(<PortfolioTimeline />)

    expect(screen.getByTestId('pnl-refreshing')).toHaveTextContent('Loading P&L timeline…')
    expect(screen.getByTestId('pnl-incomplete-badge')).toHaveTextContent('Incomplete points: 1')
    expect(screen.getByTestId('pnl-incompleteness-displayed-points')).toHaveTextContent(
      '1 of 1 displayed points are incomplete.'
    )
    expect(screen.getByTestId('mock-pnl-chart')).toBeInTheDocument()
  })

  it('renders the translated error state', () => {
    mockQuery(undefined, false, true)

    render(<PortfolioTimeline />)

    expect(screen.getByText('Could not load P&L timeline')).toBeInTheDocument()
    expect(screen.getByText('Try again in a moment.')).toBeInTheDocument()
  })

  it.each([
    ['work', WORK_LIMIT_DETAIL],
    ['time', TIME_LIMIT_DETAIL],
  ])('suggests a shorter range after the request exceeds the %s limit', (_limit, detail) => {
    const earlierData = timeline(
      [point('2026-07-20T12:00:00Z', 'complete')],
      [noFillSignal],
      true,
      'USD',
      UNSAMPLED_COVERAGE,
      CORRECTED_HISTORY
    )
    const { rerender } = render(<PortfolioTimeline />)
    const window = screen.getByLabelText('Select timeline window')
    const currency = screen.getByLabelText('Select valuation currency')

    fireEvent.change(window, { target: { value: '90d' } })
    fireEvent.change(currency, { target: { value: 'PLN' } })

    mockQuery(earlierData, false, true, false, new APIError(detail, 400, 'Bad Request'))

    rerender(<PortfolioTimeline />)

    expect(screen.getByText('Choose a shorter date range.')).toBeInTheDocument()
    expect(screen.queryByText('Try again in a moment.')).not.toBeInTheDocument()
    expect(screen.queryByText(detail)).not.toBeInTheDocument()
    expect(screen.queryByTestId('mock-pnl-chart')).not.toBeInTheDocument()
    expect(screen.queryByTestId('pnl-marker-truncation-warning')).not.toBeInTheDocument()
    expect(screen.queryByTestId('pnl-execution-history-banner')).not.toBeInTheDocument()
    expect(window).toHaveValue('90d')
    expect(currency).toHaveValue('PLN')
  })

  it.each([
    new APIError('Unsupported timeline currency', 400, 'Bad Request'),
    new APIError(WORK_LIMIT_DETAIL, 503, 'Service Unavailable'),
  ])('keeps the generic error for %s', error => {
    mockQuery(timeline([], [], true), false, true, false, error)
    render(<PortfolioTimeline />)

    expect(screen.getByText('Try again in a moment.')).toBeInTheDocument()
    expect(screen.queryByText('Choose a shorter date range.')).not.toBeInTheDocument()
    expect(screen.queryByText(error.message)).not.toBeInTheDocument()
    expect(screen.queryByTestId('pnl-marker-truncation-warning')).not.toBeInTheDocument()
  })

  it('renders the translated empty state when the series has no points', () => {
    mockQuery(timeline([]))

    render(<PortfolioTimeline />)

    expect(screen.getByText('No P&L history')).toBeInTheDocument()
    expect(screen.getByText('No P&L points are available for this window.')).toBeInTheDocument()
    expect(screen.queryByText(/^P&L change since/)).not.toBeInTheDocument()
  })

  it('uses the evidenced activation minute even when its valuation is incomplete', (): void => {
    const activation = '2026-07-20T11:58:00Z'

    mockQuery(
      timeline([
        beforeActivation('2026-07-20T11:57:00Z'),
        point(activation, 'incomplete'),
        point('2026-07-20T11:59:00Z', 'complete'),
      ])
    )

    render(<PortfolioTimeline />)

    expect(
      screen.getByText(`P&L change since ${localDateTime(activation)}, when tracking began.`)
    ).toBeInTheDocument()
    expect(screen.getByTestId('pnl-incomplete-badge')).toHaveTextContent('Incomplete points: 2')
  })

  it('labels the first displayed point when downsampling leaves the activation minute unknown', (): void => {
    const first = '2026-07-20T11:59:00Z'

    mockQuery({
      ...timeline([beforeActivation('2026-07-20T11:54:00Z'), point(first, 'complete')]),
      granularity: '5m',
    })

    render(<PortfolioTimeline />)

    expect(
      screen.getByText(
        `P&L change since tracking began. First point shown: ${localDateTime(first)}.`
      )
    ).toBeInTheDocument()
  })

  it('does not present a start time when all points predate activation', (): void => {
    mockQuery(timeline([beforeActivation('2026-07-20T11:59:00Z')]))

    render(<PortfolioTimeline />)

    expect(screen.getByTestId('mock-pnl-chart')).toBeInTheDocument()
    expect(screen.queryByText(/^P&L change since/)).not.toBeInTheDocument()
  })

  it('uses the response granularity for daily chart labels', (): void => {
    mockQuery({ ...timeline([point('2026-07-20T11:59:00Z', 'complete')]), granularity: '1d' })

    render(<PortfolioTimeline />)

    expect(screen.getByTestId('mock-pnl-chart')).toHaveAttribute('data-daily-points', 'true')
  })

  it('renders the chart, latest contributions, echoed valuation currency, and incomplete count', () => {
    mockQuery(
      timeline(
        [
          point('2026-07-20T11:59:00Z', 'incomplete', [
            {
              reason: 'mark_unavailable',
              withholding_tier: 'mark_incomplete',
              withholding_scope: 'instrument',
              trigger_instrument_public_id: 'instrument-mark',
            },
            {
              reason: 'execution_price_invalid',
              withholding_tier: 'untrusted',
              withholding_scope: 'instrument',
              trigger_instrument_public_id: 'instrument-price',
            },
          ]),
          point('2026-07-20T12:00:00Z', 'complete', [], [contribution]),
        ],
        [],
        false,
        'PLN'
      )
    )

    render(<PortfolioTimeline />)

    expect(screen.getByTestId('pnl-incomplete-badge')).toHaveTextContent('Incomplete points: 1')
    expect(screen.getByTestId('pnl-incompleteness-displayed-points')).toHaveTextContent(
      '1 of 2 displayed points are incomplete.'
    )
    expect(screen.getByTestId('pnl-incompleteness-cumulative-note')).toHaveTextContent(
      'P&L values are cumulative from activation, so calculations can depend on earlier activity.'
    )
    expect(screen.getByText('Mark unavailable')).toBeInTheDocument()
    expect(screen.getByText('Execution price invalid')).toBeInTheDocument()
    expect(screen.getByText('Trigger instrument: instrument-mark')).toBeInTheDocument()
    expect(screen.getByText('Trigger instrument: instrument-price')).toBeInTheDocument()
    expect(screen.getByTestId('mock-pnl-chart')).toHaveTextContent('2:0:true:PLN')
    expect(screen.getByTestId('mock-attribution-breakdown')).toHaveTextContent('manual:none:PLN')
    expect(screen.getByTestId('mock-contribution-table')).toHaveTextContent('instrument-latest:PLN')
  })

  it('wires sampled equity coverage into the chart, drawdown summary, and cash split', () => {
    mockQuery(
      timeline(
        [
          point('2026-07-20T11:59:00Z', 'complete'),
          point('2026-07-20T12:00:00Z', 'complete', [], [contribution]),
        ],
        [],
        false,
        'USD',
        {
          sampled: true,
          venue_scope: 'spot_only',
          external_flows_adjusted: false,
          complete_minutes: 2,
          first_minute: '2026-07-20T11:59:00Z',
          last_minute: '2026-07-20T12:00:00Z',
          sample_calc_version: 'v1',
          valuation_basis: 'USD',
          converted_from: null,
          conversion_rate_source: null,
          conversion_withheld_minutes: 0,
          drawdown_withheld_reason: null,
        }
      )
    )

    render(<PortfolioTimeline />)

    expect(screen.getByTestId('mock-pnl-chart-equity')).toHaveTextContent('true:spot_only')
    expect(screen.getByTestId('mock-equity-coverage')).toHaveTextContent('true:2')
    expect(screen.getByTestId('mock-cash-position-split')).toHaveTextContent('true:2:USD')
  })

  it('leaves the equity overlay unsampled by default', () => {
    mockQuery(timeline([point('2026-07-20T12:00:00Z', 'complete')]))

    render(<PortfolioTimeline />)

    expect(screen.getByTestId('mock-pnl-chart-equity')).toHaveTextContent('false:null')
    expect(screen.getByTestId('mock-equity-coverage')).toHaveTextContent('false:1')
    expect(screen.getByTestId('mock-cash-position-split')).toHaveTextContent('false:1:USD')
  })

  it('renders attribution from the latest point at the selected window endpoint', () => {
    const systemAttribution: PnlTimelinePointData['attribution'] = [
      {
        origin: 'system',
        strategy_name: 'momentum',
        realized_pnl: 8,
        fee_pnl: -1,
        accrual_pnl: 0,
        unrealized_pnl: 4,
      },
    ]

    mockQuery(
      timeline(
        [
          point('2026-07-20T11:59:00Z', 'complete'),
          point('2026-07-20T12:00:00Z', 'complete', [], [], systemAttribution),
        ],
        [],
        false,
        'EUR'
      )
    )

    render(<PortfolioTimeline />)

    expect(screen.getByTestId('mock-attribution-breakdown')).toHaveTextContent(
      'system:momentum:EUR'
    )
    expect(screen.getByTestId('mock-attribution-breakdown')).not.toHaveTextContent('manual')
  })

  it('omits the incomplete badge when every point is trustworthy', () => {
    mockQuery(timeline([point('2026-07-20T12:00:00Z', 'complete')]))

    render(<PortfolioTimeline />)

    expect(screen.queryByTestId('pnl-incomplete-badge')).not.toBeInTheDocument()
  })

  it('defaults to USD and updates the requested window, granularity, and valuation currency', () => {
    mockQuery(timeline([point('2026-07-20T12:00:00Z', 'complete')]))

    render(<PortfolioTimeline />)
    expect(screen.getByRole('option', { name: 'Last 30 days' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'Last 90 days' })).toBeInTheDocument()
    expect(screen.getByText('Valuation currency')).toBeInTheDocument()

    const currencySelect = screen.getByLabelText('Select valuation currency')

    expect(currencySelect).toHaveValue('USD')
    expect(screen.getByRole('option', { name: 'USD' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'PLN' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'EUR' })).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('Select timeline window'), {
      target: { value: '7d' },
    })
    fireEvent.change(screen.getByLabelText('Select timeline granularity'), {
      target: { value: '1h' },
    })
    fireEvent.change(currencySelect, {
      target: { value: 'PLN' },
    })

    expect(usePortfolioPnlTimeline).toHaveBeenLastCalledWith(
      {
        from: '2026-07-13T12:00:00.000Z',
        to: undefined,
        granularity: '1h',
        mode: 'live',
        valuationCcy: 'PLN',
        rollingWindowMs: 604_800_000,
      },
      true
    )
  })

  it.each([
    ['7d', '5m'],
    ['30d', '1h'],
    ['90d', '1h'],
  ])('coarsens the default granularity for the %s window to %s', (window, granularity) => {
    render(<PortfolioTimeline />)

    fireEvent.change(screen.getByLabelText('Select timeline window'), { target: { value: window } })

    expect(screen.getByLabelText('Select timeline granularity')).toHaveValue(granularity)
    expect(usePortfolioPnlTimeline).toHaveBeenLastCalledWith(
      expect.objectContaining({ granularity }),
      true
    )
  })

  it('keeps a coarser choice across windows and still allows a finer one afterwards', () => {
    render(<PortfolioTimeline />)
    const window = screen.getByLabelText('Select timeline window')
    const granularity = screen.getByLabelText('Select timeline granularity')

    fireEvent.change(granularity, { target: { value: '1d' } })
    fireEvent.change(window, { target: { value: '30d' } })
    expect(granularity).toHaveValue('1d')

    fireEvent.change(granularity, { target: { value: '5m' } })
    expect(granularity).toHaveValue('5m')
    fireEvent.change(window, { target: { value: '24h' } })
    expect(granularity).toHaveValue('5m')
  })

  it('anchors the default window to the point-in-time scope', () => {
    scope.asOf = '2026-07-10T08:30:00Z'

    render(<PortfolioTimeline />)

    expect(usePortfolioPnlTimeline).toHaveBeenCalledWith(
      {
        from: '2026-07-09T08:30:00.000Z',
        to: '2026-07-10T08:30:00.000Z',
        granularity: '5m',
        mode: 'live',
        valuationCcy: 'USD',
        rollingWindowMs: 86_400_000,
      },
      true
    )
    expect(screen.getByTestId('pnl-time-travel-notice')).toHaveTextContent(
      'Historical view: showing P&L as known at 2026-07-10T08:30:00Z.'
    )
  })

  it('omits the live end and anchors its rolling start to the current closed minute', () => {
    vi.setSystemTime(new Date('2026-07-20T12:00:22.792Z'))

    render(<PortfolioTimeline />)

    expect(usePortfolioPnlTimeline).toHaveBeenLastCalledWith(
      expect.objectContaining({ from: '2026-07-19T12:00:00.000Z', to: undefined }),
      true
    )
  })

  it.each([
    ['1m', '12:01', 37_208],
    ['5m', '12:05', 277_208],
    ['1h', '12:05', 277_208],
    ['1d', '12:05', 277_208],
  ])('with %s points moves the live window once, at %s', (granularity, closes, wait) => {
    vi.setSystemTime(new Date('2026-07-20T12:00:22.792Z'))
    render(<PortfolioTimeline />)
    fireEvent.change(screen.getByLabelText('Select timeline granularity'), {
      target: { value: granularity },
    })
    vi.mocked(usePortfolioPnlTimeline).mockClear()

    act(() => vi.advanceTimersByTime(wait - 1))
    expect(usePortfolioPnlTimeline).not.toHaveBeenCalled()
    act(() => vi.advanceTimersByTime(1))

    const from = `2026-07-19T${closes}:00.000Z`

    expect(
      new Set(
        vi
          .mocked(usePortfolioPnlTimeline)
          .mock.calls.map(([request]) => request.from)
          .filter(start => start !== '2026-07-19T12:00:00.000Z')
      )
    ).toEqual(new Set([from]))
    expect(usePortfolioPnlTimeline).toHaveBeenLastCalledWith(
      expect.objectContaining({ from, to: undefined, granularity }),
      true
    )
  })

  it('starts at the last closed minute as soon as the finest interval is chosen', () => {
    vi.setSystemTime(new Date('2026-07-20T12:03:22.792Z'))
    render(<PortfolioTimeline />)
    expect(usePortfolioPnlTimeline).toHaveBeenLastCalledWith(
      expect.objectContaining({ from: '2026-07-19T12:00:00.000Z', granularity: '5m' }),
      true
    )

    fireEvent.change(screen.getByLabelText('Select timeline granularity'), {
      target: { value: '1m' },
    })

    expect(usePortfolioPnlTimeline).toHaveBeenLastCalledWith(
      expect.objectContaining({ from: '2026-07-19T12:03:00.000Z', granularity: '1m' }),
      true
    )
  })

  it('coalesces closed steps behind a pending same-scope request before submitting the newest window', () => {
    vi.setSystemTime(new Date('2026-07-20T12:00:59.000Z'))
    mockQuery(undefined, true, false, true)
    const view = render(<PortfolioTimeline />)

    act(() => vi.advanceTimersByTime(601_000))
    expect(usePortfolioPnlTimeline).toHaveBeenLastCalledWith(
      expect.objectContaining({ from: '2026-07-19T12:00:00.000Z', to: undefined }),
      true
    )
    mockQuery(undefined, false, false, false)
    view.rerender(<PortfolioTimeline />)
    expect(usePortfolioPnlTimeline).toHaveBeenLastCalledWith(
      expect.objectContaining({ from: '2026-07-19T12:10:00.000Z', to: undefined }),
      true
    )
  })

  it('lets a different selected window start fresh while the previous window is still pending', () => {
    mockQuery(undefined, true, false, true)
    render(<PortfolioTimeline />)
    act(() => vi.advanceTimersByTime(600_000))
    fireEvent.change(screen.getByLabelText('Select timeline window'), { target: { value: '7d' } })

    expect(usePortfolioPnlTimeline).toHaveBeenLastCalledWith(
      expect.objectContaining({ from: '2026-07-13T12:10:00.000Z', to: undefined }),
      true
    )
  })

  it('submits the newest closed step after a request fails instead of freezing the old window', () => {
    mockQuery(undefined, true, false, true)
    const view = render(<PortfolioTimeline />)

    act(() => vi.advanceTimersByTime(600_000))
    mockQuery(undefined, false, true, false)
    view.rerender(<PortfolioTimeline />)

    expect(usePortfolioPnlTimeline).toHaveBeenLastCalledWith(
      expect.objectContaining({ from: '2026-07-19T12:10:00.000Z', to: undefined }),
      true
    )
  })

  it('stops the live clock in history and returns to a fresh live window once', () => {
    vi.setSystemTime(new Date('2026-07-20T12:00:22.792Z'))
    const { rerender } = render(<PortfolioTimeline />)

    scope.asOf = '2026-07-10T08:30:00Z'
    rerender(<PortfolioTimeline />)
    vi.mocked(usePortfolioPnlTimeline).mockClear()

    act(() => vi.advanceTimersByTime(600_000))
    expect(usePortfolioPnlTimeline).not.toHaveBeenCalled()
    scope.asOf = null
    rerender(<PortfolioTimeline />)

    expect(
      new Set(vi.mocked(usePortfolioPnlTimeline).mock.calls.map(([request]) => request.from))
    ).toEqual(new Set(['2026-07-19T12:10:00.000Z']))
    expect(usePortfolioPnlTimeline).toHaveBeenLastCalledWith(
      expect.objectContaining({ from: '2026-07-19T12:10:00.000Z', to: undefined }),
      true
    )
  })

  it('cancels the live clock when unmounted', () => {
    const { unmount } = render(<PortfolioTimeline />)

    vi.mocked(usePortfolioPnlTimeline).mockClear()
    unmount()

    act(() => vi.advanceTimersByTime(600_000))

    expect(usePortfolioPnlTimeline).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('omits the time-travel notice for a live series', () => {
    render(<PortfolioTimeline />)

    expect(screen.queryByTestId('pnl-time-travel-notice')).not.toBeInTheDocument()
  })

  it('requests paper timelines from the selected wallet metadata', () => {
    mockWalletQuery([{ public_id: 'wallet-1', is_paper: true }])

    render(<PortfolioTimeline />)

    expect(usePortfolioPnlTimeline).toHaveBeenLastCalledWith(
      expect.objectContaining({ mode: 'paper' }),
      true
    )
  })

  it('waits for wallet metadata before requesting a timeline', () => {
    mockWalletQuery(undefined)

    render(<PortfolioTimeline />)

    expect(usePortfolioPnlTimeline).toHaveBeenLastCalledWith(
      expect.objectContaining({ mode: 'live' }),
      false
    )
    expect(screen.getByText('Loading P&L timeline…')).toBeInTheDocument()
  })

  it('renders an error when the selected wallet is missing from loaded metadata', () => {
    mockWalletQuery([])

    render(<PortfolioTimeline />)

    expect(usePortfolioPnlTimeline).toHaveBeenLastCalledWith(
      expect.objectContaining({ mode: 'live' }),
      false
    )
    expect(screen.getByText('Could not load P&L timeline')).toBeInTheDocument()
  })

  it('renders an error when wallet metadata fails to load', () => {
    mockWalletQuery(undefined, true)

    render(<PortfolioTimeline />)

    expect(screen.getByText('Could not load P&L timeline')).toBeInTheDocument()
  })

  it('toggles marker overlays and renders the outcome-aware legend', () => {
    mockQuery(timeline([point('2026-07-20T12:00:00Z', 'complete')], [noFillSignal]))

    render(<PortfolioTimeline />)

    expect(screen.getByTestId('pnl-marker-legend')).toHaveAccessibleName('Decision marker legend')
    expect(screen.getByText('Fill · executed')).toBeInTheDocument()
    expect(screen.getByText('Signal · no fill')).toBeInTheDocument()
    expect(screen.getByText('AI decision · rejected')).toBeInTheDocument()
    expect(screen.getByTestId('pnl-marker-legend-fill-executed')).toHaveStyle({
      color: '#16a34a',
    })
    expect(screen.getByTestId('pnl-marker-legend-signal-executed')).toHaveStyle({
      color: '#2563eb',
    })
    expect(screen.getByTestId('pnl-marker-legend-signal-no-fill')).toHaveStyle({
      color: '#64748b',
    })
    expect(screen.getByTestId('pnl-marker-legend-ai-executed')).toHaveStyle({
      color: '#9333ea',
    })
    expect(screen.getByTestId('pnl-marker-legend-ai-rejected')).toHaveStyle({
      color: '#dc2626',
    })
    expect(screen.getByTestId('pnl-marker-legend-ai-no-fill')).toHaveStyle({
      color: '#d97706',
    })
    expect(screen.getByTestId('mock-pnl-chart')).toHaveTextContent('1:1:true:USD')

    fireEvent.click(screen.getByRole('button', { name: 'Hide decision markers' }))

    expect(screen.queryByTestId('pnl-marker-legend')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Show decision markers' })).toHaveAttribute(
      'aria-pressed',
      'false'
    )
    expect(screen.getByTestId('mock-pnl-chart')).toHaveTextContent('1:1:false:USD')
  })

  it('discloses marker truncation with the response limit', () => {
    mockQuery(timeline([], [], true))

    render(<PortfolioTimeline />)

    expect(screen.getByTestId('pnl-marker-truncation-warning')).toHaveTextContent(
      'Marker results were truncated at 500. Additional decisions or fills exist in this window.'
    )
  })

  it('renders marker-only windows without fabricating a contribution row', () => {
    mockQuery(timeline([], [noFillSignal]))

    render(<PortfolioTimeline />)

    expect(screen.getByTestId('mock-pnl-chart')).toHaveTextContent('0:1:true:USD')
    expect(screen.queryByTestId('mock-attribution-breakdown')).not.toBeInTheDocument()
    expect(screen.queryByTestId('mock-contribution-table')).not.toBeInTheDocument()
    expect(screen.queryByText('No P&L history')).not.toBeInTheDocument()
    expect(screen.queryByText(/^P&L change since/)).not.toBeInTheDocument()
  })

  it('surfaces the correction banner whenever the envelope reports a corrected history', () => {
    mockQuery(
      timeline(
        [point('2026-07-20T11:59:00Z', 'complete')],
        [],
        false,
        'USD',
        UNSAMPLED_COVERAGE,
        CORRECTED_HISTORY
      )
    )

    render(<PortfolioTimeline />)

    expect(screen.getByTestId('pnl-execution-history-banner')).toBeInTheDocument()
    expect(screen.getByTestId('pnl-execution-history-count')).toHaveTextContent(
      'Recorded corrections: 1'
    )
  })

  it('retains neutral audit history on an empty window without claiming a window effect', () => {
    mockQuery(timeline([], [], false, 'USD', UNSAMPLED_COVERAGE, CORRECTED_HISTORY))

    render(<PortfolioTimeline />)

    expect(screen.getByText('No P&L history')).toBeInTheDocument()
    expect(screen.getByTestId('pnl-execution-history-banner')).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Calculation history' })).toHaveTextContent(
      'may predate the selected period'
    )
    expect(screen.queryByTestId('pnl-incompleteness-summary')).not.toBeInTheDocument()
  })

  it('does not turn an old correction into a warning for complete current points', () => {
    mockQuery(
      timeline(
        [point('2026-11-12T08:00:00Z', 'complete')],
        [],
        false,
        'EUR',
        UNSAMPLED_COVERAGE,
        CORRECTED_HISTORY
      )
    )

    render(<PortfolioTimeline />)

    expect(screen.getByRole('region', { name: 'Calculation history' })).toBeInTheDocument()
    expect(screen.getByTestId('pnl-execution-history-toggle')).toHaveAttribute(
      'aria-expanded',
      'false'
    )
    expect(screen.queryByTestId('pnl-incompleteness-summary')).not.toBeInTheDocument()
    expect(screen.getByTestId('mock-pnl-chart')).toHaveTextContent('1:0:true:EUR')
    expect(
      screen
        .getByTestId('mock-pnl-chart')
        .compareDocumentPosition(screen.getByTestId('pnl-execution-history-banner')) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).not.toBe(0)
  })

  it('keeps a current numeric refusal visible beside historical audit metadata', () => {
    const current = point('2026-11-12T08:00:00Z', 'incomplete')

    current.incompleteness_reasons = [
      {
        reason: 'attribution_sum_unrepresentable',
        withholding_tier: 'untrusted',
        withholding_scope: 'global',
        trigger_instrument_public_id: null,
      },
    ]
    mockQuery(timeline([current], [], false, 'EUR', UNSAMPLED_COVERAGE, CORRECTED_HISTORY))

    render(<PortfolioTimeline />)

    expect(screen.getByTestId('pnl-incomplete-badge')).toHaveTextContent('Incomplete points: 1')
    expect(screen.getByTestId('pnl-incompleteness-displayed-points')).toHaveTextContent(
      '1 of 1 displayed points are incomplete.'
    )
    expect(screen.getByTestId('pnl-incompleteness-cumulative-note')).toHaveTextContent(
      'P&L values are cumulative from activation, so calculations can depend on earlier activity.'
    )
    expect(screen.getByText('Attribution sum is not representable')).toBeInTheDocument()
    expect(screen.getByText('Portfolio-wide')).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Calculation history' })).toBeInTheDocument()
    expect(
      screen
        .getByTestId('pnl-incompleteness-summary')
        .compareDocumentPosition(screen.getByTestId('pnl-execution-history-banner')) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).not.toBe(0)
  })

  it('shows no correction banner for an as-recorded history', () => {
    mockQuery(timeline([point('2026-07-20T11:59:00Z', 'complete')]))

    render(<PortfolioTimeline />)

    expect(screen.queryByTestId('pnl-execution-history-banner')).not.toBeInTheDocument()
  })

  it('shows no correction banner while the timeline has not loaded', () => {
    mockQuery(undefined, true)

    render(<PortfolioTimeline />)

    expect(screen.queryByTestId('pnl-execution-history-banner')).not.toBeInTheDocument()
  })
})
