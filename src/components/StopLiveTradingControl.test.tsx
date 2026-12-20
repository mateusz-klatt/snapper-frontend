import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { StopLiveTradingControl } from './StopLiveTradingControl'
import { useStopLiveTrading } from '../hooks/queries/live-safety'
import { APIError } from '../lib/api/error'
import { useAuth } from '../stores/auth'
import { makeUserProfile } from '../test/factories'
import { ROLE_PERMISSIONS } from '../types/permissions.generated'
import type { LiveHaltSweepReport, UserProfile } from '../types/api'

vi.mock('../hooks/queries/live-safety', () => ({
  useStopLiveTrading: vi.fn(),
}))

vi.mock('../stores/auth', () => ({
  useAuth: vi.fn(),
}))

const makeAdmin = (overrides: Partial<UserProfile> = {}): UserProfile =>
  makeUserProfile({
    username: 'owner',
    role: 'admin',
    is_active: true,
    delegate_public_id: null,
    effective_permissions: [...ROLE_PERMISSIONS.admin],
    ...overrides,
  })

const makeSweepReport = (
  overrides: Partial<{
    latched: boolean
    already_latched: boolean
    sweep_error: string | null
    results: LiveHaltSweepReport['results']
    protective_cancels_state: 'pending' | 'known' | 'unknown'
  }> = {}
): LiveHaltSweepReport => {
  const latched = overrides.latched ?? true

  return {
    state: {
      latched,
      episode_id: latched ? 'ep-721' : null,
      reason: 'Manual operator stop',
      actor_kind: 'owner',
      actor: 'sensitive-actor-id',
      latched_at: latched ? '2026-12-20T14:30:00Z' : null,
      changed_at: '2026-12-20T14:30:00Z',
    },
    already_latched: overrides.already_latched ?? false,
    results: overrides.results ?? [],
    sweep_error: overrides.sweep_error ?? null,
    protection: {
      protective_cancels_state: overrides.protective_cancels_state ?? 'known',
      cancelled_protective_orders: [],
      open_positions: [],
    },
  }
}

