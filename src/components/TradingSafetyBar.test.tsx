import { describe, it, expect, vi, beforeEach } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { TradingSafetyBar } from './TradingSafetyBar'
import {
  useLiveHaltStatus,
  useLiveTradingMode,
  useReleaseLiveStop,
  useStopLiveTrading,
} from '../hooks/queries/live-safety'
import { useUsers } from '../hooks/queries/users'
import { useNow } from '../hooks/useNow'
import { APIError } from '../lib/api/error'
import { useLiveHaltFenceStore, useLiveTradingModeFenceStore } from '../lib/liveSafetyFence'
import { useAppStore } from '../stores/app'
import { useAuth } from '../stores/auth'
import { makeUserProfile } from '../test/factories'
import { ROLE_PERMISSIONS } from '../types/permissions.generated'
import type { LiveHaltSweepReport } from '../types/api'
import type { LiveHaltStatusReadResult, LiveTradingModeReadResult } from '../lib/api/live-safety'

vi.mock('../hooks/queries/live-safety', () => ({
  useLiveTradingMode: vi.fn(),
  useLiveHaltStatus: vi.fn(),
  useReleaseLiveStop: vi.fn(),
  useStopLiveTrading: vi.fn(),
}))

vi.mock('../hooks/queries/users', () => ({
  useUsers: vi.fn(),
}))

vi.mock('../stores/auth', () => ({
  useAuth: vi.fn(),
}))

vi.mock('../hooks/useNow', () => ({
  useNow: vi.fn(),
}))

const NOW = Date.parse('2026-12-20T14:20:00.000Z')

const renderBar = () => {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  })
  const view = render(
    <QueryClientProvider client={queryClient}>
      <TradingSafetyBar />
    </QueryClientProvider>
  )

  return {
    ...view,
    rerenderBar: () =>
      view.rerender(
        <QueryClientProvider client={queryClient}>
          <TradingSafetyBar />
        </QueryClientProvider>
      ),
  }
}

const makeSweepReport = (
  overrides: Partial<{
    latched: boolean
    latched_at: string | null
    sweep_error: string | null
    results: LiveHaltSweepReport['results']
    protection: Partial<LiveHaltSweepReport['protection']>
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
      ...overrides.protection,
    },
  }
}

const mockModeQuery = (overrides: {
  authorized?: boolean
  isPending?: boolean
  isFetching?: boolean
  data?: LiveTradingModeReadResult | undefined
  error?: unknown
}) => {
  vi.mocked(useLiveTradingMode).mockReturnValue({
    authorized: overrides.authorized ?? true,
    isPending: overrides.isPending ?? false,
    isFetching: overrides.isFetching ?? false,
    data: overrides.data,
    error: overrides.error ?? null,
  } as unknown as ReturnType<typeof useLiveTradingMode>)
}

const mockLatchQuery = (overrides: {
  authorized?: boolean
  isPending?: boolean
  isFetching?: boolean
  data?: LiveHaltStatusReadResult | undefined
  error?: unknown
  refetch?: () => void
}) => {
  vi.mocked(useLiveHaltStatus).mockReturnValue({
    authorized: overrides.authorized ?? true,
    isPending: overrides.isPending ?? false,
    isFetching: overrides.isFetching ?? false,
    data: overrides.data,
    error: overrides.error ?? null,
    refetch: overrides.refetch,
  } as unknown as ReturnType<typeof useLiveHaltStatus>)
}

