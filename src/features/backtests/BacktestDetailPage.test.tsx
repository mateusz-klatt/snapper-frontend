import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { BacktestDetailPage } from './BacktestDetailPage'
import { getBacktest } from '../../lib/api/backtests'
import { APIError } from '../../lib/api/error'
import { useAppStore } from '../../stores/app'

const progressMock = vi.hoisted(() => ({
  useSnapshot: vi.fn(),
  onTerminalEvent: undefined as (() => void) | undefined,
  lastRunId: undefined as string | null | undefined,
}))

vi.mock('./hooks/useBacktestProgressSubscription', () => ({
  useBacktestProgressSubscription: (runId: string | null, onTerminalEvent?: () => void) => {
    progressMock.lastRunId = runId
    progressMock.onTerminalEvent = onTerminalEvent

    return progressMock.useSnapshot(runId)
  },
}))

vi.mock('../../lib/api/backtests', () => ({
  getBacktest: vi.fn(),
}))

vi.mock('./CompareLauncher', () => ({
  CompareLauncher: ({ currentRun }: { currentRun: { public_id: string; status: string } }) => (
    <div data-testid='compare-launcher-mount'>
      {currentRun.public_id}|{currentRun.status}
    </div>
  ),
}))

const VALID_RUN = '01948f94-1234-7abc-8def-1234567890ab'

const makeProgressSnapshot = (runId: string) => ({
  type: 'backtest_progress',
  sequence_id: 1,
  public_id: 'p1',
  timestamp: '2026-01-01T00:00:00Z',
  session_id: 's1',
  run_public_id: runId,
  wallet_public_id: 'w1',
  event: 'progress',
  candles_done: 1,
  total_candles: 10,
  signals_count: 0,
  trades_count: 0,
  equity: 100,
  progress_pct: 0.1,
})

const makeResult = (overrides: Record<string, unknown> = {}) => ({
  total_trades: 9,
  winning_trades: 6,
  losing_trades: 3,
  total_pnl: 1250.5,
  max_drawdown: 0.125,
  sharpe_ratio: 1.85,
  win_rate: 0.6667,
  profit_factor: 2.4,
  final_equity: 11250.5,
  max_equity: 11800,
  sortino_ratio: 2.3,
  cagr: 0.345,
  calmar_ratio: 2.76,
  expectancy: 138.94,
  avg_trade_pnl: 138.94,
  max_drawdown_duration_seconds: 86400,
  exposure_ratio: 0.45,
  turnover_ratio: 3.1,
  extra_metrics: {},
  ...overrides,
})

const makeRunPayload = (overrides: Record<string, unknown> = {}) => ({
  type: 'backtest_run' as const,
  sequence_id: 1,
  public_id: VALID_RUN,
  timestamp: '2026-01-01T00:00:00Z',
  session_id: 's1',
  wallet_public_id: 'w-1',
  strategy_name: 'sma',
  strategy_params: {},
  instrument_public_id: 'BTC-USD',
  exchange: 'kraken',
  timeframe: '1m',
  start_date: '2026-01-01T00:00:00Z',
  end_date: '2026-06-01T00:00:00Z',
  initial_cash: 10000,
  status: 'completed',
  execution_mode: 'direct_db',
  fill_model: 'next_open',
  slippage_bps: 0,
  commission_bps: 0,
  config_hash: 'cfg-hash-deadbeef',
  ...overrides,
})

const renderWithQuery = (ui: ReactNode) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })

  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>)
}

