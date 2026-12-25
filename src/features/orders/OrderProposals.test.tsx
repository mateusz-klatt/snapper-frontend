import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { OrderProposals } from './OrderProposals'
import { APIError } from '../../lib/api/error'
import { useAppStore } from '../../stores/app'
import type { OrderProposal } from '../../types/api'

const { getJSON, postJSON, hasPermission } = vi.hoisted(() => ({
  getJSON: vi.fn(),
  postJSON: vi.fn(),
  hasPermission: vi.fn(),
}))

vi.mock('../../lib/apiClient', () => ({ apiClient: { getJSON, postJSON } }))
vi.mock('../../stores/auth', () => ({
  useAuth: () => ({ isAuthenticated: true, hasPermission }),
}))
vi.mock('../../hooks/queries/wallets', () => ({
  useWallets: () => ({ data: { payload: [{ public_id: 'wallet', label: 'Practice' }] } }),
}))

const proposal = (id: string, changes: Partial<OrderProposal> = {}): OrderProposal => ({
  proposal_public_id: id,
  status: 'waiting',
  refusal_code: null,
  plan_public_id: null,
  client_id: 'client',
  wallet_public_id: 'wallet',
  exchange: 'paper',
  instrument: 'BTC-USD',
  mode: 'paper',
  side: 'buy',
  order_type: 'limit',
  quantity: 2,
  price: 150,
  stop_price: null,
  leverage: null,
  reduce_only: false,
  post_only: false,
  reason: '<b>Breakout</b>',
  reference_price_usd: 150,
  price_now_usd: 151,
  created_at: '2026-12-25T05:00:00Z',
  expires_at: '2026-12-25T06:00:00Z',
  decided_at: null,
  ...changes,
})

const envelope = {
  sequence_id: 1,
  public_id: 'p',
  timestamp: '2026-12-25T05:00:00Z',
  session_id: 's',
}

const list = (...payload: OrderProposal[]): void => {
  getJSON.mockResolvedValue({
    ...envelope,
    type: 'order_proposal_list',
    payload,
    count: payload.length,
  })
}

const show = () => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const view = render(
    <QueryClientProvider client={queryClient}>
      <OrderProposals />
    </QueryClientProvider>
  )

  return { ...view, queryClient }
}

const press = async (name: string) => userEvent.click(await screen.findByRole('button', { name }))

const confirmViaDialog = async () => {
  await press('Confirm Order')
  const dialog = await screen.findByRole('dialog')

  await userEvent.click(within(dialog).getByRole('button', { name: 'Confirm Order' }))
}