describe('StopLiveTradingControl', () => {
  const mutateAsync = vi.fn<(reason: string) => Promise<LiveHaltSweepReport>>()
  const onRefreshStatus = vi.fn()

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(useStopLiveTrading).mockReturnValue({
      mutateAsync,
    } as unknown as ReturnType<typeof useStopLiveTrading>)
    vi.mocked(useAuth).mockReturnValue({
      isAuthenticated: true,
      user: makeAdmin(),
    } as unknown as ReturnType<typeof useAuth>)
  })

  it('hides the stop action for denied, inactive, delegated, and unauthenticated actors', () => {
    const deniedCases: Array<{ isAuthenticated: boolean; user: UserProfile | null }> = [
      { isAuthenticated: false, user: makeAdmin() },
      { isAuthenticated: true, user: null },
      {
        isAuthenticated: true,
        user: makeUserProfile({
          username: 'operator',
          role: 'operator',
          effective_permissions: [...ROLE_PERMISSIONS.operator],
        }),
      },
      {
        isAuthenticated: true,
        user: makeUserProfile({
          username: 'auditor',
          role: 'auditor',
          effective_permissions: [...ROLE_PERMISSIONS.auditor],
        }),
      },
      { isAuthenticated: true, user: makeAdmin({ is_active: false }) },
      { isAuthenticated: true, user: makeAdmin({ delegate_public_id: 'del-1' }) },
      { isAuthenticated: true, user: makeAdmin({ role: 'ai_delegate' }) },
    ]

    for (const actor of deniedCases) {
      vi.mocked(useAuth).mockReturnValue(actor as unknown as ReturnType<typeof useAuth>)
      const { unmount } = render(
        <StopLiveTradingControl latchStatus='released' onRefreshStatus={onRefreshStatus} />
      )

      expect(screen.queryByTestId('stop-live-trading-button')).not.toBeInTheDocument()
      unmount()
    }
  })

  it('renders a mobile-accessible labelled stop button and cancels cleanly without sending a POST', () => {
    render(<StopLiveTradingControl latchStatus='released' onRefreshStatus={onRefreshStatus} />)

    const button = screen.getByTestId('stop-live-trading-button')

    expect(button).toHaveTextContent('Stop live trading')
    expect(button.className.split(/\s+/)).not.toContain('hidden')
    expect(button.className).toContain('min-h-9')

    fireEvent.click(button)
    expect(screen.getByText('Account-wide emergency stop')).toBeInTheDocument()
    expect(
      screen.getByText(
        'This sets the durable halt latch for the entire account, not only the selected wallet or strategy.'
      )
    ).toBeInTheDocument()
    expect(
      screen.getByText(
        'New live entries are blocked immediately, while existing working venue orders are swept into cancel requests. Open positions are not flattened and global live trading mode is not changed.'
      )
    ).toBeInTheDocument()
    expect(screen.queryByText(/reset/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/enable live/i)).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByTestId('stop-live-trading-form')).not.toBeInTheDocument()
    expect(mutateAsync).not.toHaveBeenCalled()
  })

  it('validates non-empty and max-length stop reasons before allowing submission', () => {
    render(<StopLiveTradingControl latchStatus='released' onRefreshStatus={onRefreshStatus} />)

    fireEvent.click(screen.getByTestId('stop-live-trading-button'))
    const input = screen.getByLabelText('Stop reason')
    const confirmBtn = screen.getByTestId('confirm-stop-live-trading')
    const form = screen.getByTestId('stop-live-trading-form')

    fireEvent.change(input, { target: { value: '   ' } })
    expect(confirmBtn).toBeDisabled()
    expect(screen.getByText('Enter a non-empty stop reason.')).toBeInTheDocument()
    fireEvent.submit(form)
    expect(mutateAsync).not.toHaveBeenCalled()

    fireEvent.change(input, { target: { value: 'a'.repeat(257) } })
    expect(confirmBtn).toBeDisabled()
    expect(screen.getByText('Reason must be at most 256 characters.')).toBeInTheDocument()
    fireEvent.submit(form)
    expect(mutateAsync).not.toHaveBeenCalled()
  })

  it('prevents duplicate POSTs while pending and blocks closing mid-flight', async () => {
    let resolveStop!: (report: LiveHaltSweepReport) => void
    const pending = new Promise<LiveHaltSweepReport>(resolve => {
      resolveStop = resolve
    })

    mutateAsync.mockReturnValueOnce(pending)

    render(<StopLiveTradingControl latchStatus='released' onRefreshStatus={onRefreshStatus} />)

    fireEvent.click(screen.getByTestId('stop-live-trading-button'))
    const form = screen.getByTestId('stop-live-trading-form')

    fireEvent.submit(form)
    fireEvent.submit(form)
    expect(mutateAsync).toHaveBeenCalledTimes(1)
    expect(mutateAsync).toHaveBeenCalledWith('Manual operator stop')

    expect(screen.getByTestId('confirm-stop-live-trading')).toBeDisabled()
    expect(screen.getByTestId('confirm-stop-live-trading')).toHaveTextContent(
      'Stopping live trading...'
    )
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled()

    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.getByTestId('stop-live-trading-form')).toBeInTheDocument()

    await act(async () => {
      resolveStop(makeSweepReport({ latched: true, already_latched: false, results: [] }))
      await pending
    })

    await waitFor(() => {
      expect(screen.getByTestId('stop-live-trading-result')).toBeInTheDocument()
    })
    expect(screen.getByTestId('stop-result-latch-status')).toHaveTextContent(
      'Durable halt latch is active'
    )
    expect(screen.getByText('No working live orders reported in this sweep.')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Refresh halt status' }))
    expect(onRefreshStatus).toHaveBeenCalledTimes(1)

    fireEvent.click(
      within(screen.getByTestId('stop-live-trading-result')).getByRole('button', { name: 'Close' })
    )
    expect(screen.queryByTestId('stop-live-trading-result')).not.toBeInTheDocument()
  })

  it('shows already-latched state, partial/failed cancel sweep, sweep error, and unconfirmed protection without leaking sensitive fields', async () => {
    mutateAsync.mockResolvedValueOnce(
      makeSweepReport({
        latched: true,
        already_latched: true,
        sweep_error: 'InternalDatabaseError: secret-dsn',
        protective_cancels_state: 'pending',
        results: [
          {
            target_command_public_id: 'secret-target-uuid',
            client_order_id: 'secret-client-order-id',
            exchange: 'kraken',
            instrument: 'BTC-EUR',
            target_status: 'open',
            cancel_command_public_id: 'c-1',
            cancel_status: 'created',
            cancel_error: null,
            attempt: 2,
            outcome: 'requested',
          },
          {
            target_command_public_id: 'secret-target-uuid-2',
            client_order_id: 'secret-client-order-id-2',
            exchange: 'kraken',
            instrument: 'ETH-EUR',
            target_status: 'open',
            cancel_command_public_id: null,
            cancel_status: null,
            cancel_error: 'raw-exchange-error-payload',
            attempt: 0,
            outcome: 'unrequested',
          },
        ],
      })
    )

    render(<StopLiveTradingControl latchStatus='latched' onRefreshStatus={onRefreshStatus} />)

    fireEvent.click(screen.getByTestId('stop-live-trading-button'))
    fireEvent.change(screen.getByLabelText('Stop reason'), {
      target: { value: 'Spread spike on Kraken' },
    })
    fireEvent.click(screen.getByTestId('confirm-stop-live-trading'))

    await waitFor(() => {
      expect(screen.getByTestId('stop-live-trading-result')).toBeInTheDocument()
    })

    expect(mutateAsync).toHaveBeenCalledWith('Spread spike on Kraken')
    expect(
      screen.getByText(
        'Live trading was already latched; the cancel sweep was re-run for remaining working orders.'
      )
    ).toBeInTheDocument()
    expect(
      screen.getByText(
        'A latched state blocks new live entries, but does not by itself prove that every open venue order has been cancelled.'
      )
    ).toBeInTheDocument()
    expect(screen.getByTestId('stop-result-sweep-error')).toHaveTextContent(
      'Last cancel sweep reported an error; venue cancellation may be incomplete.'
    )
    expect(screen.getByText('Working live orders: 1 pending · 1 failed')).toBeInTheDocument()
    expect(screen.getByText('kraken · BTC-EUR')).toBeInTheDocument()
    expect(screen.getByText('Cancel requested · attempt 2')).toBeInTheDocument()
    expect(screen.getByText('kraken · ETH-EUR')).toBeInTheDocument()
    expect(screen.getByText('Cancel not requested')).toBeInTheDocument()
    expect(
      screen.getByText('Protective-order cancellation status is not yet confirmed.')
    ).toBeInTheDocument()

    expect(screen.queryByText(/sensitive-actor-id/)).not.toBeInTheDocument()
    expect(screen.queryByText(/secret-dsn/)).not.toBeInTheDocument()
    expect(screen.queryByText(/secret-client-order-id/)).not.toBeInTheDocument()
    expect(screen.queryByText(/raw-exchange-error-payload/)).not.toBeInTheDocument()
  })

  it('renders defensive non-latched heading when server response reports latched=false', async () => {
    mutateAsync.mockResolvedValueOnce(
      makeSweepReport({ latched: false, already_latched: false, results: [] })
    )

    render(<StopLiveTradingControl latchStatus='released' onRefreshStatus={onRefreshStatus} />)

    fireEvent.click(screen.getByTestId('stop-live-trading-button'))
    fireEvent.click(screen.getByTestId('confirm-stop-live-trading'))

    await waitFor(() => {
      expect(screen.getByTestId('stop-result-latch-status')).toHaveTextContent(
        'Durable halt latch is not active'
      )
    })
  })

  it('treats ambiguous network failure as unknown outcome until confirmed and handles 403/422 explicitly', async () => {
    mutateAsync
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockRejectedValueOnce(new APIError('Forbidden', 403, 'Forbidden'))
      .mockRejectedValueOnce(new APIError('Invalid reason', 422, 'Unprocessable Entity'))

    render(<StopLiveTradingControl latchStatus='unknown' onRefreshStatus={onRefreshStatus} />)

    fireEvent.click(screen.getByTestId('stop-live-trading-button'))
    fireEvent.click(screen.getByTestId('confirm-stop-live-trading'))

    await waitFor(() => {
      expect(screen.getByTestId('stop-live-trading-error')).toHaveAttribute(
        'data-error-kind',
        'unknown_outcome'
      )
    })
    expect(screen.getByTestId('stop-live-trading-error')).toHaveTextContent(
      'Stop outcome is unknown because no confirmation was received. Refresh the durable halt status before assuming live trading is stopped.'
    )
    expect(screen.getByText('Current halt latch: Unknown')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Refresh halt status' }))
    expect(onRefreshStatus).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByTestId('confirm-stop-live-trading'))
    await waitFor(() => {
      expect(screen.getByTestId('stop-live-trading-error')).toHaveAttribute(
        'data-error-kind',
        'denied'
      )
    })
    expect(screen.getByTestId('stop-live-trading-error')).toHaveTextContent('Permission denied.')

    fireEvent.click(screen.getByTestId('confirm-stop-live-trading'))
    await waitFor(() => {
      expect(screen.getByTestId('stop-live-trading-error')).toHaveAttribute(
        'data-error-kind',
        'invalid_reason'
      )
    })
    expect(screen.getByTestId('stop-live-trading-error')).toHaveTextContent(
      'The stop reason was rejected.'
    )
  })
})
