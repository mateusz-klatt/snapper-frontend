import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { TradingSafetyBar } from './TradingSafetyBar'
import {
  useLiveHaltStatus,
  useLiveTradingMode,
  useStopLiveTrading,
} from '../hooks/queries/live-safety'
import { useNow } from '../hooks/useNow'
import { APIError } from '../lib/api/error'
import { LIVE_SAFETY_STALENESS_MS } from '../lib/liveSafetyTruth'
import { useAppStore } from '../stores/app'
import { useAuth } from '../stores/auth'
import { makeUserProfile } from '../test/factories'
import { ROLE_PERMISSIONS } from '../types/permissions.generated'
import type { LiveHaltSweepReport } from '../types/api'
import type { LiveTradingModeReadResult } from '../lib/api/live-safety'

vi.mock('../hooks/queries/live-safety', () => ({
  useLiveTradingMode: vi.fn(),
  useLiveHaltStatus: vi.fn(),
  useStopLiveTrading: vi.fn(),
}))

vi.mock('../stores/auth', () => ({
  useAuth: vi.fn(),
}))

vi.mock('../hooks/useNow', () => ({
  useNow: vi.fn(),
}))

const NOW = Date.parse('2026-12-20T14:20:00.000Z')

const makeSweepReport = (
  overrides: Partial<{
    latched: boolean
    latched_at: string | null
    sweep_error: string | null
    results: LiveHaltSweepReport['results']
  }> = {}
): LiveHaltSweepReport => {
  const latched = overrides.latched ?? false

  return {
    state: {
      latched,
      episode_id: latched ? 'ep-719' : null,
      reason: latched ? 'operator stop' : '',
      actor_kind: latched ? 'owner' : 'system',
      actor: latched ? 'owner-id' : 'system',
      latched_at:
        overrides.latched_at !== undefined
          ? overrides.latched_at
          : latched
            ? '2026-12-20T14:15:00Z'
            : null,
      changed_at: '2026-12-20T14:15:00Z',
    },
    already_latched: latched,
    results: overrides.results ?? [],
    sweep_error: overrides.sweep_error ?? null,
    protection: {
      protective_cancels_state: 'known',
      cancelled_protective_orders: [],
      open_positions: [],
    },
  }
}

const mockModeQuery = (overrides: {
  authorized?: boolean
  isPending?: boolean
  data?: LiveTradingModeReadResult | undefined
  error?: unknown
  dataUpdatedAt?: number
}) => {
  vi.mocked(useLiveTradingMode).mockReturnValue({
    authorized: overrides.authorized ?? true,
    isPending: overrides.isPending ?? false,
    data: overrides.data,
    error: overrides.error ?? null,
    dataUpdatedAt: overrides.dataUpdatedAt ?? NOW,
  } as unknown as ReturnType<typeof useLiveTradingMode>)
}

const latchRefetch = vi.fn()

const mockLatchQuery = (overrides: {
  authorized?: boolean
  isPending?: boolean
  data?: LiveHaltSweepReport | undefined
  error?: unknown
  dataUpdatedAt?: number
}) => {
  vi.mocked(useLiveHaltStatus).mockReturnValue({
    authorized: overrides.authorized ?? true,
    isPending: overrides.isPending ?? false,
    data: overrides.data,
    error: overrides.error ?? null,
    dataUpdatedAt: overrides.dataUpdatedAt ?? NOW,
    refetch: latchRefetch,
  } as unknown as ReturnType<typeof useLiveHaltStatus>)
}

