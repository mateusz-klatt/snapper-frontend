import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { UnplacedOrders } from './UnplacedOrders'
import { useAppStore } from '../../stores/app'
import type { UnplacedOrder } from '../../types/api'

const { getJSON } = vi.hoisted(() => ({ getJSON: vi.fn() }))

vi.mock('../../lib/apiClient', () => ({ apiClient: { getJSON } }))
vi.mock('../../stores/auth', () => ({ useAuth: () => ({ isAuthenticated: true }) }))

const order = (id: string, changes: Partial<UnplacedOrder> = {}): UnplacedOrder => ({
  command_public_id: id,
  client_order_id: `cid-${id}`,
  wallet_public_id: 'wallet',
  exchange: 'kraken',
  mode: 'live',
  instrument: 'BTC-EUR',
  side: 'sell',
  order_type: 'limit',
  quantity: 0.5,
  price: 100,
  reduce_only: false,
  status: 'rejected',
  reason: 'not sent within 30 s: another order still reserves this BTC',
  created_at: '2026-12-24T15:00:00Z',
  ended_at: null,
  ...changes,
})

const answer = (payload: UnplacedOrder[]): void => {
  getJSON.mockResolvedValue({
    type: 'unplaced_order_list',
    sequence_id: 1,
    public_id: 'p',
    timestamp: '2026-12-24T15:00:00Z',
    session_id: 's',
    payload,
    count: payload.length,
  })
}

const show = () =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <UnplacedOrders />
    </QueryClientProvider>
  )

describe('UnplacedOrders', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useAppStore.setState({ asOf: null })
  })

  it('names the reason of each order', async () => {
    answer([
      order('a'),
      order('b', { side: 'buy', price: null, status: 'failed', reason: null, order_type: 'stop' }),
      order('c', { status: 'expired', reason: 'dispatch failed: trader is starting' }),
    ])
    show()
    expect(
      await screen.findByRole('region', { name: 'Not placed in the last 24 hours' })
    ).toBeInTheDocument()
    expect(getJSON).toHaveBeenCalledWith('/api/orders/not-placed')
    expect(screen.getAllByRole('listitem')).toHaveLength(3)
    expect(screen.getByText(/another order still reserves this BTC/)).toBeInTheDocument()
    expect(screen.getByText('dispatch failed: trader is starting')).toBeInTheDocument()

    for (const label of ['Rejected', 'Error', 'Expired']) {
      expect(screen.getByText(label)).toBeInTheDocument()
    }

    expect(screen.getAllByRole('listitem')[1]).toHaveTextContent(/@ stop/i)
  })

  it('stays away when there is nothing to show', async () => {
    answer([])
    const { container } = show()

    await waitFor(() => expect(getJSON).toHaveBeenCalled())
    expect(container).toBeEmptyDOMElement()
  })

  it('stays away when the server does not know the list yet', async () => {
    getJSON.mockRejectedValue(new Error('404'))
    const { container } = show()

    await waitFor(() => expect(getJSON).toHaveBeenCalled())
    expect(container).toBeEmptyDOMElement()
  })

  it('stays away while the user looks at an earlier time', () => {
    useAppStore.setState({ asOf: new Date('2026-12-01T00:00:00Z') as never })
    const { container } = show()

    expect(getJSON).not.toHaveBeenCalled()
    expect(container).toBeEmptyDOMElement()
  })
})
