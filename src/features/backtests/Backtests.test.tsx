import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Backtests } from './Backtests'
import { useAuth } from '../../stores/auth'

vi.mock('../../stores/auth', () => ({
  useAuth: vi.fn(),
}))
vi.mock('./BacktestCreateForm', () => ({
  BacktestCreateForm: ({
    open,
    onClose,
    onSuccess,
  }: {
    open: boolean
    onClose: () => void
    onSuccess?: (id: string) => void
  }) =>
    open ? (
      <div data-testid='backtest-create-form'>
        <button type='button' data-testid='bt-success' onClick={() => onSuccess?.('run-xyz')}>
          ok
        </button>
        <button type='button' data-testid='bt-close' onClick={onClose}>
          close
        </button>
      </div>
    ) : null,
}))

const mockedUseAuth = vi.mocked(useAuth)

const appState = vi.hoisted(() => ({
  asOf: null,
  isTimeTraveling: false,
  currentWalletPublicId: 'w-1' as string | null,
}))

vi.mock('../../stores/app', () => ({
  useAppStore: vi.fn((selector: (s: typeof appState) => unknown) => selector(appState)),
}))

const mockGetBacktests = vi.fn()
const mockCancelBacktest = vi.fn()
const mockRerunBacktest = vi.fn()
const mockHasPermission = vi.fn(() => true)

vi.mock('../../lib/api/backtests', () => ({
  getBacktests: (...args: unknown[]) => mockGetBacktests(...args),
  cancelBacktest: (...args: unknown[]) => mockCancelBacktest(...args),
  rerunBacktest: (...args: unknown[]) => mockRerunBacktest(...args),
}))

const NOW = new Date().toISOString()

function makeRun(overrides: Record<string, unknown> = {}) {
  return {
    type: 'backtest_run',
    public_id: 'run-abc123',
    timestamp: NOW,
    session_id: 's1',
    sequence_id: 1,
    wallet_public_id: 'w-1',
    strategy_name: 'sma_cross',
    strategy_params: {},
    instrument_public_id: 'BTC-USD',
    exchange: 'kraken',
    timeframe: '1h',
    start_date: '2026-01-01T00:00:00Z',
    end_date: '2026-06-01T00:00:00Z',
    initial_cash: 10000,
    status: 'completed',
    started_at: null,
    completed_at: null,
    error: null,
    ...overrides,
  }
}

function renderWithQuery(ui: React.ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })

  return {
    ...render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>),
    queryClient,
  }
}

