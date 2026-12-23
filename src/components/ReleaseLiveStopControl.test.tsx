import { createRef } from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { ReleaseLiveStopControl } from './ReleaseLiveStopControl'
import { useReleaseLiveStop } from '../hooks/queries/live-safety'
import { useUsers } from '../hooks/queries/users'
import { OfflineLiveStopError, type LiveStopRelease } from '../lib/api/live-safety'
import { APIError } from '../lib/api/error'
import { formatDateTime, formatTime } from '../lib/dateFormat'
import type { HaltLatchDisplayState, TradingModeDisplayState } from '../lib/liveSafetyTruth'
import { useAppStore } from '../stores/app'
import { useAuth } from '../stores/auth'
import { makeUserProfile } from '../test/factories'
import type { LiveHaltState, LiveHaltSweepReport, UserProfile } from '../types/api'
import { ROLE_PERMISSIONS } from '../types/permissions.generated'

vi.mock('../hooks/queries/live-safety', () => ({
  useReleaseLiveStop: vi.fn(),
}))

vi.mock('../hooks/queries/users', () => ({
  useUsers: vi.fn(),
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

const makeReport = (
  state: Partial<LiveHaltState> = {},
  overrides: Partial<Pick<LiveHaltSweepReport, 'results' | 'sweep_error'>> & {
    readonly openPositions?: LiveHaltSweepReport['protection']['open_positions']
    readonly cancelsState?: LiveHaltSweepReport['protection']['protective_cancels_state']
  } = {}
): LiveHaltSweepReport => ({
  state: {
    latched: true,
    episode_id: 'ep-1',
    reason: 'Spread looked wrong',
    actor_kind: 'owner',
    actor: 'user-1',
    latched_at: '2026-12-20T14:20:00Z',
    changed_at: '2026-12-20T14:25:00Z',
    ...state,
  },
  already_latched: true,
  results: overrides.results ?? [],
  sweep_error: overrides.sweep_error ?? null,
  protection: {
    protective_cancels_state: overrides.cancelsState ?? 'known',
    cancelled_protective_orders: [],
    open_positions: overrides.openPositions === undefined ? [] : overrides.openPositions,
  },
})

const makeMode = (status: 'enabled' | 'reduce_only' | 'halted'): TradingModeDisplayState => ({
  status,
  unknownReason: null,
  fetchedAt: NOW,
  updatedAt: null,
})

const HALTED = makeMode('halted')

const UNKNOWN_MODE: TradingModeDisplayState = {
  status: 'unknown',
  unknownReason: 'loading',
  fetchedAt: null,
  updatedAt: null,
}

const latched = (
  report: LiveHaltSweepReport = makeReport(),
  fetchedAt = NOW
): HaltLatchDisplayState => ({
  status: 'latched',
  unknownReason: null,
  fetchedAt,
  report,
})

const makeOrder = (
  overrides: Partial<LiveHaltSweepReport['results'][number]> = {}
): LiveHaltSweepReport['results'][number] => ({
  target_command_public_id: 'order-1',
  client_order_id: 'cid-1',
  exchange: 'kraken',
  instrument: 'BTC-EUR',
  target_status: 'open',
  cancel_command_public_id: 'cancel-1',
  cancel_status: 'failed',
  cancel_error: 'raw answer of the exchange',
  attempt: 2,
  outcome: 'failed',
  ...overrides,
})

const BTC_POSITION = {
  wallet_public_id: 'w-1',
  instrument: 'BTC-EUR',
  side: 'long',
  quantity: 0.002,
} as const

const ETH_POSITION = {
  wallet_public_id: 'w-1',
  instrument: 'ETH-EUR',
  side: 'short',
  quantity: 0.5,
} as const

const RELEASED: HaltLatchDisplayState = {
  status: 'released',
  unknownReason: null,
  fetchedAt: NOW,
  report: makeReport({ latched: false, latched_at: null }),
}

const UNKNOWN: HaltLatchDisplayState = {
  status: 'unknown',
  unknownReason: 'loading',
  fetchedAt: null,
  report: null,
}

const refusal = (code: string) =>
  new APIError('Conflict', 409, 'Conflict', { error_code: code, message: 'internal text' })

describe('ReleaseLiveStopControl', () => {
  const mutateAsync = vi.fn<(release: LiveStopRelease) => Promise<LiveHaltState>>()
  const onRefreshStatus = vi.fn()
  const onReviewOpen = vi.fn()
  const returnFocusRef = createRef<HTMLParagraphElement>()

  const element = (latch: HaltLatchDisplayState, mode: TradingModeDisplayState = HALTED) => (
    <>
      <p ref={returnFocusRef} tabIndex={-1} data-testid='state-of-the-stop' />
      <ReleaseLiveStopControl
        mode={mode}
        latch={latch}
        onRefreshStatus={onRefreshStatus}
        onReviewOpen={onReviewOpen}
        returnFocusRef={returnFocusRef}
      />
    </>
  )

  const openDialog = (latch = latched(), mode = HALTED) => {
    const view = render(element(latch, mode))

    fireEvent.click(screen.getByTestId('release-live-stop-button'))

    return view
  }

  const writeReason = (reason: string) => {
    fireEvent.change(screen.getByLabelText('Reason for the release'), {
      target: { value: reason },
    })
  }

  const confirmBox = () =>
    screen.getByRole('checkbox', {
      name: 'I have checked this stop, its orders and the open positions.',
    })

  const sendButton = () => screen.getByTestId('confirm-release-live-stop')

  const release = async (view: ReturnType<typeof render>) => {
    mutateAsync.mockImplementationOnce(async () => {
      view.rerender(element(UNKNOWN))

      return makeReport({ latched: false }).state
    })
    writeReason('Spread is normal again')
    fireEvent.click(confirmBox())
    fireEvent.click(sendButton())
    await screen.findByTestId('release-live-result')
  }

  beforeEach(() => {
    vi.clearAllMocks()
    mutateAsync.mockReset()
    useAppStore.setState({ isTimeTraveling: false })
    vi.mocked(useReleaseLiveStop).mockReturnValue({
      mutateAsync,
    } as unknown as ReturnType<typeof useReleaseLiveStop>)
    vi.mocked(useUsers).mockReturnValue({
      data: { payload: [{ public_id: 'user-1', username: 'anna' }] },
    } as unknown as ReturnType<typeof useUsers>)
    vi.mocked(useAuth).mockReturnValue({
      isAuthenticated: true,
      user: makeAdmin(),
    } as unknown as ReturnType<typeof useAuth>)
  })

  it('is hidden from everybody who is not an active human administrator', () => {
    const actors: Array<{ isAuthenticated: boolean; user: UserProfile | null }> = [
      { isAuthenticated: false, user: makeAdmin() },
      { isAuthenticated: true, user: null },
      { isAuthenticated: true, user: makeAdmin({ is_active: false }) },
      { isAuthenticated: true, user: makeAdmin({ delegate_public_id: 'del-1' }) },
      { isAuthenticated: true, user: makeAdmin({ role: 'ai_delegate' }) },
      {
        isAuthenticated: true,
        user: makeAdmin({
          role: 'operator',
          effective_permissions: [...ROLE_PERMISSIONS.operator],
        }),
      },
    ]

    for (const actor of actors) {
      vi.mocked(useAuth).mockReturnValue(actor as unknown as ReturnType<typeof useAuth>)
      const { unmount } = render(element(latched()))

      expect(screen.queryByRole('button')).not.toBeInTheDocument()
      unmount()
    }
  })

  it('is hidden in time travel, because the web app sends no changes there', () => {
    useAppStore.setState({ isTimeTraveling: true })
    render(element(latched()))

    expect(screen.queryByRole('button')).not.toBeInTheDocument()

    act(() => useAppStore.setState({ isTimeTraveling: false }))
    expect(screen.getByTestId('release-live-stop-button')).toBeInTheDocument()
  })

  it('offers the button only while a stop is known to be set, also on phones', () => {
    const { rerender } = render(element(RELEASED))

    expect(screen.queryByTestId('release-live-stop-button')).not.toBeInTheDocument()

    rerender(element(UNKNOWN))
    expect(screen.queryByTestId('release-live-stop-button')).not.toBeInTheDocument()

    rerender(element(latched()))
    const button = screen.getByTestId('release-live-stop-button')

    expect(button).toHaveTextContent('Release the stop')
    expect(button.className.split(/\s+/)).not.toContain('hidden')
    expect(button.className).toContain('min-h-9')
  })

  it('shows since when the stop is set, who set it, why, its orders and the open positions', () => {
    openDialog(
      latched(
        makeReport(
          {},
          {
            results: [makeOrder()],
            openPositions: [BTC_POSITION, ETH_POSITION],
          }
        )
      )
    )
    const review = screen.getByTestId('release-live-review')

    expect(review).toHaveTextContent(
      `Set at${formatDateTime(new Date('2026-12-20T14:20:00Z'), 'en')}`
    )
    expect(review).toHaveTextContent('Set byanna')
    expect(review).toHaveTextContent('Stop reasonSpread looked wrong')
    expect(useUsers).toHaveBeenCalledWith(true)
    expect(
      within(screen.getByTestId('release-live-orders')).getByRole('listitem')
    ).toHaveTextContent('kraken · BTC-EURCancel failed · attempt 2')
    expect(review).not.toHaveTextContent('raw answer of the exchange')
    const positions = within(screen.getByTestId('release-live-positions')).getAllByRole('listitem')

    expect(positions.map(position => position.textContent)).toEqual([
      'BTC-EUR+0.002',
      'ETH-EUR-0.5',
    ])
  })

  it('reads the stop again when it opens and says when the shown state was read', () => {
    const { rerender } = render(element(latched()))

    expect(onReviewOpen).not.toHaveBeenCalled()

    fireEvent.click(screen.getByTestId('release-live-stop-button'))
    expect(onReviewOpen).toHaveBeenCalledTimes(1)
    expect(onRefreshStatus).not.toHaveBeenCalled()
    expect(screen.getByTestId('release-live-review')).toHaveTextContent(
      `Checked ${formatTime(new Date(NOW), 'en')}`
    )

    const later = NOW + 60_000

    rerender(element(latched(makeReport(), later)))
    expect(screen.getByTestId('release-live-review')).toHaveTextContent(
      `Checked ${formatTime(new Date(later), 'en')}`
    )
  })

  it('says that releasing the stop leaves the trading mode as it is', () => {
    openDialog()

    expect(
      screen.getByText(
        'Releasing the stop does not start live trading. The trading mode stays as it is.'
      )
    ).toBeInTheDocument()
    expect(screen.getByTestId('release-live-mode')).toHaveTextContent(
      'Global live trading mode: Halted'
    )
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it.each(['enabled', 'reduce_only'] as const)(
    'warns that the server refuses while the trading mode is %s',
    status => {
      openDialog(latched(), makeMode(status))

      expect(screen.getByRole('alert')).toHaveTextContent(
        'The stop can only be released while the trading mode is “Halted”. Change the mode in the settings first.'
      )
    }
  )

  it.each([
    [{ actor: 'user-2' }, 'user-2'],
    [{ actor_kind: 'operator', actor: 'root' }, 'root (command line)'],
    [{ actor_kind: 'system', actor: 'live loss watch' }, 'Automatic (live loss watch)'],
  ] as const)('names who set the stop: %j', (state, expected) => {
    openDialog(latched(makeReport(state)))

    expect(screen.getByTestId('release-live-review')).toHaveTextContent(`Set by${expected}`)
  })

  it('names the stored user while the list of users is not there yet', () => {
    vi.mocked(useUsers).mockReturnValue({ data: undefined } as unknown as ReturnType<
      typeof useUsers
    >)
    openDialog()

    expect(screen.getByTestId('release-live-review')).toHaveTextContent('Set byuser-1')
  })

  it('shows the time of the last change when the time of the stop is missing', () => {
    openDialog(latched(makeReport({ latched_at: null })))

    expect(screen.getByTestId('release-live-review')).toHaveTextContent(
      `Set at${formatDateTime(new Date('2026-12-20T14:25:00Z'), 'en')}`
    )
  })

  it('tells no open position apart from positions that could not be read', () => {
    const { rerender } = openDialog()

    expect(screen.getByText('Snapper knows of no open live positions.')).toBeInTheDocument()

    rerender(element(latched(makeReport({}, { openPositions: null }))))
    expect(screen.queryByText('Snapper knows of no open live positions.')).not.toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent(
      'The open live positions could not be read. Check them at the exchange.'
    )
  })

  it('needs a reason and a confirmation before it sends anything', () => {
    openDialog()
    const form = screen.getByTestId('release-live-form')

    expect(sendButton()).toBeDisabled()

    fireEvent.click(confirmBox())
    expect(sendButton()).toBeDisabled()

    writeReason('   ')
    expect(sendButton()).toBeDisabled()
    fireEvent.submit(form)

    writeReason('Spread is normal again')
    expect(screen.getByLabelText('Reason for the release')).toHaveAccessibleDescription('22 / 256')
    expect(sendButton()).toBeEnabled()

    fireEvent.click(confirmBox())
    expect(confirmBox()).not.toBeChecked()
    expect(sendButton()).toBeDisabled()
    fireEvent.submit(form)

    expect(mutateAsync).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByTestId('release-live-form')).not.toBeInTheDocument()
  })

  it('sends the reviewed stop once, stays open until the answer, and starts empty next time', async () => {
    let answer!: (state: LiveHaltState) => void
    const pending = new Promise<LiveHaltState>(resolve => {
      answer = resolve
    })

    mutateAsync.mockReturnValueOnce(pending)
    const { rerender } = openDialog()
    const form = screen.getByTestId('release-live-form')

    writeReason('  Spread is normal again  ')
    fireEvent.click(confirmBox())
    fireEvent.submit(form)
    fireEvent.submit(form)

    expect(mutateAsync).toHaveBeenCalledTimes(1)
    expect(mutateAsync).toHaveBeenCalledWith({
      episodeId: 'ep-1',
      reason: 'Spread is normal again',
    })
    rerender(element(UNKNOWN))
    expect(screen.getByTestId('release-live-review')).toHaveTextContent('Spread looked wrong')
    expect(confirmBox()).toBeChecked()
    expect(confirmBox()).toBeDisabled()
    expect(sendButton()).toBeDisabled()
    expect(sendButton()).toHaveTextContent('Releasing the stop...')
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled()

    fireEvent(
      screen.getByRole('dialog', { name: 'Release the stop' }),
      new Event('cancel', { cancelable: true })
    )
    expect(screen.getByTestId('release-live-form')).toBeInTheDocument()

    await act(async () => {
      answer(makeReport({ latched: false }).state)
      await pending
    })
    rerender(element(RELEASED))

    const result = screen.getByTestId('release-live-result')

    expect(result).toHaveTextContent('Durable halt latch is released')
    expect(result).toHaveTextContent('The trading mode stays as it is.')
    expect(result).toHaveTextContent('Global live trading mode: Halted')
    expect(screen.getByText('Durable halt latch is released')).toHaveFocus()

    fireEvent.click(within(result).getByRole('button', { name: 'Close' }))
    expect(screen.queryByTestId('release-live-result')).not.toBeInTheDocument()
    expect(screen.getByTestId('state-of-the-stop')).toHaveFocus()

    rerender(element(latched(makeReport({ episode_id: 'ep-2' }))))
    fireEvent.click(screen.getByTestId('release-live-stop-button'))
    expect(screen.getByLabelText('Reason for the release')).toHaveValue('')
    expect(confirmBox()).not.toBeChecked()
  })

  it('gives the focus back to its button when the dialog is cancelled', () => {
    render(element(latched()))
    const button = screen.getByTestId('release-live-stop-button')

    button.focus()
    fireEvent.click(button)
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))

    expect(button).toHaveFocus()
  })

  it('never calls a stop released that was set after the release', async () => {
    const view = openDialog()

    await release(view)
    view.rerender(
      element(latched(makeReport({ episode_id: 'ep-2', reason: 'Loss limit reached' })))
    )

    expect(screen.queryByTestId('release-live-result')).not.toBeInTheDocument()
    expect(screen.getByTestId('release-live-review')).toHaveTextContent('Loss limit reached')
    expect(screen.getByTestId('release-live-changed')).toBeInTheDocument()
    expect(screen.getByLabelText('Reason for the release')).toHaveValue('')
    expect(confirmBox()).not.toBeChecked()

    view.rerender(element(UNKNOWN))
    expect(screen.queryByTestId('release-live-result')).not.toBeInTheDocument()
    expect(screen.getByTestId('release-live-not-shown')).toBeInTheDocument()
  })

  it('asks for a new confirmation when another stop takes the place of the reviewed one', () => {
    const { rerender } = openDialog()

    writeReason('Spread is normal again')
    fireEvent.click(confirmBox())
    expect(sendButton()).toBeEnabled()

    rerender(element(latched(makeReport({ episode_id: 'ep-2', reason: 'Loss limit reached' }))))
    expect(screen.getByTestId('release-live-review')).toHaveTextContent('Loss limit reached')
    expect(confirmBox()).not.toBeChecked()
    expect(sendButton()).toBeDisabled()

    fireEvent.click(confirmBox())
    fireEvent.click(sendButton())
    expect(mutateAsync).toHaveBeenCalledWith({
      episodeId: 'ep-2',
      reason: 'Spread is normal again',
    })
  })

  const REVIEWED = {
    results: [makeOrder(), makeOrder({ target_command_public_id: 'order-2' })],
    openPositions: [BTC_POSITION, ETH_POSITION],
  }

  it.each([
    ['an order is settled', { ...REVIEWED, results: [makeOrder()] }],
    [
      'the cancel of an order has another outcome',
      {
        ...REVIEWED,
        results: [makeOrder({ outcome: 'pending' }), REVIEWED.results[1] ?? makeOrder()],
      },
    ],
    ['a position is closed', { ...REVIEWED, openPositions: [BTC_POSITION] }],
    [
      'a position has another size',
      { ...REVIEWED, openPositions: [{ ...BTC_POSITION, quantity: 0.001 }, ETH_POSITION] },
    ],
    ['the positions can not be read', { ...REVIEWED, openPositions: null }],
    ['the list of orders is not complete', { ...REVIEWED, sweep_error: 'timeout' }],
    [
      'cancelled protective orders are not confirmed',
      { ...REVIEWED, cancelsState: 'unknown' as const },
    ],
  ])('asks for a new confirmation when %s', (_change, changed) => {
    const { rerender } = openDialog(latched(makeReport({}, REVIEWED)))

    writeReason('Spread is normal again')
    fireEvent.click(confirmBox())
    expect(screen.queryByTestId('release-live-changed')).not.toBeInTheDocument()

    rerender(element(latched(makeReport({}, changed))))
    expect(screen.getByTestId('release-live-changed')).toHaveTextContent(
      'This information has changed since you confirmed it. Review it and confirm again.'
    )
    expect(confirmBox()).not.toBeChecked()
    expect(sendButton()).toBeDisabled()

    fireEvent.click(confirmBox())
    expect(screen.queryByTestId('release-live-changed')).not.toBeInTheDocument()
    expect(sendButton()).toBeEnabled()
  })

  it('keeps the confirmation while a newer reading shows the same stop', () => {
    const { rerender } = openDialog(latched(makeReport({}, REVIEWED)))

    fireEvent.click(confirmBox())
    rerender(
      element(
        latched(
          makeReport(
            {},
            {
              results: [...REVIEWED.results].reverse().map(order => ({ ...order, attempt: 3 })),
              openPositions: [ETH_POSITION, BTC_POSITION],
            }
          ),
          NOW + 30_000
        )
      )
    )

    expect(confirmBox()).toBeChecked()
    expect(screen.queryByTestId('release-live-changed')).not.toBeInTheDocument()
  })

  it('says once that another stop has been set when the server refuses because of it', async () => {
    mutateAsync.mockRejectedValueOnce(refusal('live_halt_episode_mismatch'))
    const { rerender } = openDialog()

    writeReason('Spread is normal again')
    fireEvent.click(confirmBox())
    fireEvent.click(sendButton())
    await screen.findByTestId('release-live-error')

    rerender(element(latched(makeReport({ episode_id: 'ep-2' }))))
    expect(screen.getByTestId('release-live-error')).toHaveAttribute(
      'data-error-kind',
      'episode_mismatch'
    )
    expect(screen.queryByTestId('release-live-changed')).not.toBeInTheDocument()
    expect(confirmBox()).not.toBeChecked()
  })

  it('can not be confirmed while the state of the stop is unknown', () => {
    const { rerender } = openDialog()

    writeReason('Spread is normal again')
    fireEvent.click(confirmBox())

    rerender(element(UNKNOWN))
    expect(screen.queryByTestId('release-live-review')).not.toBeInTheDocument()
    expect(screen.getByTestId('release-live-not-shown')).toHaveTextContent(
      'Durable halt status is unknown · Checking...'
    )
    expect(confirmBox()).toBeDisabled()
    expect(sendButton()).toBeDisabled()

    fireEvent.click(screen.getByRole('button', { name: 'Refresh halt status' }))
    expect(onRefreshStatus).toHaveBeenCalledTimes(1)

    rerender(element(latched()))
    expect(confirmBox()).toBeChecked()
    expect(sendButton()).toBeEnabled()
  })

  it('drops the old error while it sends again', async () => {
    mutateAsync
      .mockRejectedValueOnce(refusal('live_halt_unresolved_orders'))
      .mockReturnValueOnce(new Promise<LiveHaltState>(() => undefined))
    openDialog()

    writeReason('Spread is normal again')
    fireEvent.click(confirmBox())
    fireEvent.click(sendButton())
    expect(await screen.findByTestId('release-live-error')).toBeInTheDocument()

    fireEvent.click(sendButton())
    expect(sendButton()).toHaveTextContent('Releasing the stop...')
    expect(screen.queryByTestId('release-live-error')).not.toBeInTheDocument()
  })

  it('drops an old error when a newer reading says that no stop is set', async () => {
    mutateAsync.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    const { rerender } = openDialog()

    writeReason('Spread is normal again')
    fireEvent.click(confirmBox())
    fireEvent.click(sendButton())
    expect(await screen.findByTestId('release-live-error')).toHaveTextContent(
      'No confirmation arrived, so it is unknown whether the stop is released.'
    )

    rerender(element(RELEASED))
    expect(screen.getByTestId('release-live-not-shown')).toHaveTextContent(
      'No stop is set any more.'
    )
    expect(screen.queryByTestId('release-live-error')).not.toBeInTheDocument()
  })

  it('explains the rule about the trading mode once, until the mode is halted again', async () => {
    const rule = /The stop can only be released while the trading mode is/

    mutateAsync.mockRejectedValueOnce(refusal('live_halt_reset_requires_halted_mode'))
    const { rerender } = openDialog()

    writeReason('Spread is normal again')
    fireEvent.click(confirmBox())
    fireEvent.click(sendButton())
    await waitFor(() => expect(sendButton()).toHaveTextContent('Release the stop'))

    rerender(element(latched(), makeMode('reduce_only')))
    expect(screen.getByTestId('release-live-error')).toHaveTextContent(rule)
    expect(screen.getAllByText(rule)).toHaveLength(1)

    rerender(element(latched(), HALTED))
    expect(screen.queryByText(rule)).not.toBeInTheDocument()

    rerender(element(latched(), makeMode('enabled')))
    expect(screen.getAllByText(rule)).toHaveLength(1)
  })

  it.each([
    ['offline', new OfflineLiveStopError(), 'nothing was sent'],
    ['denied', new APIError('Forbidden', 403, 'Forbidden'), 'Only an active administrator'],
    ['refused', new APIError('Invalid', 422, 'Unprocessable'), 'The server refused.'],
    ['refused', refusal('something_new'), 'The server refused.'],
    [
      'episode_mismatch',
      refusal('live_halt_episode_mismatch'),
      'Another stop has been set in the meantime.',
    ],
    ['not_latched', refusal('live_halt_not_latched'), 'No stop is set any more.'],
    [
      'mode_not_halted',
      refusal('live_halt_reset_requires_halted_mode'),
      'while the trading mode is “Halted”',
    ],
    [
      'unresolved_orders',
      refusal('live_halt_unresolved_orders'),
      'They may be known only to the exchange, so check there.',
    ],
    [
      'loss_limit_reached',
      refusal('live_loss_limit_reached'),
      'The loss limit is reached or may have been reached.',
    ],
    [
      'loss_sample_stale',
      refusal('live_loss_sample_stale'),
      'Check that the process executor_kraken is running',
    ],
    [
      'budget_displaced',
      refusal('live_loss_budget_displaced'),
      'This cannot be solved in this window.',
    ],
  ])('explains in words why the stop is still set: %s', async (kind, error, words) => {
    mutateAsync.mockRejectedValueOnce(error)
    openDialog(latched(), UNKNOWN_MODE)

    writeReason('Spread is normal again')
    fireEvent.click(confirmBox())
    fireEvent.click(sendButton())

    await waitFor(() => {
      expect(screen.getByTestId('release-live-error')).toHaveAttribute('data-error-kind', kind)
    })
    expect(screen.getByTestId('release-live-error')).toHaveTextContent(words)
    expect(screen.getByTestId('release-live-error')).not.toHaveTextContent('internal text')
    expect(screen.queryByTestId('release-live-result')).not.toBeInTheDocument()
    expect(sendButton()).toBeEnabled()
  })
})
