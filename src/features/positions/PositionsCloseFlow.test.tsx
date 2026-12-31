import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useMemo, type ReactNode } from 'react'
import { Positions } from './Positions'
import { positionFromAPI } from '../../lib/transforms'
import { useAppStore } from '../../stores/app'
import type { PositionData } from '../../types/api'
import i18n from '../../i18n/config'

const mockHasPermission = vi.fn(() => true)

vi.mock('../../stores/auth', () => ({
  useAuth: () => ({ hasPermission: mockHasPermission }),
}))

vi.mock('../../hooks/useIsReadOnly', () => ({
  useIsReadOnly: () => false,
}))

vi.mock('../../components/ui/Modal', () => ({
  Modal: (props: { open: boolean; onClose: () => void; children: ReactNode }) =>
    props.open ? <div data-testid='modal'>{props.children}</div> : null,
}))

vi.mock('../../hooks/useLiveSafety', () => ({
  useLiveSafety: () => ({
    mode: { status: 'enabled' },
    latch: { status: 'released' },
  }),
}))

vi.mock('./PortfolioTimeline', () => ({
  PortfolioTimeline: () => <div data-testid='mock-portfolio-timeline' />,
}))

const mockUsePositions = vi.fn()
const mockMutateAsync = vi.fn()

const mockMarketState: {
  exchanges: { payload: string[] }
  instruments: {
    payload: {
      symbol: string
      can_trade: boolean
      exchange: string
      instrument_public_id: string
      instrument_resolved: boolean
      instrument_kind: string
    }[]
  }
  wallets: { public_id: string; label: string; is_paper: boolean }[]
} = {
  exchanges: { payload: ['kraken'] },
  instruments: {
    payload: [
      {
        symbol: 'BTC-USD',
        can_trade: true,
        exchange: 'kraken',
        instrument_public_id: 'inst-btc',
        instrument_resolved: true,
        instrument_kind: 'spot',
      },
      {
        symbol: 'ETH-USD',
        can_trade: true,
        exchange: 'kraken',
        instrument_public_id: 'inst-eth',
        instrument_resolved: true,
        instrument_kind: 'spot',
      },
    ],
  },
  wallets: [
    { public_id: 'wallet-live-1', label: 'Primary Live', is_paper: false },
    { public_id: 'wallet-live-2', label: 'Margin Live', is_paper: false },
    { public_id: 'wallet-paper', label: 'Paper', is_paper: true },
  ],
}

vi.mock('../../hooks/queries/positions', () => ({
  usePositions: () => mockUsePositions(),
  useCreateBracket: () => ({ mutate: vi.fn(), isPending: false, reset: vi.fn() }),
  useCreateTrailingStop: () => ({ mutate: vi.fn(), isPending: false, reset: vi.fn() }),
  useTrailingStopForCycle: () => ({ data: null }),
}))

vi.mock('../../hooks/queries/market', () => ({
  useExchanges: () => ({ data: mockMarketState.exchanges }),
  useExchangeInstrumentsDetail: (exchange: string | null) => {
    const instruments = mockMarketState.instruments
    const data = useMemo(() => (exchange ? instruments : undefined), [exchange, instruments])

    return { data, isError: false }
  },
}))

vi.mock('../../hooks/queries/wallets', () => ({
  useWallets: () => ({ data: { payload: mockMarketState.wallets } }),
}))

vi.mock('../../hooks/queries/orders', () => ({
  useCreateOrder: () => ({ mutateAsync: mockMutateAsync, isPending: false }),
}))

const apiShortPosition = (overrides: Partial<PositionData> = {}): PositionData => ({
  type: 'position',
  sequence_id: 1,
  public_id: 'pos-short-1',
  timestamp: '2026-12-29T04:00:00Z',
  session_id: 'sess-1',
  instrument: 'ETH-USD',
  instrument_public_id: 'inst-eth',
  exchange: 'kraken',
  mode: 'live',
  quantity: -0.75,
  average_price: 3200,
  unrealized_pnl: 40,
  realized_pnl: 0,
  wallet_public_id: 'wallet-live-2',
  financing: 'leverage',
  ...overrides,
})