describe('Backtests', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    appState.currentWalletPublicId = 'w-1'
    mockHasPermission.mockReturnValue(true)
    mockedUseAuth.mockReturnValue({
      isAuthenticated: true,
      hasPermission: mockHasPermission,
    } as unknown as ReturnType<typeof useAuth>)
  })

  it('renders empty state when no backtests', async () => {
    mockGetBacktests.mockResolvedValue({
      type: 'backtest_run_list',
      session_id: 's1',
      sequence_id: 1,
      public_id: 'resp-1',
      timestamp: NOW,
      payload: [],
      count: 0,
    })

    renderWithQuery(<Backtests />)
    expect(await screen.findByText('No backtests')).toBeInTheDocument()
    expect(
      screen.getByText('Use New backtest or run a backtest via the CLI or API to see results here.')
    ).toBeInTheDocument()
  })

  it('asks for a wallet and sends no request while all wallets are selected', () => {
    appState.currentWalletPublicId = null

    renderWithQuery(<Backtests />)

    expect(screen.getByText('Select a wallet')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.queryByTestId('new-backtest')).not.toBeInTheDocument()
    expect(mockGetBacktests).not.toHaveBeenCalled()
  })

  it('renders backtest runs', async () => {
    mockGetBacktests.mockResolvedValue({
      type: 'backtest_run_list',
      session_id: 's1',
      sequence_id: 1,
      public_id: 'resp-1',
      timestamp: NOW,
      payload: [makeRun()],
      count: 1,
    })

    renderWithQuery(<Backtests />)
    expect(await screen.findByText('sma_cross')).toBeInTheDocument()
    expect(screen.getByText('BTC-USD')).toBeInTheDocument()
    expect(screen.getAllByText('Completed').length).toBeGreaterThan(0)
  })

  it('shows a retriable read error instead of claiming that no backtests exist', async () => {
    mockHasPermission.mockReturnValue(false)
    mockGetBacktests.mockRejectedValueOnce(new Error('Request failed'))
    mockGetBacktests.mockResolvedValue({ payload: [], count: 0 })

    renderWithQuery(<Backtests />)

    expect(await screen.findByRole('alert')).toHaveTextContent('Error in Backtests')
    expect(screen.queryByText('No backtests')).not.toBeInTheDocument()
    expect(mockCancelBacktest).not.toHaveBeenCalled()
    expect(mockRerunBacktest).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))

    expect(await screen.findByText('No backtests')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(mockGetBacktests).toHaveBeenCalledTimes(2)
  })

  it('keeps previously loaded runs visible while reporting a failed refresh', async () => {
    mockGetBacktests.mockResolvedValueOnce({ payload: [makeRun()], count: 1 })
    const { queryClient } = renderWithQuery(<Backtests />)

    await screen.findByText('sma_cross')
    mockGetBacktests.mockRejectedValue(new Error('Refresh failed'))

    await act(async () => {
      await queryClient.refetchQueries()
    })

    expect(await screen.findByRole('alert')).toHaveTextContent('Error in Backtests')
    expect(screen.getByText('sma_cross')).toBeInTheDocument()
    expect(screen.queryByText('No backtests')).not.toBeInTheDocument()
  })

  it('renders cross-asset attribution arrow when target_execution_exchange is set', async () => {
    mockGetBacktests.mockResolvedValue({
      type: 'backtest_run_list',
      session_id: 's1',
      sequence_id: 1,
      public_id: 'resp-1',
      timestamp: NOW,
      payload: [makeRun({ exchange: 'kraken_futures', target_execution_exchange: 'kraken' })],
      count: 1,
    })

    renderWithQuery(<Backtests />)
    expect(await screen.findByText(/→ kraken/)).toBeInTheDocument()
  })

  it('omits the cross-asset arrow when target_execution_exchange is null', async () => {
    mockGetBacktests.mockResolvedValue({
      type: 'backtest_run_list',
      session_id: 's1',
      sequence_id: 1,
      public_id: 'resp-1',
      timestamp: NOW,
      payload: [makeRun()],
      count: 1,
    })

    renderWithQuery(<Backtests />)
    await screen.findByText('sma_cross')
    expect(screen.queryByText(/→/)).not.toBeInTheDocument()
  })

  it('renders loading skeletons', () => {
    mockGetBacktests.mockReturnValue(new Promise(() => {}))

    renderWithQuery(<Backtests />)
    expect(document.querySelectorAll('[class*="animate-pulse"]').length).toBeGreaterThan(0)
  })

  it('shows cancel button for running backtests', async () => {
    mockGetBacktests.mockResolvedValue({
      type: 'backtest_run_list',
      session_id: 's1',
      sequence_id: 1,
      public_id: 'resp-1',
      timestamp: NOW,
      payload: [makeRun({ status: 'running' })],
      count: 1,
    })

    renderWithQuery(<Backtests />)
    expect(await screen.findByTestId('cancel-run-abc123')).toBeInTheDocument()
  })

  it('hides cancel button for completed backtests', async () => {
    mockGetBacktests.mockResolvedValue({
      type: 'backtest_run_list',
      session_id: 's1',
      sequence_id: 1,
      public_id: 'resp-1',
      timestamp: NOW,
      payload: [makeRun({ status: 'completed' })],
      count: 1,
    })

    renderWithQuery(<Backtests />)
    await screen.findByText('sma_cross')
    expect(screen.queryByTestId('cancel-run-abc123')).not.toBeInTheDocument()
  })

  it('shows rerun button for all backtests', async () => {
    mockGetBacktests.mockResolvedValue({
      type: 'backtest_run_list',
      session_id: 's1',
      sequence_id: 1,
      public_id: 'resp-1',
      timestamp: NOW,
      payload: [makeRun({ status: 'completed' })],
      count: 1,
    })

    renderWithQuery(<Backtests />)
    expect(await screen.findByTestId('rerun-run-abc123')).toBeInTheDocument()
  })

  it('filters by status via server-side query', async () => {
    mockGetBacktests.mockResolvedValue({
      type: 'backtest_run_list',
      session_id: 's1',
      sequence_id: 1,
      public_id: 'resp-1',
      timestamp: NOW,
      payload: [makeRun({ status: 'completed' })],
      count: 1,
    })

    renderWithQuery(<Backtests />)
    await screen.findByText('sma_cross')

    const select = screen.getByTestId('status-filter')

    fireEvent.change(select, { target: { value: 'failed' } })
    await waitFor(() => {
      expect(mockGetBacktests).toHaveBeenCalledWith(50, 0, undefined, 'failed')
    })
  })

  it('renders pending status with default color', async () => {
    mockGetBacktests.mockResolvedValue({
      type: 'backtest_run_list',
      session_id: 's1',
      sequence_id: 1,
      public_id: 'resp-1',
      timestamp: NOW,
      payload: [makeRun({ status: 'pending' })],
      count: 1,
    })

    renderWithQuery(<Backtests />)
    expect(await screen.findByText('sma_cross')).toBeInTheDocument()
    expect(screen.getAllByText('Pending').length).toBeGreaterThan(0)
  })

  it('shows error message for failed backtests', async () => {
    mockGetBacktests.mockResolvedValue({
      type: 'backtest_run_list',
      session_id: 's1',
      sequence_id: 1,
      public_id: 'resp-1',
      timestamp: NOW,
      payload: [makeRun({ status: 'failed', error: 'No candle data found' })],
      count: 1,
    })

    renderWithQuery(<Backtests />)
    expect(await screen.findByText(/No candle data found/)).toBeInTheDocument()
  })

  it('calls cancel mutation on button click', async () => {
    mockGetBacktests.mockResolvedValue({
      type: 'backtest_run_list',
      session_id: 's1',
      sequence_id: 1,
      public_id: 'resp-1',
      timestamp: NOW,
      payload: [makeRun({ status: 'running' })],
      count: 1,
    })
    mockCancelBacktest.mockResolvedValue({})

    renderWithQuery(<Backtests />)
    const cancelBtn = await screen.findByTestId('cancel-run-abc123')

    fireEvent.click(cancelBtn)
    await waitFor(() => {
      expect(mockCancelBacktest).toHaveBeenCalledWith('run-abc123')
    })
  })

  it('calls rerun mutation on button click', async () => {
    mockGetBacktests.mockResolvedValue({
      type: 'backtest_run_list',
      session_id: 's1',
      sequence_id: 1,
      public_id: 'resp-1',
      timestamp: NOW,
      payload: [makeRun()],
      count: 1,
    })
    mockRerunBacktest.mockResolvedValue({})

    renderWithQuery(<Backtests />)
    const rerunBtn = await screen.findByTestId('rerun-run-abc123')

    fireEvent.click(rerunBtn)
    await waitFor(() => {
      expect(mockRerunBacktest).toHaveBeenCalledWith('run-abc123')
    })
  })

  it('rechecks manage:backtests before invoking already-rendered actions', async () => {
    mockGetBacktests.mockResolvedValue({
      type: 'backtest_run_list',
      session_id: 's1',
      sequence_id: 1,
      public_id: 'resp-1',
      timestamp: NOW,
      payload: [makeRun({ status: 'running' })],
      count: 1,
    })
    renderWithQuery(<Backtests />)
    const cancelButton = await screen.findByTestId('cancel-run-abc123')
    const rerunButton = screen.getByTestId('rerun-run-abc123')
    const createButton = screen.getByTestId('new-backtest')

    mockHasPermission.mockReturnValue(false)
    fireEvent.click(cancelButton)
    fireEvent.click(rerunButton)
    fireEvent.click(createButton)

    expect(mockCancelBacktest).not.toHaveBeenCalled()
    expect(mockRerunBacktest).not.toHaveBeenCalled()
    expect(screen.queryByTestId('backtest-create-form')).not.toBeInTheDocument()
  })

  it('renders a navigable anchor on each row pointing at #backtests/{id}', async () => {
    mockGetBacktests.mockResolvedValue({
      type: 'backtest_run_list',
      session_id: 's1',
      sequence_id: 1,
      public_id: 'resp-1',
      timestamp: NOW,
      payload: [makeRun()],
      count: 1,
    })
    renderWithQuery(<Backtests />)
    const anchor = await screen.findByTestId('open-run-abc123')

    expect(anchor.tagName).toBe('A')
    expect(anchor.getAttribute('href')).toBe('#backtests/run-abc123')
  })

  it('cancel/rerun buttons are siblings of the row anchor, not descendants', async () => {
    mockGetBacktests.mockResolvedValue({
      type: 'backtest_run_list',
      session_id: 's1',
      sequence_id: 1,
      public_id: 'resp-1',
      timestamp: NOW,
      payload: [makeRun({ status: 'running' })],
      count: 1,
    })
    renderWithQuery(<Backtests />)
    const anchor = await screen.findByTestId('open-run-abc123')
    const cancelBtn = await screen.findByTestId('cancel-run-abc123')
    const rerunBtn = await screen.findByTestId('rerun-run-abc123')

    expect(anchor.contains(cancelBtn)).toBe(false)
    expect(anchor.contains(rerunBtn)).toBe(false)
    fireEvent.click(anchor)
    expect(mockCancelBacktest).not.toHaveBeenCalled()
    expect(mockRerunBacktest).not.toHaveBeenCalled()
  })

  it('shows a New backtest button (with manage:backtests) that opens the create form', async () => {
    mockGetBacktests.mockResolvedValue({
      type: 'backtest_run_list',
      session_id: 's1',
      sequence_id: 1,
      public_id: 'resp-1',
      timestamp: NOW,
      payload: [],
      count: 0,
    })

    renderWithQuery(<Backtests />)
    const btn = await screen.findByTestId('new-backtest')

    expect(screen.queryByTestId('backtest-create-form')).not.toBeInTheDocument()
    fireEvent.click(btn)
    expect(screen.getByTestId('backtest-create-form')).toBeInTheDocument()

    globalThis.location.hash = ''
    fireEvent.click(screen.getByTestId('bt-success'))
    expect(globalThis.location.hash).toBe('#backtests/run-xyz')
    fireEvent.click(screen.getByTestId('bt-close'))
    expect(screen.queryByTestId('backtest-create-form')).not.toBeInTheDocument()
    globalThis.location.hash = ''
  })

  it('keeps runs readable but hides every mutation without manage:backtests', async () => {
    mockedUseAuth.mockReturnValue({
      isAuthenticated: true,
      hasPermission: vi.fn(() => false),
    } as unknown as ReturnType<typeof useAuth>)
    mockGetBacktests.mockResolvedValue({
      type: 'backtest_run_list',
      session_id: 's1',
      sequence_id: 1,
      public_id: 'resp-1',
      timestamp: NOW,
      payload: [makeRun({ status: 'running' })],
      count: 1,
    })

    renderWithQuery(<Backtests />)
    await screen.findByText('sma_cross')
    expect(screen.queryByTestId('new-backtest')).not.toBeInTheDocument()
    expect(screen.queryByTestId('cancel-run-abc123')).not.toBeInTheDocument()
    expect(screen.queryByTestId('rerun-run-abc123')).not.toBeInTheDocument()
    expect(mockCancelBacktest).not.toHaveBeenCalled()
    expect(mockRerunBacktest).not.toHaveBeenCalled()
  })

  it('hides the New backtest button in read-only (time-travel) mode', async () => {
    const { useAppStore } = await import('../../stores/app')

    vi.mocked(useAppStore).mockImplementation(selector =>
      selector({ asOf: null, isTimeTraveling: true } as never)
    )
    mockGetBacktests.mockResolvedValue({
      type: 'backtest_run_list',
      session_id: 's1',
      sequence_id: 1,
      public_id: 'resp-1',
      timestamp: NOW,
      payload: [],
      count: 0,
    })

    try {
      renderWithQuery(<Backtests />)
      await screen.findByText('No backtests')
      expect(screen.queryByTestId('new-backtest')).not.toBeInTheDocument()
    } finally {
      vi.mocked(useAppStore).mockImplementation(selector =>
        selector({ asOf: null, isTimeTraveling: false } as never)
      )
    }
  })
})
