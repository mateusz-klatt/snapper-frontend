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

const show = () =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <OrderProposals />
    </QueryClientProvider>
  )

const press = async (name: string) => userEvent.click(await screen.findByRole('button', { name }))

describe('OrderProposals', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    hasPermission.mockReturnValue(true)
    useAppStore.setState({ asOf: null })
  })

  it('shows everything that the user needs to decide, and only what waits', async () => {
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
      proposal('c', { status: 'confirmed', plan_public_id: 'plan' })
    )
    show()

    expect(
      await screen.findByRole('region', { name: 'Proposed by your assistant (2)' })
    ).toBeInTheDocument()
    expect(getJSON).toHaveBeenCalledWith('/api/order-proposals')
    expect(screen.getAllByRole('listitem')).toHaveLength(2)
    const [first, second] = screen.getAllByRole('listitem') as [HTMLElement, HTMLElement]

    for (const text of ['Paper', 'Practice', 'Limit', '<b>Breakout</b>']) {
      expect(within(first).getByText(text)).toBeInTheDocument()
    }

    expect(first).toHaveTextContent(/Order value.*302/)
    expect(first).toHaveTextContent(/Price when proposed.*150.*Price now.*151/)

    for (const text of ['Live', 'unknown-wallet', '2x', 'REDUCE-ONLY', 'Maker only', '—']) {
      expect(within(second).getByText(text)).toBeInTheDocument()
    }

    expect(second).toHaveTextContent(/Order value.*300/)
  })

  it.each([
    ['Confirm Order', 'confirm', { status: 'confirmed' }, 'The order was placed in Snapper.'],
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
    await press(button)

    await waitFor(() => expect(screen.queryByRole('listitem')).not.toBeInTheDocument())
    expect(postJSON).toHaveBeenCalledExactlyOnceWith(`/api/order-proposals/a/${path}`, {})

    if (message) expect(screen.getByText(message)).toBeInTheDocument()
    else expect(screen.queryByText(/order was/i)).not.toBeInTheDocument()
  })

  it.each([
    [new APIError('x', 409, 'Conflict'), 'This proposal is no longer waiting.'],
    [new APIError('x', 503, 'Unavailable'), 'No order was made. Try again.'],
    [new Error('network'), 'No order was made. Try again.'],
  ])('explains the error %s without sending twice', async (error, message) => {
    list(proposal('a'))
    postJSON.mockRejectedValue(error)
    show()
    await press('Confirm Order')

    expect(await screen.findByRole('alert')).toHaveTextContent(message)
    expect(postJSON).toHaveBeenCalledOnce()
  })

  it('locks both buttons while a decision is on its way', async () => {
    list(proposal('a'))
    postJSON.mockReturnValue(new Promise(() => {}))
    show()
    await press('Confirm Order')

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
