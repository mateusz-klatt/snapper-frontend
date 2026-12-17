import { describe, it, expect, vi } from 'vitest'
import { act, render, screen, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { StrategyCard } from './StrategyCard'

const renderWithMocks = (ui: ReactNode) => {
  return render(ui)
}

describe('StrategyCard', () => {
  const mockOnStart = vi.fn()
  const mockOnStop = vi.fn()
  const mockOnRestart = vi.fn()

  const freshHealth = () => ({
    status: 'healthy' as const,
    lag_ms: 100,
    seq: 7,
    timestamp: Date.now(),
  })

  it('shows the managed-remotely notice AND live controls (Stop + Restart) when running', () => {
    renderWithMocks(
      <StrategyCard
        name='strategy_remote'
        running={true}
        autoStartEnabled={true}
        mode='thread'
        coordinator='coord-2'
        managedRemotely={true}
        onStart={mockOnStart}
        onStop={mockOnStop}
        onRestart={mockOnRestart}
      />
    )
    expect(screen.getByTestId('managed-remotely-notice')).toHaveTextContent('coord-2')
    expect(screen.getByRole('button', { name: /stop remote strategy/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /restart remote strategy/i })).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: /^start remote strategy$/i })
    ).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /restart remote strategy/i }))
    expect(mockOnRestart).toHaveBeenCalledTimes(1)
  })

  it('does not substitute Start for a missing Stop action on a running strategy', () => {
    renderWithMocks(
      <StrategyCard
        name='strategy_start_only'
        running={true}
        autoStartEnabled={true}
        mode='thread'
        onStart={mockOnStart}
      />
    )

    expect(screen.queryByRole('button', { name: /Start START ONLY strategy/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /Stop START ONLY strategy/i })).toBeNull()
  })

  it('does not substitute Stop for a missing Start action on a stopped strategy', () => {
    renderWithMocks(
      <StrategyCard
        name='strategy_stop_only'
        running={false}
        autoStartEnabled={false}
        mode='thread'
        onStop={mockOnStop}
      />
    )

    expect(screen.queryByRole('button', { name: /Start STOP ONLY strategy/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /Stop STOP ONLY strategy/i })).toBeNull()
  })

  it('shows Restart for a remote enabled strategy even when stopped (parked recovery)', () => {
    renderWithMocks(
      <StrategyCard
        name='strategy_remote'
        running={false}
        autoStartEnabled={true}
        mode='thread'
        coordinator='coord-2'
        managedRemotely={true}
        onStart={mockOnStart}
        onRestart={mockOnRestart}
      />
    )
    expect(screen.getByRole('button', { name: /restart remote strategy/i })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /restart remote strategy/i }))
    expect(mockOnRestart).toHaveBeenCalled()
  })

  it('hides Restart for a remote disabled stopped strategy', () => {
    renderWithMocks(
      <StrategyCard
        name='strategy_remote'
        running={false}
        autoStartEnabled={false}
        mode='thread'
        coordinator='coord-2'
        managedRemotely={true}
        onStart={mockOnStart}
        onRestart={mockOnRestart}
      />
    )
    expect(
      screen.queryByRole('button', { name: /restart remote strategy/i })
    ).not.toBeInTheDocument()
  })

  it('falls back to the unknown-coordinator copy', () => {
    renderWithMocks(
      <StrategyCard
        name='strategy_remote'
        running={false}
        autoStartEnabled={false}
        mode='thread'
        managedRemotely={true}
      />
    )
    expect(screen.getByTestId('managed-remotely-notice')).toHaveTextContent(/another container/i)
  })

  it('prefers the coordinator label over the raw slug in the notice', () => {
    renderWithMocks(
      <StrategyCard
        name='strategy_remote'
        running={true}
        autoStartEnabled={true}
        mode='thread'
        coordinator='coord-2'
        coordinatorLabel='Strategies'
        managedRemotely={true}
        onStart={mockOnStart}
        onStop={mockOnStop}
        onRestart={mockOnRestart}
      />
    )
    expect(screen.getByTestId('managed-remotely-notice')).toHaveTextContent('Strategies')
  })

  it('renders health metrics for a fresh remote heartbeat without local running', () => {
    renderWithMocks(
      <StrategyCard
        name='strategy_remote'
        running={true}
        autoStartEnabled={true}
        mode='thread'
        managedRemotely={true}
        coordinator='coord-2'
        health={freshHealth()}
      />
    )
    expect(screen.getByText('Bus frame idle time')).toBeInTheDocument()
  })

  it('re-evaluates freshness when the stale timer fires', () => {
    vi.useFakeTimers()

    try {
      renderWithMocks(
        <StrategyCard
          name='strategy_remote'
          running={true}
          autoStartEnabled={true}
          mode='thread'
          managedRemotely={true}
          health={{ status: 'healthy', lag_ms: 100, seq: 7, timestamp: Date.now() }}
        />
      )
      expect(screen.getByText('Bus frame idle time')).toBeInTheDocument()
      act(() => {
        vi.advanceTimersByTime(11_000)
      })
      expect(screen.queryByText('Bus frame idle time')).not.toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })

  it('hides health metrics once the heartbeat is stale', () => {
    renderWithMocks(
      <StrategyCard
        name='strategy_remote'
        running={true}
        autoStartEnabled={true}
        mode='thread'
        managedRemotely={true}
        health={{ status: 'healthy', lag_ms: 100, seq: 7, timestamp: Date.now() - 60_000 }}
      />
    )
    expect(screen.queryByText('Bus frame idle time')).not.toBeInTheDocument()
  })

  it('renders strategy card', () => {
    renderWithMocks(
      <StrategyCard
        name='strategy_test'
        running={true}
        autoStartEnabled={false}
        mode='thread'
        onStart={mockOnStart}
        onStop={mockOnStop}
      />
    )
    expect(screen.getByText(/TEST/i)).toBeInTheDocument()
  })
  it('displays strategy name', () => {
    renderWithMocks(
      <StrategyCard
        name='strategy_macd_btc'
        running={true}
        autoStartEnabled={false}
        mode='thread'
        onStart={mockOnStart}
        onStop={mockOnStop}
      />
    )
    expect(screen.getByText(/MACD BTC/i)).toBeInTheDocument()
  })
  it('shows running status', () => {
    renderWithMocks(
      <StrategyCard
        name='strategy_test'
        running={true}
        autoStartEnabled={false}
        mode='thread'
        onStart={mockOnStart}
        onStop={mockOnStop}
      />
    )
    expect(screen.getByText(/running/i)).toBeInTheDocument()
  })
  it('shows stopped status when not running', () => {
    renderWithMocks(
      <StrategyCard
        name='strategy_test'
        running={false}
        autoStartEnabled={false}
        mode='thread'
        onStart={mockOnStart}
        onStop={mockOnStop}
      />
    )
    expect(screen.getByText(/stopped/i)).toBeInTheDocument()
  })
  it('renders a Backtest button and calls onBacktest when clicked', async () => {
    const onBacktest = vi.fn()

    renderWithMocks(
      <StrategyCard
        name='strategy_test'
        running={false}
        autoStartEnabled={false}
        mode='thread'
        onBacktest={onBacktest}
      />
    )
    await userEvent.click(screen.getByText('Backtest'))
    expect(onBacktest).toHaveBeenCalledTimes(1)
  })
  it('omits the Backtest button when onBacktest is not provided', () => {
    renderWithMocks(
      <StrategyCard
        name='strategy_test'
        running={false}
        autoStartEnabled={false}
        mode='thread'
        onStart={mockOnStart}
      />
    )
    expect(screen.queryByText('Backtest')).toBeNull()
  })
  it('renders an Edit scope button and calls onEditScope when clicked', async () => {
    const onEditScope = vi.fn()

    renderWithMocks(
      <StrategyCard
        name='strategy_test'
        running={false}
        autoStartEnabled={false}
        mode='thread'
        onEditScope={onEditScope}
      />
    )
    await userEvent.click(screen.getByText('Edit scope'))
    expect(onEditScope).toHaveBeenCalledTimes(1)
  })
  it('disables the Edit scope button in read-only mode', () => {
    renderWithMocks(
      <StrategyCard
        name='strategy_test'
        running={false}
        autoStartEnabled={false}
        mode='thread'
        onEditScope={vi.fn()}
        readOnly
      />
    )
    expect((screen.getByText('Edit scope') as HTMLButtonElement).disabled).toBe(true)
  })
  it('shows starting status while starting', () => {
    renderWithMocks(
      <StrategyCard
        name='strategy_test'
        running={false}
        autoStartEnabled={false}
        mode='thread'
        onStart={mockOnStart}
        onStop={mockOnStop}
        isStarting={true}
      />
    )
    expect(screen.getByLabelText(/status: starting/i)).toBeInTheDocument()
  })
  it('renders starting label on start button', () => {
    renderWithMocks(
      <StrategyCard
        name='strategy_test'
        running={false}
        autoStartEnabled={false}
        mode='thread'
        onStart={mockOnStart}
        onStop={mockOnStop}
        isStarting={true}
      />
    )
    expect(screen.getByText('Starting...')).toBeInTheDocument()
  })
  it('shows stopping status while stopping', () => {
    renderWithMocks(
      <StrategyCard
        name='strategy_test'
        running={true}
        autoStartEnabled={false}
        mode='thread'
        onStart={mockOnStart}
        onStop={mockOnStop}
        isStopping={true}
      />
    )
    expect(screen.getByLabelText(/status: stopping/i)).toBeInTheDocument()
  })
  it('renders stopping label on stop button', () => {
    renderWithMocks(
      <StrategyCard
        name='strategy_test'
        running={true}
        autoStartEnabled={false}
        mode='thread'
        onStart={mockOnStart}
        onStop={mockOnStop}
        isStopping={true}
      />
    )
    expect(screen.getByText('Stopping...')).toBeInTheDocument()
  })
  it('displays mode', () => {
    renderWithMocks(
      <StrategyCard
        name='strategy_test'
        running={true}
        autoStartEnabled={false}
        mode='process'
        onStart={mockOnStart}
        onStop={mockOnStop}
      />
    )
    expect(screen.getByText(/Mode: process/i)).toBeInTheDocument()
  })
  it('displays autostart enabled', () => {
    renderWithMocks(
      <StrategyCard
        name='strategy_test'
        running={true}
        autoStartEnabled={true}
        mode='thread'
        onStart={mockOnStart}
        onStop={mockOnStop}
      />
    )
    expect(screen.getByText(/Autostart: enabled/i)).toBeInTheDocument()
  })
  it('displays autostart disabled', () => {
    renderWithMocks(
      <StrategyCard
        name='strategy_test'
        running={true}
        autoStartEnabled={false}
        mode='thread'
        onStart={mockOnStart}
        onStop={mockOnStop}
      />
    )
    expect(screen.getByText(/Autostart: disabled/i)).toBeInTheDocument()
  })
  it('shows health metrics when running with health data', () => {
    renderWithMocks(
      <StrategyCard
        name='strategy_test'
        running={true}
        autoStartEnabled={false}
        mode='thread'
        onStart={mockOnStart}
        onStop={mockOnStop}
        health={{
          status: 'healthy',
          lag_ms: 500,
          timestamp: Date.now(),
          seq: 42,
        }}
      />
    )
    expect(screen.getByText('HEALTHY')).toBeInTheDocument()
    expect(screen.getByText('500ms')).toBeInTheDocument()
    expect(screen.getByText('#42')).toBeInTheDocument()
  })
  it('shows warning health status', () => {
    renderWithMocks(
      <StrategyCard
        name='strategy_test'
        running={true}
        autoStartEnabled={false}
        mode='thread'
        onStart={mockOnStart}
        onStop={mockOnStop}
        health={{
          status: 'warning',
          lag_ms: 5000,
          timestamp: Date.now(),
          seq: 100,
        }}
      />
    )
    expect(screen.getByText('WARNING')).toBeInTheDocument()
    expect(screen.getByText('Bus idle: 5s')).toBeInTheDocument()
  })
  it('shows error health status', () => {
    renderWithMocks(
      <StrategyCard
        name='strategy_test'
        running={true}
        autoStartEnabled={false}
        mode='thread'
        onStart={mockOnStart}
        onStop={mockOnStop}
        health={{
          status: 'error',
          lag_ms: 15000,
          timestamp: Date.now(),
          seq: 50,
        }}
      />
    )
    expect(screen.getByText('ERROR')).toBeInTheDocument()
    expect(screen.getByText('Bus idle: 15s')).toBeInTheDocument()
  })
  it('expands details when Show Details button is clicked', async () => {
    const user = userEvent.setup()

    renderWithMocks(
      <StrategyCard
        name='strategy_test'
        running={true}
        autoStartEnabled={false}
        mode='thread'
        onStart={mockOnStart}
        onStop={mockOnStop}
        health={{
          status: 'healthy',
          lag_ms: 500,
          timestamp: Date.now(),
          seq: 10,
          inputs: ['feed.btc', 'feed.eth'],
          outputs: ['signals'],
        }}
      />
    )
    const showButton = screen.getByText('Show Details')

    await user.click(showButton)
    expect(screen.getByText('Hide Details')).toBeInTheDocument()
    expect(screen.getByText('Inputs (2)')).toBeInTheDocument()
    expect(screen.getByText('feed.btc')).toBeInTheDocument()
    expect(screen.getByText('feed.eth')).toBeInTheDocument()
    expect(screen.getByText('Outputs (1)')).toBeInTheDocument()
    expect(screen.getByText('signals')).toBeInTheDocument()
  })
  it('shows feed health when available', async () => {
    const user = userEvent.setup()

    renderWithMocks(
      <StrategyCard
        name='strategy_test'
        running={true}
        autoStartEnabled={false}
        mode='thread'
        onStart={mockOnStart}
        onStop={mockOnStop}
        health={{
          status: 'healthy',
          lag_ms: 500,
          timestamp: Date.now(),
          seq: 10,
          feed_health: {
            'kraken.BTC-USD': {
              status: 'healthy',
              lag_ms: 100,
              heartbeat_age_ms: 1000,
              healthy: true,
            },
            'binance.ETH-USD': {
              status: 'stale' as 'error',
              lag_ms: 6000,
              heartbeat_age_ms: 10000,
              healthy: false,
            },
          },
        }}
      />
    )
    const showButton = screen.getByText('Show Details')

    await user.click(showButton)
    expect(screen.getByText('Feed Publishers (2)')).toBeInTheDocument()
    expect(screen.getByText('kraken.BTC-USD')).toBeInTheDocument()
    expect(screen.getByText('binance.ETH-USD')).toBeInTheDocument()
    expect(screen.queryByText(/Unexpected Feed Publishers/)).not.toBeInTheDocument()
  })
  it('lists expected feed publishers before unexpected heartbeating publishers', async () => {
    const user = userEvent.setup()

    renderWithMocks(
      <StrategyCard
        name='strategy_test'
        running={true}
        autoStartEnabled={false}
        mode='thread'
        onStart={mockOnStart}
        onStop={mockOnStop}
        health={{
          status: 'healthy',
          lag_ms: 500,
          timestamp: Date.now(),
          seq: 12,
          expected_feeds: ['kraken', 'paper.kraken'],
          feed_health: {
            kraken: {
              status: 'healthy',
              lag_ms: 150,
              heartbeat_age_ms: 1000,
              healthy: true,
            },
            kraken_equities: {
              status: 'warning',
              lag_ms: 4200,
              heartbeat_age_ms: 7000,
              healthy: true,
            },
          },
        }}
      />
    )
    await user.click(screen.getByText('Show Details'))
    const expectedHeading = screen.getByText('Feed Publishers (2)')
    const unexpectedHeading = screen.getByText('Unexpected Feed Publishers (1)')
    const expectedPublisher = screen.getByText('paper.kraken')
    const strayPublisher = screen.getByText('kraken_equities')

    expect(expectedHeading).toBeInTheDocument()
    expect(unexpectedHeading).toBeInTheDocument()
    expect(screen.getByText('kraken')).toBeInTheDocument()
    expect(expectedPublisher).toBeInTheDocument()
    expect(screen.getByText('No heartbeat received')).toBeInTheDocument()
    expect(strayPublisher).toBeInTheDocument()
    expect(screen.getByText('Publisher-wide lag: 4200ms')).toBeInTheDocument()
    expect(screen.getByText('HB age: 7s')).toBeInTheDocument()
    expect(
      expectedHeading.compareDocumentPosition(unexpectedHeading) & Node.DOCUMENT_POSITION_FOLLOWING
    ).not.toBe(0)
    expect(
      expectedPublisher.compareDocumentPosition(strayPublisher) & Node.DOCUMENT_POSITION_FOLLOWING
    ).not.toBe(0)
  })
  it('shows unexpected heartbeating publishers even when expected_feeds is empty', async () => {
    const user = userEvent.setup()

    renderWithMocks(
      <StrategyCard
        name='strategy_test'
        running={true}
        autoStartEnabled={false}
        mode='thread'
        onStart={mockOnStart}
        onStop={mockOnStop}
        health={{
          status: 'healthy',
          lag_ms: 250,
          timestamp: Date.now(),
          seq: 13,
          expected_feeds: [],
          feed_health: {
            stray_publisher: {
              status: 'healthy',
              lag_ms: 90,
              heartbeat_age_ms: 1000,
              healthy: true,
            },
          },
        }}
      />
    )
    await user.click(screen.getByText('Show Details'))
    expect(screen.queryByText(/^Feed Publishers/)).not.toBeInTheDocument()
    expect(screen.getByText('Unexpected Feed Publishers (1)')).toBeInTheDocument()
    expect(screen.getByText('stray_publisher')).toBeInTheDocument()
  })
  it('omits unexpected publisher section when all heartbeating publishers are expected', async () => {
    const user = userEvent.setup()

    renderWithMocks(
      <StrategyCard
        name='strategy_test'
        running={true}
        autoStartEnabled={false}
        mode='thread'
        onStart={mockOnStart}
        onStop={mockOnStop}
        health={{
          status: 'healthy',
          lag_ms: 250,
          timestamp: Date.now(),
          seq: 14,
          expected_feeds: ['kraken'],
          feed_health: {
            kraken: {
              status: 'healthy',
              lag_ms: 100,
              heartbeat_age_ms: 1000,
              healthy: true,
            },
          },
        }}
      />
    )
    await user.click(screen.getByText('Show Details'))
    expect(screen.getByText('Feed Publishers (1)')).toBeInTheDocument()
    expect(screen.queryByText(/Unexpected Feed Publishers/)).not.toBeInTheDocument()
  })
  it('calls onStart when start button is clicked', async () => {
    const user = userEvent.setup()

    renderWithMocks(
      <StrategyCard
        name='strategy_test'
        running={false}
        autoStartEnabled={false}
        mode='thread'
        onStart={mockOnStart}
        onStop={mockOnStop}
      />
    )
    const startButton = screen.getByRole('button', { name: /Start/i })

    await user.click(startButton)
    expect(mockOnStart).toHaveBeenCalled()
  })
  it('calls onStop when stop button is clicked', async () => {
    const user = userEvent.setup()

    renderWithMocks(
      <StrategyCard
        name='strategy_test'
        running={true}
        autoStartEnabled={false}
        mode='thread'
        onStart={mockOnStart}
        onStop={mockOnStop}
      />
    )
    const stopButton = screen.getByRole('button', { name: /Stop/i })

    await user.click(stopButton)
    expect(mockOnStop).toHaveBeenCalled()
  })
  it('displays no heartbeat seq when missing', () => {
    renderWithMocks(
      <StrategyCard
        name='strategy_test'
        running={true}
        autoStartEnabled={false}
        mode='thread'
        onStart={mockOnStart}
        onStop={mockOnStop}
        health={{
          status: 'healthy',
          lag_ms: 500,
          timestamp: Date.now(),
        }}
      />
    )
    expect(screen.getByText('#?')).toBeInTheDocument()
  })
})
