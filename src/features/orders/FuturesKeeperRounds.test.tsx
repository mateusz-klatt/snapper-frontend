import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { FuturesKeeperRounds } from './FuturesKeeperRounds'
import { useAppStore } from '../../stores/app'
import type { FuturesKeeperRound } from '../../types/api'

const { getJSON } = vi.hoisted(() => ({ getJSON: vi.fn() }))

vi.mock('../../lib/apiClient', () => ({ apiClient: { getJSON } }))
vi.mock('../../stores/auth', () => ({ useAuth: () => ({ isAuthenticated: true }) }))

const round = (id: string, changes: Partial<FuturesKeeperRound> = {}): FuturesKeeperRound => ({
  source: 'futures_keeper',
  cancelable: false,
  exchange: 'kraken_futures',
  round_public_id: id,
  wallet_public_id: 'wallet',
  mode: 'live',
  instrument: 'BTC-USD-PERP',
  trading_day: '2026-12-31',
  round_number: 0,
  initiator: 'strategy',
  side: 'buy',
  size: '0.0003',
  opened_size: '0.0003',
  closed_size: '0.0003',
  held_size: '0',
  entry_price: '94000',
  exit_price: '94100',
  fee_usd: '0.0283',
  fee_source: 'recorded',
  result_usd: '0.0017',
  funding_usd: '-0.0004',
  funding_status: 'complete',
  result_with_funding_usd: '0.0013',
  outcome: 'closed',
  opened_at: '2026-12-31T02:14:00Z',
  ends_at: '2026-12-31T03:14:00Z',
  last_order_at: '2026-12-31T02:16:00Z',
  finished_at: '2026-12-31T02:17:00Z',
  updated_at: '2026-12-31T02:17:00Z',
  opening_orders: 1,
  closing_orders: 1,
  is_overdue: false,
  ...changes,
})