const renderPositions = () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })

  return render(
    <QueryClientProvider client={queryClient}>
      <Positions />
    </QueryClientProvider>
  )
}

describe('Positions short close end-to-end flow (real positionFromAPI + real NewOrderModal)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockHasPermission.mockReturnValue(true)
    useAppStore.setState({ currentWalletPublicId: 'wallet-live-1', isTimeTraveling: false })
  })

  afterEach(async () => {
    await i18n.changeLanguage('en')
  })

  it('closes on the exact position wallet and instrument from API data, locking side, 2x, and reduce-only', async () => {
    mockMutateAsync.mockResolvedValueOnce({})
    const position = positionFromAPI(apiShortPosition())

    mockUsePositions.mockReturnValue({ data: [position], isLoading: false })

    renderPositions()

    fireEvent.click(screen.getByTestId('close-position-ETH-USD-kraken-live'))

    expect(screen.getByLabelText('Wallet')).toHaveValue('wallet-live-2')
    expect(screen.getByLabelText('Wallet')).toBeDisabled()
    expect(screen.getByLabelText('Exchange')).toBeDisabled()
    expect(screen.getByLabelText('Instrument')).toHaveValue('ETH-USD')
    expect(screen.getByLabelText('Instrument')).toBeDisabled()
    expect(screen.getByLabelText('Side')).toHaveValue('buy')
    expect(screen.getByLabelText('Side')).toBeDisabled()
    expect(screen.getByLabelText('Leverage')).toHaveValue('2')
    expect(screen.getByLabelText('Leverage')).toBeDisabled()

    const reduceCheckbox = screen.getByRole('checkbox', { name: 'Reduce Only' })

    expect(reduceCheckbox).toBeChecked()
    expect(reduceCheckbox).toBeDisabled()

    await userEvent.click(screen.getByRole('button', { name: 'Review Order' }))
    expect(screen.getByText('Margin Live (Live)')).toBeInTheDocument()
    expect(screen.getByTestId('review-order-leverage')).toHaveTextContent('2x')
    expect(screen.getByText('Reduce Only')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Confirm Order' }))
    expect(mockMutateAsync).toHaveBeenCalledTimes(1)
    expect(mockMutateAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        exchange: 'kraken',
        instrument: 'ETH-USD',
        instrument_public_id: 'inst-eth',
        wallet_public_id: 'wallet-live-2',
        mode: 'live',
        side: 'buy',
        order_type: 'market',
        quantity: 0.75,
        leverage: 2,
        reduce_only: true,
      })
    )
  })

  it('refuses to close when the position wallet is missing instead of falling back to another live wallet', () => {
    const position = positionFromAPI(apiShortPosition({ wallet_public_id: 'wallet-unknown' }))

    mockUsePositions.mockReturnValue({ data: [position], isLoading: false })

    renderPositions()
    fireEvent.click(screen.getByTestId('close-position-ETH-USD-kraken-live'))

    expect(screen.getByLabelText('Wallet')).toHaveValue('')
    expect(screen.getByTestId('close-wallet-unavailable')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Review Order' })).toBeDisabled()
    expect(mockMutateAsync).not.toHaveBeenCalled()
  })

  it('refuses to close when the position instrument_public_id is not in the catalog', () => {
    const position = positionFromAPI(apiShortPosition({ instrument_public_id: 'inst-eth-missing' }))

    mockUsePositions.mockReturnValue({ data: [position], isLoading: false })

    renderPositions()
    fireEvent.click(screen.getByTestId('close-position-ETH-USD-kraken-live'))

    expect(screen.getByLabelText('Instrument')).toHaveValue('')
    expect(screen.getByRole('button', { name: 'Review Order' })).toBeDisabled()
    expect(mockMutateAsync).not.toHaveBeenCalled()
  })

  it('requires a fresh review when the position size changes while the close form is open', async () => {
    mockMutateAsync.mockResolvedValueOnce({})
    const initialPosition = positionFromAPI(apiShortPosition({ quantity: -0.75 }))

    mockUsePositions.mockReturnValue({ data: [initialPosition], isLoading: false })

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    const { rerender } = render(
      <QueryClientProvider client={queryClient}>
        <Positions />
      </QueryClientProvider>
    )

    fireEvent.click(screen.getByTestId('close-position-ETH-USD-kraken-live'))
    await userEvent.click(screen.getByRole('button', { name: 'Review Order' }))
    expect(screen.getByRole('button', { name: 'Confirm Order' })).toBeInTheDocument()

    const resizedPosition = positionFromAPI(apiShortPosition({ quantity: -0.4 }))

    mockUsePositions.mockReturnValue({ data: [resizedPosition], isLoading: false })
    rerender(
      <QueryClientProvider client={queryClient}>
        <Positions />
      </QueryClientProvider>
    )

    expect(screen.queryByRole('button', { name: 'Confirm Order' })).not.toBeInTheDocument()
    expect(screen.getByTestId('close-size-changed')).toBeInTheDocument()
    expect(screen.getByLabelText('Quantity')).toHaveValue(0.4)

    await userEvent.click(screen.getByRole('button', { name: 'Review Order' }))
    await userEvent.click(screen.getByRole('button', { name: 'Confirm Order' }))
    expect(mockMutateAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        wallet_public_id: 'wallet-live-2',
        quantity: 0.4,
        leverage: 2,
        reduce_only: true,
      })
    )
  })

  it('blocks closing if the position becomes flat while the close modal is open', async () => {
    const initialPosition = positionFromAPI(apiShortPosition({ quantity: -0.5 }))

    mockUsePositions.mockReturnValue({ data: [initialPosition], isLoading: false })

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    const { rerender } = render(
      <QueryClientProvider client={queryClient}>
        <Positions />
      </QueryClientProvider>
    )

    fireEvent.click(screen.getByTestId('close-position-ETH-USD-kraken-live'))
    await userEvent.click(screen.getByRole('button', { name: 'Review Order' }))
    expect(screen.getByRole('button', { name: 'Confirm Order' })).toBeInTheDocument()

    mockUsePositions.mockReturnValue({ data: [], isLoading: false })
    rerender(
      <QueryClientProvider client={queryClient}>
        <Positions />
      </QueryClientProvider>
    )

    expect(screen.queryByRole('button', { name: 'Confirm Order' })).not.toBeInTheDocument()
    expect(screen.getByTestId('close-position-unavailable')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Review Order' })).toBeDisabled()
    expect(mockMutateAsync).not.toHaveBeenCalled()
  })

  it('rejects a close quantity larger than the open short position', async () => {
    const position = positionFromAPI(apiShortPosition({ quantity: -0.75 }))

    mockUsePositions.mockReturnValue({ data: [position], isLoading: false, isError: false })

    renderPositions()
    fireEvent.click(screen.getByTestId('close-position-ETH-USD-kraken-live'))
    fireEvent.change(screen.getByLabelText('Quantity'), { target: { value: '1' } })

    await userEvent.click(screen.getByRole('button', { name: 'Review Order' }))
    expect(
      screen.getByText('Close quantity cannot exceed the open position size.')
    ).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Confirm Order' })).not.toBeInTheDocument()
    expect(mockMutateAsync).not.toHaveBeenCalled()
  })

  it('invalidates an open close review if a different position of the same size replaces the original', async () => {
    const firstPosition = positionFromAPI(
      apiShortPosition({
        public_id: 'pos-short-1',
        position_cycle_public_id: 'cycle-1',
        quantity: -0.75,
      })
    )

    mockUsePositions.mockReturnValue({ data: [firstPosition], isLoading: false, isError: false })

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    const { rerender } = render(
      <QueryClientProvider client={queryClient}>
        <Positions />
      </QueryClientProvider>
    )

    fireEvent.click(screen.getByTestId('close-position-ETH-USD-kraken-live'))
    await userEvent.click(screen.getByRole('button', { name: 'Review Order' }))
    expect(screen.getByRole('button', { name: 'Confirm Order' })).toBeInTheDocument()

    const replacementPosition = positionFromAPI(
      apiShortPosition({
        public_id: 'pos-short-2',
        position_cycle_public_id: 'cycle-2',
        quantity: -0.75,
      })
    )

    mockUsePositions.mockReturnValue({
      data: [replacementPosition],
      isLoading: false,
      isError: false,
    })
    rerender(
      <QueryClientProvider client={queryClient}>
        <Positions />
      </QueryClientProvider>
    )

    expect(screen.queryByRole('button', { name: 'Confirm Order' })).not.toBeInTheDocument()
    expect(screen.getByTestId('close-position-unavailable')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Review Order' })).toBeDisabled()
    expect(mockMutateAsync).not.toHaveBeenCalled()
  })

  it('blocks confirmation when positions fail to load while the close modal is open', async () => {
    const position = positionFromAPI(apiShortPosition({ quantity: -0.75 }))

    mockUsePositions.mockReturnValue({ data: [position], isLoading: false, isError: false })

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    const { rerender } = render(
      <QueryClientProvider client={queryClient}>
        <Positions />
      </QueryClientProvider>
    )

    fireEvent.click(screen.getByTestId('close-position-ETH-USD-kraken-live'))
    await userEvent.click(screen.getByRole('button', { name: 'Review Order' }))
    expect(screen.getByRole('button', { name: 'Confirm Order' })).toBeInTheDocument()

    mockUsePositions.mockReturnValue({ data: [position], isLoading: false, isError: true })
    rerender(
      <QueryClientProvider client={queryClient}>
        <Positions />
      </QueryClientProvider>
    )

    expect(screen.queryByRole('button', { name: 'Confirm Order' })).not.toBeInTheDocument()
    expect(screen.getByTestId('close-position-unavailable')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Review Order' })).toBeDisabled()
    expect(mockMutateAsync).not.toHaveBeenCalled()
  })

  it('tracks the same position cycle across server row public_id updates without invalidating an unchanged review', async () => {
    mockMutateAsync.mockResolvedValueOnce({})
    const initialPosition = positionFromAPI(
      apiShortPosition({
        public_id: 'pos-row-1',
        position_cycle_public_id: 'cycle-1',
        quantity: -0.75,
        average_price: 3200,
      })
    )

    mockUsePositions.mockReturnValue({ data: [initialPosition], isLoading: false, isError: false })

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    const { rerender } = render(
      <QueryClientProvider client={queryClient}>
        <Positions />
      </QueryClientProvider>
    )

    fireEvent.click(screen.getByTestId('close-position-ETH-USD-kraken-live'))
    await userEvent.click(screen.getByRole('button', { name: 'Review Order' }))
    expect(screen.getByRole('button', { name: 'Confirm Order' })).toBeEnabled()

    const rekeyedSameSize = positionFromAPI(
      apiShortPosition({
        public_id: 'pos-row-2',
        position_cycle_public_id: 'cycle-1',
        quantity: -0.75,
        average_price: 3215,
      })
    )

    mockUsePositions.mockReturnValue({ data: [rekeyedSameSize], isLoading: false, isError: false })
    rerender(
      <QueryClientProvider client={queryClient}>
        <Positions />
      </QueryClientProvider>
    )

    expect(screen.queryByTestId('close-position-unavailable')).not.toBeInTheDocument()
    expect(screen.queryByTestId('close-size-changed')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Confirm Order' })).toBeEnabled()

    const rekeyedResized = positionFromAPI(
      apiShortPosition({
        public_id: 'pos-row-3',
        position_cycle_public_id: 'cycle-1',
        quantity: -0.4,
        average_price: 3215,
      })
    )

    mockUsePositions.mockReturnValue({ data: [rekeyedResized], isLoading: false, isError: false })
    rerender(
      <QueryClientProvider client={queryClient}>
        <Positions />
      </QueryClientProvider>
    )

    expect(screen.queryByTestId('close-position-unavailable')).not.toBeInTheDocument()
    expect(screen.getByTestId('close-size-changed')).toBeInTheDocument()
    expect(screen.getByLabelText('Quantity')).toHaveValue(0.4)

    await userEvent.click(screen.getByRole('button', { name: 'Review Order' }))
    await userEvent.click(screen.getByRole('button', { name: 'Confirm Order' }))
    expect(mockMutateAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        wallet_public_id: 'wallet-live-2',
        quantity: 0.4,
        leverage: 2,
        reduce_only: true,
      })
    )
  })
})