describe('TradingSafetyBar', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(useNow).mockReturnValue(NOW)
    useLiveHaltFenceStore.getState().reset()
    useLiveTradingModeFenceStore.getState().reset()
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
    mockModeQuery({
      data: { mode: 'halted', updatedAt: '2026-12-20T14:00:00Z', readStartedAt: NOW, epoch: 0 },
    })
    mockLatchQuery({
      data: { report: makeSweepReport({ latched: false }), readStartedAt: NOW, epoch: 0 },
    })

    renderBar()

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

  it('shows enabled + latched independently, suppresses empty-sweep all-clear alongside sweep_error, and warns on confirmed protective cancels with open positions', () => {
    mockModeQuery({
      data: { mode: 'enabled', updatedAt: '2026-12-20T14:00:00Z', readStartedAt: NOW, epoch: 0 },
    })
    mockLatchQuery({
      data: {
        report: makeSweepReport({
          latched: true,
          latched_at: '2026-12-20T14:15:00Z',
          sweep_error: 'OperationalError',
          results: [],
          protection: {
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
          },
        }),
        readStartedAt: NOW,
        epoch: 0,
      },
    })

    renderBar()

    expect(screen.getByTestId('trading-mode-indicator')).toHaveAttribute('data-status', 'enabled')
    expect(screen.getByTestId('halt-latch-indicator')).toHaveAttribute('data-status', 'latched')

    fireEvent.click(screen.getByRole('button', { name: 'Details' }))
    expect(screen.getByText(/Latched at/)).toBeInTheDocument()
    expect(
      screen.queryByText('No working live orders reported in this sweep.')
    ).not.toBeInTheDocument()
    expect(
      screen.getByText('Last cancel sweep reported an error; venue cancellation may be incomplete.')
    ).toBeInTheDocument()
    expect(
      screen.getByText(
        'Protective orders were cancelled while positions remain open. Review open positions immediately.'
      )
    ).toBeInTheDocument()
    expect(screen.queryByText('OperationalError')).not.toBeInTheDocument()
    expect(screen.queryByText('owner-id')).not.toBeInTheDocument()
  })

  it('shows working cancel counts, clean empty sweep when no sweep_error, and unconfirmed protection note', () => {
    mockModeQuery({
      data: {
        mode: 'reduce_only',
        updatedAt: '2026-12-20T14:00:00Z',
        readStartedAt: NOW,
        epoch: 0,
      },
    })
    mockLatchQuery({
      data: {
        report: makeSweepReport({
          latched: true,
          latched_at: null,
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
          protection: { protective_cancels_state: 'pending' },
        }),
        readStartedAt: NOW,
        epoch: 0,
      },
    })

    const { rerenderBar } = renderBar()

    fireEvent.click(screen.getByRole('button', { name: 'Details' }))
    expect(screen.getByText('Working live orders: 1 pending · 1 failed')).toBeInTheDocument()
    expect(
      screen.getByText('Protective-order cancellation status is not yet confirmed.')
    ).toBeInTheDocument()
    expect(screen.queryByText(/Latched at/)).not.toBeInTheDocument()

    mockLatchQuery({
      data: {
        report: makeSweepReport({ latched: true, latched_at: null, results: [] }),
        readStartedAt: NOW,
        epoch: 0,
      },
    })
    rerenderBar()
    expect(screen.getByText('No working live orders reported in this sweep.')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('demotes pre-fence latch snapshots immediately to unknown when the halt fence advances', () => {
    mockModeQuery({
      data: { mode: 'halted', updatedAt: '2026-12-20T14:00:00Z', readStartedAt: NOW, epoch: 0 },
    })
    mockLatchQuery({
      isFetching: true,
      data: { report: makeSweepReport({ latched: false }), readStartedAt: NOW, epoch: 0 },
    })
    useLiveHaltFenceStore.getState().advance(false)

    const { rerenderBar } = renderBar()

    expect(screen.getByTestId('halt-latch-indicator')).toHaveAttribute('data-status', 'unknown')
    expect(screen.getByTestId('halt-latch-indicator')).toHaveTextContent('Checking...')

    mockLatchQuery({
      isFetching: false,
      data: { report: makeSweepReport({ latched: false }), readStartedAt: NOW, epoch: 0 },
    })
    rerenderBar()

    expect(screen.getByTestId('halt-latch-indicator')).toHaveAttribute('data-status', 'unknown')
    expect(screen.getByTestId('halt-latch-indicator')).toHaveTextContent('Stale')
  })

  it('shows unknown independently for restricted, failed, missing, and loading states', () => {
    mockModeQuery({
      authorized: true,
      data: { mode: 'halted', updatedAt: '2026-12-20T14:00:00Z', readStartedAt: NOW, epoch: 0 },
    })
    mockLatchQuery({ authorized: false, data: undefined })

    const { rerenderBar } = renderBar()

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
      data: { report: makeSweepReport({ latched: false }), readStartedAt: NOW, epoch: 0 },
    })
    rerenderBar()

    expect(screen.getByTestId('trading-mode-indicator')).toHaveAttribute('data-status', 'unknown')
    expect(screen.getByTestId('trading-mode-indicator')).toHaveTextContent('Restricted')
    expect(screen.getByTestId('halt-latch-indicator')).toHaveAttribute('data-status', 'released')
    expect(screen.getByTestId('trading-safety-freshness')).toBeInTheDocument()

    mockModeQuery({ authorized: true, isPending: true, isFetching: true, data: undefined })
    mockLatchQuery({ authorized: true, data: undefined, error: new Error('timeout') })
    rerenderBar()

    expect(screen.getByTestId('trading-mode-indicator')).toHaveTextContent('Checking...')
    expect(screen.getByTestId('halt-latch-indicator')).toHaveTextContent('Read failed')
    expect(screen.queryByTestId('trading-safety-freshness')).not.toBeInTheDocument()
  })

  it('demotes responses whose read-start time is 95s old to unknown (stale)', () => {
    const started95sAgo = NOW - 95_000

    mockModeQuery({
      data: {
        mode: 'enabled',
        updatedAt: '2026-12-20T14:00:00Z',
        readStartedAt: started95sAgo,
        epoch: 0,
      },
    })
    mockLatchQuery({
      data: { report: makeSweepReport({ latched: false }), readStartedAt: 0, epoch: 0 },
    })

    renderBar()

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
    mockModeQuery({
      data: { mode: 'halted', updatedAt: '2026-12-20T14:00:00Z', readStartedAt: NOW, epoch: 0 },
    })
    mockLatchQuery({
      data: { report: makeSweepReport({ latched: false }), readStartedAt: NOW, epoch: 0 },
    })

    renderBar()

    expect(screen.getByTestId('trading-mode-indicator').className.split(/\s+/)).not.toContain(
      'hidden'
    )
    expect(screen.getByTestId('halt-latch-indicator').className.split(/\s+/)).not.toContain(
      'hidden'
    )

    const showBtn = screen.getByRole('button', { name: 'Details' })

    fireEvent.click(showBtn)
    const hideBtn = screen.getByRole('button', { name: 'Hide details' })

    expect(screen.getByTestId('trading-safety-details')).toBeInTheDocument()
    fireEvent.click(hideBtn)
    expect(screen.queryByTestId('trading-safety-details')).not.toBeInTheDocument()
  })

  it('exposes the Stop live trading action in the header for an authorised active human and wires fenced status refresh', async () => {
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
    mockModeQuery({
      data: { mode: 'enabled', updatedAt: '2026-12-20T14:00:00Z', readStartedAt: NOW, epoch: 0 },
    })
    mockLatchQuery({
      data: { report: makeSweepReport({ latched: false }), readStartedAt: NOW, epoch: 0 },
    })

    renderBar()

    fireEvent.click(screen.getByTestId('stop-live-trading-button'))
    fireEvent.click(screen.getByTestId('confirm-stop-live-trading'))

    const refreshBtn = await screen.findByRole('button', { name: 'Refresh halt status' })

    expect(useLiveHaltFenceStore.getState().epoch).toBe(0)
    fireEvent.click(refreshBtn)
    expect(useLiveHaltFenceStore.getState().epoch).toBe(1)
    expect(useLiveHaltFenceStore.getState().queryEpoch).toBe(1)
  })

  describe('with an administrator while a stop is set', () => {
    const refetch = vi.fn()

    const mockLatched = () => {
      mockLatchQuery({
        data: { report: makeSweepReport({ latched: true }), readStartedAt: NOW, epoch: 0 },
        refetch,
      })
    }

    beforeEach(() => {
      vi.mocked(useReleaseLiveStop).mockReturnValue({
        mutateAsync: vi.fn().mockResolvedValue(makeSweepReport({ latched: false }).state),
      } as unknown as ReturnType<typeof useReleaseLiveStop>)
      vi.mocked(useUsers).mockReturnValue({ data: undefined } as unknown as ReturnType<
        typeof useUsers
      >)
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
      mockModeQuery({
        data: { mode: 'halted', updatedAt: '2026-12-20T14:00:00Z', readStartedAt: NOW, epoch: 0 },
      })
      mockLatched()
    })

    it('offers the release next to the stop button and reads the stop again for it', () => {
      const { rerenderBar } = renderBar()

      expect(screen.getByTestId('stop-live-trading-button')).toBeInTheDocument()
      expect(refetch).not.toHaveBeenCalled()

      fireEvent.click(screen.getByTestId('release-live-stop-button'))
      expect(refetch).toHaveBeenCalledTimes(1)
      expect(useLiveHaltFenceStore.getState().epoch).toBe(0)
      expect(screen.getByTestId('release-live-review')).toHaveTextContent('operator stop')
      expect(screen.getByTestId('release-live-mode')).toHaveTextContent('Halted')

      mockLatchQuery({ error: new Error('read failed') })
      rerenderBar()
      expect(screen.getByTestId('release-live-not-shown')).toHaveTextContent('Read failed')
      fireEvent.click(screen.getByRole('button', { name: 'Refresh halt status' }))
      expect(useLiveHaltFenceStore.getState().queryEpoch).toBe(1)
    })

    it('gives the focus to the state of the stop after a release', async () => {
      const { rerenderBar } = renderBar()

      fireEvent.click(screen.getByTestId('release-live-stop-button'))
      fireEvent.change(screen.getByLabelText('Reason for the release'), {
        target: { value: 'Spread is normal again' },
      })
      fireEvent.click(screen.getByRole('checkbox'))
      fireEvent.click(screen.getByTestId('confirm-release-live-stop'))
      mockLatchQuery({
        data: { report: makeSweepReport({ latched: false }), readStartedAt: NOW, epoch: 0 },
      })
      rerenderBar()

      const result = await screen.findByTestId('release-live-result')

      fireEvent.click(within(result).getByRole('button', { name: 'Close' }))
      expect(screen.getByTestId('halt-latch-indicator')).toHaveFocus()
    })
  })
})