const answer = (payload: FuturesKeeperRound[]): void => {
  getJSON.mockResolvedValue({
    type: 'futures_keeper_round_list',
    sequence_id: 1,
    public_id: 'p',
    timestamp: '2026-12-31T03:00:00Z',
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
      <FuturesKeeperRounds />
    </QueryClientProvider>
  )

const fieldValue = (item: HTMLElement, label: string): Element | null =>
  within(item).getByText(label).nextElementSibling

describe('FuturesKeeperRounds', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useAppStore.setState({ asOf: null })
  })

  it('shows each round as a read-only round without a cancel button', async () => {
    answer([
      round('closed'),
      round('open', {
        initiator: 'operator',
        round_number: 1,
        mode: 'dry_run',
        side: 'sell',
        instrument: 'ETH-USD-PERP',
        exit_price: null,
        fee_source: 'estimated',
        result_usd: null,
        funding_usd: null,
        funding_status: 'none',
        result_with_funding_usd: null,
        outcome: 'in_progress',
        finished_at: null,
      }),
    ])
    show()

    const region = await screen.findByRole('region', { name: 'Futures loop rounds' })

    expect(getJSON).toHaveBeenCalledWith('/api/orders/futures-keeper-rounds')
    expect(within(region).getByText(/can't be canceled like manual orders/)).toBeInTheDocument()
    const items = await within(region).findAllByRole('listitem')
    const closed = items[0] as HTMLElement
    const open = items[1] as HTMLElement

    expect(items).toHaveLength(2)
    expect(closed).toHaveTextContent('Strategy')
    expect(closed).toHaveTextContent('Live')
    expect(closed).toHaveTextContent('Closed')
    expect(closed).toHaveTextContent('94,000')
    expect(closed).toHaveTextContent('0.0013 USD')
    expect(closed).not.toHaveTextContent('estimated')
    expect(open).toHaveTextContent('Operator')
    expect(open).toHaveTextContent('Rehearsal')
    expect(open).toHaveTextContent('In progress')
    expect(open).toHaveTextContent('(estimated)')
    expect(within(open).getAllByText('Unknown')).toHaveLength(3)
    expect(within(region).getAllByText('Read only')).toHaveLength(2)
    expect(within(region).queryByRole('button')).not.toBeInTheDocument()
  })

  it('says so when a finished round has no known result', async () => {
    answer([
      round('unknown', {
        outcome: 'unknown',
        result_usd: null,
        result_with_funding_usd: null,
        entry_price: null,
      }),
    ])
    show()

    const item = await screen.findByRole('listitem')

    expect(item).toHaveTextContent('Result unknown')
    expect(within(item).getAllByText('Unknown')).toHaveLength(2)
    expect(fieldValue(item, 'Result')).toHaveTextContent('Unknown')
  })

  it.each([
    ['paid', '-0.0004', '0.0013', '-0.0004 USD', '0.0013 USD'],
    ['received', '0.0006', '0.0023', '+0.0006 USD', '0.0023 USD'],
    ['not charged', '0', '0.0017', '0.0000 USD', '0.0017 USD'],
  ])(
    'shows %s funding with its sign and counts it in the result',
    async (_, funding, total, shownFunding, shownResult) => {
      answer([round('closed', { funding_usd: funding, result_with_funding_usd: total })])
      show()

      const item = await screen.findByRole('listitem')

      expect(fieldValue(item, 'Funding')?.textContent).toBe(shownFunding)
      expect(fieldValue(item, 'Result after fees and funding')?.textContent).toBe(shownResult)
      expect(within(item).queryByText('Result')).not.toBeInTheDocument()
    }
  )

  it.each([
    ['partial', '-0.0002', '-0.0002 USD (so far)'],
    ['partial', null, 'Not read yet'],
    ['unknown', null, 'Not read yet'],
    ['unassigned', null, "Can't be assigned to this round"],
  ] as const)(
    'names the result without funding while the funding is %s with %s',
    async (status, funding, shownFunding) => {
      answer([
        round('closed', {
          funding_usd: funding,
          funding_status: status,
          result_with_funding_usd: null,
        }),
      ])
      show()

      const item = await screen.findByRole('listitem')

      expect(fieldValue(item, 'Funding')?.textContent).toBe(shownFunding)
      expect(fieldValue(item, 'Result without funding')?.textContent).toBe('0.0017 USD')
    }
  )

  it('shows the funding so far while a round is open', async () => {
    answer([
      round('open', {
        outcome: 'in_progress',
        result_usd: null,
        funding_usd: '0.0003',
        funding_status: 'partial',
        result_with_funding_usd: null,
      }),
    ])
    show()

    const item = await screen.findByRole('listitem')

    expect(fieldValue(item, 'Funding')?.textContent).toBe('+0.0003 USD (so far)')
    expect(fieldValue(item, 'Result')?.textContent).toBe('Unknown')
  })

  it('leaves funding out when a round cannot have any', async () => {
    answer([
      round('rehearsal', {
        mode: 'dry_run',
        funding_usd: null,
        funding_status: 'none',
        result_with_funding_usd: null,
      }),
    ])
    show()

    const item = await screen.findByRole('listitem')

    expect(within(item).queryByText('Funding')).not.toBeInTheDocument()
    expect(fieldValue(item, 'Result')?.textContent).toBe('0.0017 USD')
  })

  it('shows an empty state when the loop traded nothing', async () => {
    answer([])
    show()

    expect(
      await screen.findByText('No futures loop rounds in the last 30 days.')
    ).toBeInTheDocument()
    expect(screen.queryByRole('list')).not.toBeInTheDocument()
  })

  it('shows the loading state first', async () => {
    getJSON.mockReturnValue(new Promise(() => {}))
    show()

    expect(await screen.findByText('Loading futures loop rounds…')).toBeInTheDocument()
  })

  it('shows an error when the rounds cannot be read', async () => {
    getJSON.mockRejectedValue(new Error('500'))
    show()

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Futures loop rounds could not be loaded.'
    )
  })

  it('stays away while the user looks at an earlier time', async () => {
    useAppStore.setState({ asOf: new Date('2026-12-01T00:00:00Z') as never })
    const { container } = show()

    await waitFor(() => expect(container).toBeEmptyDOMElement())
    expect(getJSON).not.toHaveBeenCalled()
  })
})