describe('TradingSafetyBar', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(useNow).mockReturnValue(NOW)
    useAppStore.setState({ locale: 'ie', isConnected: false })
    vi.mocked(useStopLiveTrading).mockReturnValue({
      mutateAsync: vi.fn(),
    } as unknown as ReturnType<typeof useStopLiveTrading>)
    vi.mocked(useAuth).mockReturnValue({
      isAuthenticated: true,
      user: makeUserProfile({
        username: 'auditor',
        role: 'auditor',
        effective_permissions: [...ROLE_PERMISSIONS.auditor],
      }),
    } as unknown as ReturnType<typeof useAuth>)
  })

  it('shows halted + released independently with clear labels and never implies enabled', () => {
    mockModeQuery({ data: { mode: 'halted', updatedAt: '2026-12-20T14:00:00Z' } })
    mockLatchQuery({ data: makeSweepReport({ latched: false }) })

    render(<TradingSafetyBar />)

    const region = screen.getByRole('region', { name: 'Global live trading safety status' })

    expect(region).toBeInTheDocument()
    const modeBadge = screen.getByTestId('trading-mode-indicator')
    const latchBadge = screen.getByTestId('halt-latch-indicator')

    expect(modeBadge).toHaveAttribute('data-status', 'halted')
    expect(modeBadge).toHaveTextContent('Global live trading mode: Halted')
    expect(modeBadge).toHaveTextContent('Mode: Halted')

    expect(latchBadge).toHaveAttribute('data-status', 'released')
    expect(latchBadge).toHaveTextContent('Durable live halt latch: Released')
    expect(latchBadge).toHaveTextContent('Halt latch: Released')
    expect(screen.getByTestId('trading-safety-freshness')).toBeInTheDocument()

    const toggle = screen.getByRole('button', { name: 'Details' })

    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(
      screen.getByText('A released halt latch alone does not enable live trading.')
    ).toBeInTheDocument()
    expect(
      screen.getByText(
        'Account-wide live controls. Independent from strategy execution model and wallet filter.'
      )
    ).toBeInTheDocument()
  })

  it('shows enabled + latched independently and surfaces latched timestamp, cancel counts, and sweep error in details', () => {
    mockModeQuery({ data: { mode: 'enabled', updatedAt: '2026-12-20T14:00:00Z' } })
    mockLatchQuery({
      data: makeSweepReport({
        latched: true,
        latched_at: '2026-12-20T14:15:00Z',
        sweep_error: 'OperationalError',
        results: [
          {
            target_command_public_id: 't-1',
            client_order_id: 'cid-1',
            exchange: 'kraken',
            instrument: 'BTC-EUR',
            target_status: 'open',
            cancel_command_public_id: 'c-1',
            cancel_status: 'created',
            cancel_error: null,
            attempt: 1,
            outcome: 'pending',
          },
          {
            target_command_public_id: 't-2',
            client_order_id: 'cid-2',
            exchange: 'kraken',
            instrument: 'ETH-EUR',
            target_status: 'open',
            cancel_command_public_id: 'c-2',
            cancel_status: 'rejected',
            cancel_error: 'venue busy',
            attempt: 1,
            outcome: 'failed',
          },
        ],
      }),
    })

    render(<TradingSafetyBar />)

    expect(screen.getByTestId('trading-mode-indicator')).toHaveAttribute('data-status', 'enabled')
    expect(screen.getByTestId('halt-latch-indicator')).toHaveAttribute('data-status', 'latched')

    fireEvent.click(screen.getByRole('button', { name: 'Details' }))
    expect(screen.getByText(/Latched at/)).toBeInTheDocument()
    expect(screen.getByText('Working live orders: 1 pending · 1 failed')).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Last cancel sweep reported an error; venue cancellation may be incomplete.'
    )
    expect(screen.queryByText('OperationalError')).not.toBeInTheDocument()
    expect(screen.queryByText('owner-id')).not.toBeInTheDocument()
  })

  it('shows enabled + released and reduce_only + latched without empty-order error banners', () => {
    mockModeQuery({ data: { mode: 'enabled', updatedAt: '2026-12-20T14:00:00Z' } })
    mockLatchQuery({ data: makeSweepReport({ latched: false }) })

    const { rerender } = render(<TradingSafetyBar />)

    expect(screen.getByTestId('trading-mode-indicator')).toHaveAttribute('data-status', 'enabled')
    expect(screen.getByTestId('halt-latch-indicator')).toHaveAttribute('data-status', 'released')

    mockModeQuery({ data: { mode: 'reduce_only', updatedAt: '2026-12-20T14:00:00Z' } })
    mockLatchQuery({ data: makeSweepReport({ latched: true, latched_at: null, results: [] }) })

    rerender(<TradingSafetyBar />)
    expect(screen.getByTestId('trading-mode-indicator')).toHaveAttribute(
      'data-status',
      'reduce_only'
    )
    expect(screen.getByTestId('halt-latch-indicator')).toHaveAttribute('data-status', 'latched')

    fireEvent.click(screen.getByRole('button', { name: 'Details' }))
    expect(screen.getByText('No working live orders reported in this sweep.')).toBeInTheDocument()
    expect(screen.queryByText(/Latched at/)).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('shows unknown independently for restricted, failed, missing, and loading states', () => {
    mockModeQuery({
      authorized: true,
      data: { mode: 'halted', updatedAt: '2026-12-20T14:00:00Z' },
    })
    mockLatchQuery({ authorized: false, data: undefined })

    const { rerender } = render(<TradingSafetyBar />)

    expect(screen.getByTestId('trading-mode-indicator')).toHaveAttribute('data-status', 'halted')
    expect(screen.getByTestId('halt-latch-indicator')).toHaveAttribute('data-status', 'unknown')
    expect(screen.getByTestId('halt-latch-indicator')).toHaveTextContent('Restricted')
    expect(screen.getByTestId('trading-safety-freshness')).toBeInTheDocument()

    mockModeQuery({
      authorized: true,
      data: undefined,
      error: new APIError('Forbidden', 403, 'Forbidden'),
    })
    mockLatchQuery({
      authorized: true,
      data: makeSweepReport({ latched: false }),
    })
    rerender(<TradingSafetyBar />)

    expect(screen.getByTestId('trading-mode-indicator')).toHaveAttribute('data-status', 'unknown')
    expect(screen.getByTestId('trading-mode-indicator')).toHaveTextContent('Restricted')
    expect(screen.getByTestId('halt-latch-indicator')).toHaveAttribute('data-status', 'released')
    expect(screen.getByTestId('trading-safety-freshness')).toBeInTheDocument()

    mockModeQuery({ authorized: true, isPending: true, data: undefined, dataUpdatedAt: 0 })
    mockLatchQuery({ authorized: true, data: undefined, error: new Error('timeout') })
    rerender(<TradingSafetyBar />)

    expect(screen.getByTestId('trading-mode-indicator')).toHaveTextContent('Checking...')
    expect(screen.getByTestId('halt-latch-indicator')).toHaveTextContent('Read failed')
    expect(screen.queryByTestId('trading-safety-freshness')).not.toBeInTheDocument()
  })

  it('demotes fresh reads to unknown (stale) when wall-clock time passes staleness ceiling', () => {
    const fetchedAt = NOW - LIVE_SAFETY_STALENESS_MS - 1_000

    mockModeQuery({
      data: { mode: 'enabled', updatedAt: '2026-12-20T14:00:00Z' },
      dataUpdatedAt: fetchedAt,
    })
    mockLatchQuery({
      data: makeSweepReport({ latched: false }),
      dataUpdatedAt: 0,
    })

    render(<TradingSafetyBar />)

    const modeBadge = screen.getByTestId('trading-mode-indicator')
    const latchBadge = screen.getByTestId('halt-latch-indicator')

    expect(modeBadge).toHaveAttribute('data-status', 'unknown')
    expect(modeBadge).toHaveTextContent('Stale')
    expect(modeBadge.getAttribute('title')).toMatch(/^Stale \(last checked /)

    expect(latchBadge).toHaveAttribute('data-status', 'unknown')
    expect(latchBadge).toHaveTextContent('Stale')
    expect(latchBadge).toHaveAttribute('title', 'Stale')
  })

  it('toggles details closed again via keyboard-accessible button and never uses hidden responsive classes on badges', () => {
    mockModeQuery({ data: { mode: 'halted', updatedAt: '2026-12-20T14:00:00Z' } })
    mockLatchQuery({ data: makeSweepReport({ latched: false }) })

    render(<TradingSafetyBar />)

    expect(screen.getByTestId('trading-mode-indicator').className).not.toContain('hidden')
    expect(screen.getByTestId('halt-latch-indicator').className).not.toContain('hidden')

    const showBtn = screen.getByRole('button', { name: 'Details' })

    fireEvent.click(showBtn)
    const hideBtn = screen.getByRole('button', { name: 'Hide details' })

    expect(screen.getByTestId('trading-safety-details')).toBeInTheDocument()
    fireEvent.click(hideBtn)
    expect(screen.queryByTestId('trading-safety-details')).not.toBeInTheDocument()
  })

  it('exposes the Stop live trading action in the header for an authorised active human and wires status refresh', async () => {
    const mutateAsync = vi.fn().mockRejectedValueOnce(new TypeError('network dropped'))

    vi.mocked(useStopLiveTrading).mockReturnValue({
      mutateAsync,
    } as unknown as ReturnType<typeof useStopLiveTrading>)
    vi.mocked(useAuth).mockReturnValue({
      isAuthenticated: true,
      user: makeUserProfile({
        username: 'owner',
        role: 'admin',
        is_active: true,
        delegate_public_id: null,
        effective_permissions: [...ROLE_PERMISSIONS.admin],
      }),
    } as unknown as ReturnType<typeof useAuth>)
    mockModeQuery({ data: { mode: 'enabled', updatedAt: '2026-12-20T14:00:00Z' } })
    mockLatchQuery({ data: makeSweepReport({ latched: false }) })

    render(<TradingSafetyBar />)

    fireEvent.click(screen.getByTestId('stop-live-trading-button'))
    fireEvent.click(screen.getByTestId('confirm-stop-live-trading'))

    const refreshBtn = await screen.findByRole('button', { name: 'Refresh halt status' })

    fireEvent.click(refreshBtn)
    expect(latchRefetch).toHaveBeenCalledTimes(1)
  })
})