describe('BacktestDetailPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    progressMock.onTerminalEvent = undefined
    progressMock.lastRunId = undefined
    progressMock.useSnapshot.mockImplementation((runId: string | null) =>
      runId ? makeProgressSnapshot(runId) : null
    )
  })
  it('shows error when runPublicId is not a UUID7 + suppresses the fetch', () => {
    renderWithQuery(<BacktestDetailPage runPublicId='not-a-uuid' />)
    expect(screen.getByText(/Invalid run id/i)).toBeDefined()
    expect(screen.getByText(/not-a-uuid/)).toBeDefined()
    expect(getBacktest).not.toHaveBeenCalled()
  })
  it('renders progress bar + UUID while loading the run', () => {
    ;(getBacktest as ReturnType<typeof vi.fn>).mockReturnValue(new Promise(() => {}))
    renderWithQuery(<BacktestDetailPage runPublicId={VALID_RUN} />)
    expect(screen.getByText('Backtest run')).toBeDefined()
    expect(screen.getByText(VALID_RUN)).toBeDefined()
    expect(screen.getByTestId('bt-progress-fill')).toBeDefined()
    expect(screen.queryByTestId('compare-launcher-mount')).toBeNull()
  })
  it('shows run summary + mounts CompareLauncher with run data when fetch succeeds', async () => {
    ;(getBacktest as ReturnType<typeof vi.fn>).mockResolvedValue({
      type: 'backtest_run_response',
      payload: makeRunPayload(),
    })
    renderWithQuery(<BacktestDetailPage runPublicId={VALID_RUN} />)

    const launcher = await screen.findByTestId('compare-launcher-mount')

    expect(launcher.textContent).toBe(`${VALID_RUN}|completed`)
    expect(screen.getByText('sma')).toBeDefined()
    expect(screen.getByText('BTC-USD')).toBeDefined()
    expect(screen.getByText('Completed')).toBeDefined()
    expect(screen.getByText('cfg-hash-deadbeef')).toBeDefined()
  })
  it('renders error fallback when fetch fails', async () => {
    ;(getBacktest as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('boom'))
    renderWithQuery(<BacktestDetailPage runPublicId={VALID_RUN} />)
    expect(await screen.findByText(/Failed to load run.*boom/i)).toBeDefined()
    expect(screen.getByText(/Back to backtests/i)).toBeDefined()
    expect(screen.queryByTestId('compare-launcher-mount')).toBeNull()
  })
  it('omits config_hash row when run carries no hash (pre-0006 run)', async () => {
    ;(getBacktest as ReturnType<typeof vi.fn>).mockResolvedValue({
      type: 'backtest_run_response',
      payload: makeRunPayload({ config_hash: null }),
    })
    renderWithQuery(<BacktestDetailPage runPublicId={VALID_RUN} />)
    expect(await screen.findByTestId('compare-launcher-mount')).toBeTruthy()
    expect(screen.queryByText('Config hash')).toBeNull()
  })
  it('renders fallback when payload is empty', async () => {
    ;(getBacktest as ReturnType<typeof vi.fn>).mockResolvedValue({
      type: 'backtest_run_response',
      payload: null,
    })
    renderWithQuery(<BacktestDetailPage runPublicId={VALID_RUN} />)
    expect(await screen.findByText(/Failed to load run.*not found/i)).toBeDefined()
  })
  it('renders unknown-status with default styling', async () => {
    ;(getBacktest as ReturnType<typeof vi.fn>).mockResolvedValue({
      type: 'backtest_run_response',
      payload: makeRunPayload({ status: 'mystery' }),
    })
    renderWithQuery(<BacktestDetailPage runPublicId={VALID_RUN} />)
    const statusEl = await screen.findByText('mystery')

    expect(statusEl.className).toContain('text-muted-600')
  })
  it('renders cross-asset attribution row when target_execution_exchange is set', async () => {
    ;(getBacktest as ReturnType<typeof vi.fn>).mockResolvedValue({
      type: 'backtest_run_response',
      payload: makeRunPayload({
        exchange: 'kraken_futures',
        target_execution_exchange: 'kraken',
      }),
    })
    renderWithQuery(<BacktestDetailPage runPublicId={VALID_RUN} />)

    expect(await screen.findByText('Cross-asset attribution')).toBeDefined()
    expect(screen.getByText(/kraken_futures feed → kraken fills/)).toBeDefined()
  })
  it('omits the cross-asset row when target_execution_exchange is null', async () => {
    ;(getBacktest as ReturnType<typeof vi.fn>).mockResolvedValue({
      type: 'backtest_run_response',
      payload: makeRunPayload({ target_execution_exchange: null }),
    })
    renderWithQuery(<BacktestDetailPage runPublicId={VALID_RUN} />)
    expect(await screen.findByTestId('compare-launcher-mount')).toBeTruthy()
    expect(screen.queryByText('Cross-asset attribution')).toBeNull()
  })
  it('shows inline results without socket events on a completed run and hides progress placeholder', async () => {
    progressMock.useSnapshot.mockReturnValue(null)
    ;(getBacktest as ReturnType<typeof vi.fn>).mockResolvedValue({
      type: 'backtest_run_response',
      payload: makeRunPayload({ status: 'completed', result: makeResult() }),
    })
    renderWithQuery(<BacktestDetailPage runPublicId={VALID_RUN} />)

    expect(await screen.findByTestId('backtest-results-panel')).toBeDefined()
    expect(screen.queryByText(/Waiting for progress/i)).toBeNull()
    expect(screen.queryByTestId('backtest-zero-trades-notice')).toBeNull()
    expect(screen.queryByTestId('backtest-incomplete-metrics-notice')).toBeNull()
    expect(screen.getByTestId('bt-metric-totalPnl').textContent).toContain('Realized PnL')
    expect(screen.getByTestId('bt-metric-totalPnl').textContent).toContain('1,250.50')
    expect(screen.getByTestId('bt-metric-totalPnl').querySelector('.text-gain-700')).not.toBeNull()
    expect(screen.getByTestId('bt-metric-finalEquity').textContent).toContain('11,250.50')
    expect(screen.getByTestId('bt-metric-maxDrawdown').textContent).toContain('12.50 %')
    expect(screen.getByTestId('bt-metric-totalTrades').textContent).toContain('Closed trades')
    expect(screen.getByTestId('bt-metric-totalTrades').textContent).toContain('9')
    expect(screen.getByTestId('bt-metric-winRate').textContent).toContain('66.67 %')
    expect(screen.getByTestId('bt-metric-sharpeRatio').textContent).toContain('1.85')
    expect(screen.getByTestId('bt-metric-profitFactor').textContent).toContain('2.40')
    expect(screen.getByTestId('bt-metric-cagr').textContent).toContain('34.50 %')
  })
  it('tones negative total PnL as a loss', async () => {
    progressMock.useSnapshot.mockReturnValue(null)
    ;(getBacktest as ReturnType<typeof vi.fn>).mockResolvedValue({
      type: 'backtest_run_response',
      payload: makeRunPayload({
        status: 'completed',
        result: makeResult({ total_pnl: -300.25, final_equity: 9699.75 }),
      }),
    })
    renderWithQuery(<BacktestDetailPage runPublicId={VALID_RUN} />)

    const pnlCard = await screen.findByTestId('bt-metric-totalPnl')

    expect(pnlCard.textContent).toContain('-300.25')
    expect(pnlCard.querySelector('.text-loss-700')).not.toBeNull()
  })
  it('renders completed zero-trade results with explicit notice and no progress placeholder', async () => {
    progressMock.useSnapshot.mockReturnValue(null)
    ;(getBacktest as ReturnType<typeof vi.fn>).mockResolvedValue({
      type: 'backtest_run_response',
      payload: makeRunPayload({
        status: 'completed',
        result: makeResult({
          total_trades: 0,
          winning_trades: 0,
          losing_trades: 0,
          total_pnl: 0,
          max_drawdown: 0,
          final_equity: 10000,
          max_equity: 10000,
          sharpe_ratio: null,
          win_rate: null,
          profit_factor: null,
          sortino_ratio: null,
          cagr: null,
          calmar_ratio: null,
        }),
      }),
    })
    renderWithQuery(<BacktestDetailPage runPublicId={VALID_RUN} />)

    expect(await screen.findByTestId('backtest-zero-trades-notice')).toHaveTextContent(
      'No trades closed during this run.'
    )
    expect(screen.getByTestId('backtest-incomplete-metrics-notice')).toHaveTextContent(
      'Some metrics are unavailable for this run.'
    )
    expect(screen.queryByText(/Waiting for progress/i)).toBeNull()
    expect(screen.getByTestId('bt-metric-totalTrades').textContent).toContain('0')
    expect(screen.getByTestId('bt-metric-winRate').textContent).toContain('—')
    expect(screen.getByTestId('bt-metric-sharpeRatio').textContent).toContain('—')
    expect(
      screen.getByTestId('bt-metric-totalPnl').querySelector('.text-alpine-900')
    ).not.toBeNull()
  })
  it('renders incomplete-metrics notice for non-finite or missing optional metrics', async () => {
    progressMock.useSnapshot.mockReturnValue(null)
    ;(getBacktest as ReturnType<typeof vi.fn>).mockResolvedValue({
      type: 'backtest_run_response',
      payload: makeRunPayload({
        status: 'completed',
        result: makeResult({
          total_trades: 5,
          profit_factor: Number.POSITIVE_INFINITY,
          win_rate: null,
          sortino_ratio: undefined,
        }),
      }),
    })
    renderWithQuery(<BacktestDetailPage runPublicId={VALID_RUN} />)

    expect(await screen.findByTestId('backtest-incomplete-metrics-notice')).toBeDefined()
    expect(screen.queryByTestId('backtest-zero-trades-notice')).toBeNull()
    expect(screen.getByTestId('bt-metric-profitFactor').textContent).toContain('—')
    expect(screen.getByTestId('bt-metric-winRate').textContent).toContain('—')
    expect(screen.getByTestId('bt-metric-sortinoRatio').textContent).toContain('—')
  })
  it('renders missing-result notice on a completed run without inline result', async () => {
    progressMock.useSnapshot.mockReturnValue(null)
    ;(getBacktest as ReturnType<typeof vi.fn>).mockResolvedValue({
      type: 'backtest_run_response',
      payload: makeRunPayload({ status: 'completed', result: null }),
    })
    renderWithQuery(<BacktestDetailPage runPublicId={VALID_RUN} />)

    expect(await screen.findByTestId('backtest-results-missing')).toBeDefined()
    expect(screen.queryByText(/Waiting for progress/i)).toBeNull()
  })
  it('renders recorded failure reason without progress placeholder on a fresh failed page', async () => {
    progressMock.useSnapshot.mockReturnValue(null)
    ;(getBacktest as ReturnType<typeof vi.fn>).mockResolvedValue({
      type: 'backtest_run_response',
      payload: makeRunPayload({ status: 'failed', error: 'No candle data in range' }),
    })
    renderWithQuery(<BacktestDetailPage runPublicId={VALID_RUN} />)

    const alert = await screen.findByTestId('backtest-failure-panel')

    expect(alert.getAttribute('role')).toBe('alert')
    expect(alert.textContent).toContain('Backtest failed')
    expect(alert.textContent).toContain('No candle data in range')
    expect(screen.queryByText(/Waiting for progress/i)).toBeNull()
  })
  it('renders fallback failure message when error is blank or missing', async () => {
    progressMock.useSnapshot.mockReturnValue(null)
    ;(getBacktest as ReturnType<typeof vi.fn>).mockResolvedValue({
      type: 'backtest_run_response',
      payload: makeRunPayload({ status: 'failed', error: '   ' }),
    })
    renderWithQuery(<BacktestDetailPage runPublicId={VALID_RUN} />)

    const alert = await screen.findByTestId('backtest-failure-panel')

    expect(alert.textContent).toContain('No failure reason was recorded.')
  })
  it('renders cancelled panel with and without reason and hides progress placeholder', async () => {
    progressMock.useSnapshot.mockReturnValue(null)
    ;(getBacktest as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      type: 'backtest_run_response',
      payload: makeRunPayload({ status: 'cancelled', error: 'Stopped by operator' }),
    })
    const { unmount } = renderWithQuery(<BacktestDetailPage runPublicId={VALID_RUN} />)

    const panel = await screen.findByTestId('backtest-cancelled-panel')

    expect(panel.textContent).toContain('Backtest cancelled')
    expect(panel.textContent).toContain('Stopped by operator')
    expect(screen.queryByText(/Waiting for progress/i)).toBeNull()
    unmount()
    ;(getBacktest as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      type: 'backtest_run_response',
      payload: makeRunPayload({ status: 'cancelled', error: null }),
    })
    renderWithQuery(<BacktestDetailPage runPublicId={VALID_RUN} />)

    const defaultPanel = await screen.findByTestId('backtest-cancelled-panel')

    expect(defaultPanel.textContent).toContain('This backtest was cancelled before completion.')
  })
  it('keeps the progress bar visible for active running runs without socket events', async () => {
    progressMock.useSnapshot.mockReturnValue(null)
    ;(getBacktest as ReturnType<typeof vi.fn>).mockResolvedValue({
      type: 'backtest_run_response',
      payload: makeRunPayload({ status: 'running' }),
    })
    renderWithQuery(<BacktestDetailPage runPublicId={VALID_RUN} />)

    expect(await screen.findByTestId('backtest-refresh-button')).toBeDefined()
    expect(screen.getByText(/Waiting for progress/i)).toBeDefined()
    expect(screen.queryByTestId('backtest-results-panel')).toBeNull()
    expect(screen.queryByTestId('backtest-failure-panel')).toBeNull()
  })
  it('refetches run detail and displays results when a scoped terminal socket event arrives', async () => {
    progressMock.useSnapshot.mockReturnValue(null)
    ;(getBacktest as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce({
        type: 'backtest_run_response',
        payload: makeRunPayload({ status: 'running' }),
      })
      .mockResolvedValueOnce({
        type: 'backtest_run_response',
        payload: makeRunPayload({ status: 'completed', result: makeResult() }),
      })
    renderWithQuery(<BacktestDetailPage runPublicId={VALID_RUN} />)

    expect(await screen.findByTestId('backtest-refresh-button')).toBeDefined()
    expect(progressMock.onTerminalEvent).toBeDefined()
    await act(async () => {
      progressMock.onTerminalEvent?.()
    })

    expect(await screen.findByTestId('backtest-results-panel')).toBeDefined()
    expect(screen.queryByTestId('backtest-refresh-button')).toBeNull()
    expect(getBacktest).toHaveBeenCalledTimes(2)
  })
  it('shows cancel_requested status and manual refresh transitions to cancelled without socket events', async () => {
    progressMock.useSnapshot.mockReturnValue(null)
    let resolveRefresh: ((value: unknown) => void) | undefined
    const refreshPromise = new Promise(resolve => {
      resolveRefresh = resolve
    })

    ;(getBacktest as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce({
        type: 'backtest_run_response',
        payload: makeRunPayload({ status: 'cancel_requested' }),
      })
      .mockReturnValueOnce(refreshPromise)
    renderWithQuery(<BacktestDetailPage runPublicId={VALID_RUN} />)

    expect(await screen.findByText('Cancel requested')).toBeDefined()
    const refreshButton = screen.getByTestId('backtest-refresh-button') as HTMLButtonElement

    fireEvent.click(refreshButton)
    await waitFor(() => expect(refreshButton.disabled).toBe(true))
    await act(async () => {
      resolveRefresh?.({
        type: 'backtest_run_response',
        payload: makeRunPayload({ status: 'cancelled', error: null }),
      })
    })

    expect(await screen.findByTestId('backtest-cancelled-panel')).toBeDefined()
    expect(screen.queryByTestId('backtest-refresh-button')).toBeNull()
    expect(getBacktest).toHaveBeenCalledTimes(2)
  })
  it('preserves cached run data on transient refetch failure and offers manual retry', async () => {
    progressMock.useSnapshot.mockReturnValue(null)
    ;(getBacktest as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce({
        type: 'backtest_run_response',
        payload: makeRunPayload({ status: 'running' }),
      })
      .mockRejectedValueOnce(new APIError('Temporary error', 500, 'Internal Server Error'))
      .mockResolvedValueOnce({
        type: 'backtest_run_response',
        payload: makeRunPayload({ status: 'completed', result: makeResult() }),
      })
    renderWithQuery(<BacktestDetailPage runPublicId={VALID_RUN} />)

    expect(await screen.findByTestId('backtest-refresh-button')).toBeDefined()
    await act(async () => {
      progressMock.onTerminalEvent?.()
    })

    expect(await screen.findByTestId('backtest-refresh-error')).toBeDefined()
    expect(screen.getByText('sma')).toBeDefined()
    expect(screen.getByTestId('backtest-retry-button')).toBeDefined()

    fireEvent.click(screen.getByTestId('backtest-retry-button'))
    expect(await screen.findByTestId('backtest-results-panel')).toBeDefined()
    expect(screen.queryByTestId('backtest-refresh-error')).toBeNull()
  })
  it.each([401, 403, 404])(
    'fails closed on %i refetch errors even when cached payload existed',
    async status => {
      progressMock.useSnapshot.mockReturnValue(null)
      ;(getBacktest as ReturnType<typeof vi.fn>)
        .mockResolvedValueOnce({
          type: 'backtest_run_response',
          payload: makeRunPayload({ status: 'running' }),
        })
        .mockRejectedValueOnce(new APIError(`Denied ${status}`, status, 'Error'))
      renderWithQuery(<BacktestDetailPage runPublicId={VALID_RUN} />)

      expect(await screen.findByText('sma')).toBeDefined()
      await act(async () => {
        progressMock.onTerminalEvent?.()
      })

      expect(
        await screen.findByText(new RegExp(`Failed to load run.*Denied ${status}`))
      ).toBeDefined()
      expect(screen.queryByText('sma')).toBeNull()
      expect(screen.queryByTestId('compare-launcher-mount')).toBeNull()
    }
  )
  it('skips automatic terminal WebSocket refetch on a fixed asOf snapshot', async () => {
    progressMock.useSnapshot.mockReturnValue(null)
    useAppStore.setState({ asOf: '2026-06-01T00:00:00Z' })

    try {
      ;(getBacktest as ReturnType<typeof vi.fn>).mockResolvedValue({
        type: 'backtest_run_response',
        payload: makeRunPayload({ status: 'running' }),
      })
      renderWithQuery(<BacktestDetailPage runPublicId={VALID_RUN} />)

      expect(await screen.findByTestId('backtest-refresh-button')).toBeDefined()
      expect(progressMock.lastRunId).toBeNull()
      await act(async () => {
        progressMock.onTerminalEvent?.()
      })

      expect(getBacktest).toHaveBeenCalledTimes(1)
    } finally {
      useAppStore.setState({ asOf: null })
    }
  })
})
