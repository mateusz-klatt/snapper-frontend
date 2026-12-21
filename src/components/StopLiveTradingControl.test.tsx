import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { StopLiveTradingControl } from './StopLiveTradingControl'
import { useStopLiveTrading } from '../hooks/queries/live-safety'
import { APIError } from '../lib/api/error'
import { OfflineLiveStopError } from '../lib/api/live-safety'
import type { HaltLatchDisplayState } from '../lib/liveSafetyTruth'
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

const NOW = Date.parse('2026-12-20T14:30:00.000Z')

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
    protection: Partial<LiveHaltSweepReport['protection']>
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
      protective_cancels_state: 'known',
      cancelled_protective_orders: [],
      open_positions: [],
      ...overrides.protection,
    },
  }
}

const makeReleasedLatch = (): HaltLatchDisplayState => ({
  status: 'released',
  unknownReason: null,
  fetchedAt: NOW,
  report: makeSweepReport({ latched: false }),
})

const makeLatchedLatch = (report: LiveHaltSweepReport): HaltLatchDisplayState => ({
  status: 'latched',
  unknownReason: null,
  fetchedAt: NOW,
  report,
})

const makeUnknownLatch = (
  unknownReason: 'restricted' | 'loading' | 'failed' | 'missing' | 'stale' = 'loading'
): HaltLatchDisplayState => ({
  status: 'unknown',
  unknownReason,
  fetchedAt: null,
  report: null,
})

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
        <StopLiveTradingControl latch={makeReleasedLatch()} onRefreshStatus={onRefreshStatus} />
      )

      expect(screen.queryByTestId('stop-live-trading-button')).not.toBeInTheDocument()
      unmount()
    }
  })

  it('renders a mobile-accessible labelled stop button and cancels cleanly without sending a POST', () => {
    render(<StopLiveTradingControl latch={makeReleasedLatch()} onRefreshStatus={onRefreshStatus} />)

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
    render(<StopLiveTradingControl latch={makeReleasedLatch()} onRefreshStatus={onRefreshStatus} />)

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

  it('prevents duplicate POSTs, keeps native dialog visible across Escape/cancel while pending, updates live status on Refresh, and closes/reopens cleanly', async () => {
    let resolveStop!: (report: LiveHaltSweepReport) => void
    const pending = new Promise<LiveHaltSweepReport>(resolve => {
      resolveStop = resolve
    })

    mutateAsync.mockReturnValueOnce(pending)

    const { rerender } = render(
      <StopLiveTradingControl latch={makeReleasedLatch()} onRefreshStatus={onRefreshStatus} />
    )

    fireEvent.click(screen.getByTestId('stop-live-trading-button'))
    const form = screen.getByTestId('stop-live-trading-form')
    const dialog = document.querySelector('dialog')

    expect(dialog).toHaveAttribute('open')
    expect(document.body.style.overflow).toBe('hidden')

    fireEvent.submit(form)
    fireEvent.submit(form)
    expect(mutateAsync).toHaveBeenCalledTimes(1)
    expect(mutateAsync).toHaveBeenCalledWith('Manual operator stop')

    expect(screen.getByTestId('confirm-stop-live-trading')).toBeDisabled()
    expect(screen.getByTestId('confirm-stop-live-trading')).toHaveTextContent(
      'Stopping live trading...'
    )
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled()

    const escEvent = new KeyboardEvent('keydown', {
      key: 'Escape',
      bubbles: true,
      cancelable: true,
    })

    document.dispatchEvent(escEvent)
    expect(escEvent.defaultPrevented).toBe(true)
    const cancelEvent = new Event('cancel', { bubbles: false, cancelable: true })

    dialog?.dispatchEvent(cancelEvent)
    expect(cancelEvent.defaultPrevented).toBe(true)
    expect(dialog).toHaveAttribute('open')
    expect(screen.getByTestId('stop-live-trading-form')).toBeInTheDocument()

    await act(async () => {
      resolveStop(makeSweepReport({ latched: true, already_latched: false, results: [] }))
      await pending
    })

    rerender(
      <StopLiveTradingControl
        latch={makeUnknownLatch('loading')}
        onRefreshStatus={onRefreshStatus}
      />
    )

    await waitFor(() => {
      expect(screen.getByTestId('stop-live-trading-result')).toBeInTheDocument()
    })
    expect(screen.getByTestId('stop-live-status')).toHaveAttribute('data-status', 'unknown')
    expect(screen.getByTestId('stop-live-status')).toHaveTextContent(
      'Durable halt status is unknown'
    )
    expect(screen.getByTestId('stop-live-status')).toHaveTextContent('Checking...')
    expect(screen.getByTestId('stop-result-latch-status')).toHaveTextContent(
      'Durable halt latch is active'
    )
    expect(
      within(screen.getByTestId('stop-post-receipt')).getByText(
        'No working live orders reported in this sweep.'
      )
    ).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Refresh halt status' }))
    expect(onRefreshStatus).toHaveBeenCalledTimes(1)

    rerender(
      <StopLiveTradingControl
        latch={makeLatchedLatch(makeSweepReport({ latched: true, results: [] }))}
        onRefreshStatus={onRefreshStatus}
      />
    )
    expect(screen.getByTestId('stop-live-status')).toHaveAttribute('data-status', 'latched')
    expect(
      within(screen.getByTestId('stop-live-status')).getByText(
        'No working live orders reported in this sweep.'
      )
    ).toBeInTheDocument()

    rerender(
      <StopLiveTradingControl latch={makeReleasedLatch()} onRefreshStatus={onRefreshStatus} />
    )
    expect(screen.getByTestId('stop-live-status')).toHaveAttribute('data-status', 'released')
    expect(screen.getByTestId('stop-live-status')).toHaveTextContent(
      'Durable halt latch is released'
    )
    expect(screen.getByTestId('stop-result-latch-status')).toHaveTextContent(
      'Durable halt latch is active'
    )

    rerender(
      <StopLiveTradingControl
        latch={makeUnknownLatch('failed')}
        onRefreshStatus={onRefreshStatus}
      />
    )
    expect(screen.getByTestId('stop-live-status')).toHaveAttribute('data-status', 'unknown')
    expect(screen.getByTestId('stop-live-status')).toHaveTextContent('Read failed')

    fireEvent.click(
      within(screen.getByTestId('stop-live-trading-result')).getByRole('button', { name: 'Close' })
    )
    expect(screen.queryByTestId('stop-live-trading-result')).not.toBeInTheDocument()
    expect(document.body.style.overflow).toBe('unset')

    fireEvent.click(screen.getByTestId('stop-live-trading-button'))
    expect(screen.getByTestId('stop-live-trading-form')).toBeInTheDocument()
    expect(document.querySelector('dialog')).toHaveAttribute('open')
  })

  it('suppresses empty-sweep all-clear alongside sweep_error, warns on confirmed protective cancels with open positions, and shows live working orders without leaking sensitive fields', async () => {
    const receiptWithErrorAndProtection = makeSweepReport({
      latched: true,
      already_latched: true,
      sweep_error: 'InternalDatabaseError: secret-dsn',
      results: [],
      protection: {
        protective_cancels_state: 'known',
        cancelled_protective_orders: [
          {
            wallet_public_id: 'w-1',
            exchange: 'kraken',
            instrument: 'BTC-EUR',
            client_order_id: 'secret-protective-cid',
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
    })
    const liveWithOrdersAndPendingProtection = makeSweepReport({
      latched: true,
      sweep_error: null,
      protection: { protective_cancels_state: 'pending' },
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

    mutateAsync.mockResolvedValueOnce(receiptWithErrorAndProtection)

    const { rerender } = render(
      <StopLiveTradingControl
        latch={makeLatchedLatch(liveWithOrdersAndPendingProtection)}
        onRefreshStatus={onRefreshStatus}
      />
    )

    fireEvent.click(screen.getByTestId('stop-live-trading-button'))
    fireEvent.change(screen.getByLabelText('Stop reason'), {
      target: { value: 'Spread spike on Kraken' },
    })
    fireEvent.click(screen.getByTestId('confirm-stop-live-trading'))

    await waitFor(() => {
      expect(screen.getByTestId('stop-live-trading-result')).toBeInTheDocument()
    })

    expect(mutateAsync).toHaveBeenCalledWith('Spread spike on Kraken')

    const receiptSection = screen.getByTestId('stop-post-receipt')

    expect(
      within(receiptSection).getByText(
        'Live trading was already latched; the cancel sweep was re-run for remaining working orders.'
      )
    ).toBeInTheDocument()
    expect(within(receiptSection).getByTestId('stop-result-sweep-error')).toHaveTextContent(
      'Last cancel sweep reported an error; venue cancellation may be incomplete.'
    )
    expect(
      within(receiptSection).queryByText('No working live orders reported in this sweep.')
    ).not.toBeInTheDocument()
    expect(
      within(receiptSection).getByText(
        'Protective orders were cancelled while positions remain open. Review open positions immediately.'
      )
    ).toBeInTheDocument()

    const liveSection = screen.getByTestId('stop-live-status')

    expect(
      within(liveSection).getByText(
        'A latched state blocks new live entries, but does not by itself prove that every open venue order has been cancelled.'
      )
    ).toBeInTheDocument()
    expect(
      within(liveSection).getByText('Working live orders: 1 pending · 1 failed')
    ).toBeInTheDocument()
    expect(within(liveSection).getByText('kraken · BTC-EUR')).toBeInTheDocument()
    expect(within(liveSection).getByText('Cancel requested · attempt 2')).toBeInTheDocument()
    expect(within(liveSection).getByText('kraken · ETH-EUR')).toBeInTheDocument()
    expect(within(liveSection).getByText('Cancel not requested')).toBeInTheDocument()
    expect(
      within(liveSection).getByText('Protective-order cancellation status is not yet confirmed.')
    ).toBeInTheDocument()

    rerender(
      <StopLiveTradingControl
        latch={makeLatchedLatch(
          makeSweepReport({
            latched: true,
            sweep_error: 'venue timeout',
            results: [],
            protection: { protective_cancels_state: 'known' },
          })
        )}
        onRefreshStatus={onRefreshStatus}
      />
    )
    expect(
      within(screen.getByTestId('stop-live-status')).getByTestId('stop-live-sweep-error')
    ).toBeInTheDocument()
    expect(
      within(screen.getByTestId('stop-live-status')).queryByText(
        'No working live orders reported in this sweep.'
      )
    ).not.toBeInTheDocument()

    expect(screen.queryByText(/sensitive-actor-id/)).not.toBeInTheDocument()
    expect(screen.queryByText(/secret-dsn/)).not.toBeInTheDocument()
    expect(screen.queryByText(/secret-client-order-id/)).not.toBeInTheDocument()
    expect(screen.queryByText(/secret-protective-cid/)).not.toBeInTheDocument()
    expect(screen.queryByText(/raw-exchange-error-payload/)).not.toBeInTheDocument()
  })

  it('renders defensive non-latched heading when server response reports latched=false', async () => {
    mutateAsync.mockResolvedValueOnce(
      makeSweepReport({ latched: false, already_latched: false, results: [] })
    )

    render(<StopLiveTradingControl latch={makeReleasedLatch()} onRefreshStatus={onRefreshStatus} />)

    fireEvent.click(screen.getByTestId('stop-live-trading-button'))
    fireEvent.click(screen.getByTestId('confirm-stop-live-trading'))

    await waitFor(() => {
      expect(screen.getByTestId('stop-result-latch-status')).toHaveTextContent(
        'Durable halt latch is not active'
      )
    })
  })

  it('handles offline refusal, unknown outcome with live status, 403 denied, and 422 invalid reason explicitly', async () => {
    mutateAsync
      .mockRejectedValueOnce(new OfflineLiveStopError())
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockRejectedValueOnce(new APIError('Forbidden', 403, 'Forbidden'))
      .mockRejectedValueOnce(new APIError('Invalid reason', 422, 'Unprocessable Entity'))

    render(
      <StopLiveTradingControl
        latch={makeUnknownLatch('loading')}
        onRefreshStatus={onRefreshStatus}
      />
    )

    fireEvent.click(screen.getByTestId('stop-live-trading-button'))
    fireEvent.click(screen.getByTestId('confirm-stop-live-trading'))

    await waitFor(() => {
      expect(screen.getByTestId('stop-live-trading-error')).toHaveAttribute(
        'data-error-kind',
        'offline'
      )
    })
    expect(screen.getByTestId('stop-live-trading-error')).toHaveTextContent(
      'You appear to be offline — no stop request was sent. Reconnect and confirm again to stop live trading.'
    )
    expect(screen.queryByRole('button', { name: 'Refresh halt status' })).not.toBeInTheDocument()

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