describe('OrderProposals', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    hasPermission.mockReturnValue(true)
    useAppStore.setState({ asOf: null })
  })

  it('shows waiting and confirming proposals, and hides decided ones', async () => {
    list(
      proposal('a'),
      proposal('b', {
        mode: 'live',
        side: 'sell',
        order_type: 'stop',
        price: null,
        stop_price: 140,
        leverage: 2,
        reduce_only: true,
        post_only: true,
        price_now_usd: null,
        wallet_public_id: 'unknown-wallet',
      }),
      proposal('c', { status: 'confirming' }),
      proposal('d', { status: 'confirmed', plan_public_id: 'plan' })
    )
    show()

    expect(
      await screen.findByRole('region', { name: 'Proposed by your assistant (3)' })
    ).toBeInTheDocument()
    expect(getJSON).toHaveBeenCalledWith('/api/order-proposals')
    expect(screen.getAllByRole('listitem')).toHaveLength(3)
    const [first, second, third] = screen.getAllByRole('listitem') as [
      HTMLElement,
      HTMLElement,
      HTMLElement,
    ]

    for (const text of ['Paper', 'Practice', 'Limit', '<b>Breakout</b>']) {
      expect(within(first).getByText(text)).toBeInTheDocument()
    }

    expect(first).toHaveTextContent(/Order value.*302/)
    expect(first).toHaveTextContent(/Price when proposed.*150.*Price now.*151/)
    expect(within(first).getByText('<b>Breakout</b>')).toHaveClass('max-h-24', 'overflow-y-auto')

    for (const text of ['Live', 'unknown-wallet', '2x', 'REDUCE-ONLY', 'Maker only', '—']) {
      expect(within(second).getByText(text)).toBeInTheDocument()
    }

    expect(second).toHaveTextContent(/Order value.*300/)
    expect(within(third).getByRole('status')).toHaveTextContent(
      'Confirmation in progress. Check again in 2 minutes.'
    )
    expect(within(third).queryByRole('button')).not.toBeInTheDocument()
  })

  it.each([
    ['Confirm Order', 'confirm', { status: 'confirmed' }, 'The order was placed in Snapper.'],
    [
      'Confirm Order',
      'confirm',
      { status: 'confirming' },
      'It is not known yet whether an order was made. Check again in 2 minutes.',
    ],
    [
      'Confirm Order',
      'confirm',
      { status: 'refused', refusal_code: 'proposal_price_moved' },
      'The price has moved too far. Ask the assistant for a new proposal.',
    ],
    [
      'Confirm Order',
      'confirm',
      { status: 'refused', refusal_code: 'max_open_orders' },
      'No order was made. Reason: max_open_orders',
    ],
    ['Reject', 'reject', { status: 'rejected' }, null],
  ])('%s sends %s and tells the outcome %o', async (button, path, changes, message) => {
    list(proposal('a'))
    show()
    await screen.findByRole('listitem')
    list()
    postJSON.mockResolvedValue({
      ...envelope,
      type: 'order_proposal',
      payload: proposal('a', changes),
    })

    if (path === 'confirm') await confirmViaDialog()
    else await press(button)

    await waitFor(() => expect(screen.queryByRole('listitem')).not.toBeInTheDocument())
    expect(postJSON).toHaveBeenCalledExactlyOnceWith(`/api/order-proposals/a/${path}`, {})

    if (message) expect(screen.getByText(message)).toBeInTheDocument()
    else expect(screen.queryByText(/order was/i)).not.toBeInTheDocument()
  })

  it.each([
    [new APIError('x', 409, 'Conflict'), 'This proposal is no longer waiting.'],
    [new APIError('x', 503, 'Unavailable'), 'No order was made. Try again.'],
    [
      new APIError('x', 500, 'Server error'),
      'It is not known yet whether an order was made. Check again in 2 minutes.',
    ],
    [
      new Error('network'),
      'It is not known yet whether an order was made. Check again in 2 minutes.',
    ],
  ])('explains the error %s without sending twice', async (error, message) => {
    list(proposal('a'))
    postJSON.mockRejectedValue(error)
    show()
    await confirmViaDialog()

    expect(await screen.findByRole('alert')).toHaveTextContent(message)
    expect(postJSON).toHaveBeenCalledOnce()
  })

  it('keeps the shown terms frozen in the dialog even if the list swaps behind it', async () => {
    list(proposal('a', { quantity: 2, price: 150, reason: 'Original reason' }))
    const { queryClient } = show()

    await press('Confirm Order')

    const dialog = await screen.findByRole('dialog')

    expect(within(dialog).getByText('Original reason')).toBeInTheDocument()

    list(proposal('b', { quantity: 99, price: 500, reason: 'Swapped reason' }))
    await queryClient.invalidateQueries({ queryKey: ['order-proposals'] })
    await waitFor(() => expect(screen.getByText('Swapped reason')).toBeInTheDocument())

    expect(within(dialog).getByText('Original reason')).toBeInTheDocument()
    expect(within(dialog).queryByText('Swapped reason')).not.toBeInTheDocument()

    await userEvent.click(within(dialog).getByRole('button', { name: 'Confirm Order' }))
    expect(postJSON).toHaveBeenCalledExactlyOnceWith('/api/order-proposals/a/confirm', {})
  })

  it('closes the dialog on Cancel without posting', async () => {
    list(proposal('a'))
    show()
    await press('Confirm Order')
    const dialog = await screen.findByRole('dialog')

    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(postJSON).not.toHaveBeenCalled()
  })

  it('locks both buttons while a decision is on its way', async () => {
    list(proposal('a'))
    postJSON.mockReturnValue(new Promise(() => {}))
    show()
    await confirmViaDialog()

    for (const button of screen.getAllByRole('button')) expect(button).toBeDisabled()
  })

  it('stays away without proposals', async () => {
    list()
    const { container } = show()

    await waitFor(() => expect(getJSON).toHaveBeenCalled())
    expect(container).toBeEmptyDOMElement()
  })

  it('stays away without the permission or while the user looks at an earlier time', () => {
    hasPermission.mockReturnValue(false)
    expect(show().container).toBeEmptyDOMElement()
    hasPermission.mockReturnValue(true)
    useAppStore.setState({ asOf: '2026-12-01T00:00:00Z' as never })
    expect(show().container).toBeEmptyDOMElement()
    expect(getJSON).not.toHaveBeenCalled()
  })
})
