import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import i18n from 'i18next'
import type { ReactNode } from 'react'
import { Orders } from './Orders'
import { formatDateTime } from '../../lib/dateFormat'
import type { AppLocale } from '../../i18n/types'
import type { Order, Execution } from '../../types/entities'

const fmtDt = (d: Date): string => formatDateTime(d, i18n.language as AppLocale)
const mockHasPermission = vi.fn((_permission: string) => true)

vi.mock('../../stores/auth', () => ({
  useAuth: () => ({ hasPermission: mockHasPermission }),
}))
vi.mock('../../hooks/useIsReadOnly', () => ({
  useIsReadOnly: () => false,
}))

vi.mock('../../lib/csvExport', () => ({
  exportToCSV: vi.fn(),
}))

vi.mock('./FuturesKeeperLivePanel', () => ({
  FuturesKeeperLivePanel: () => <div data-testid='futures-keeper-live-panel' />,
}))
vi.mock('./OrderProposals', () => ({
  OrderProposals: () => <div data-testid='order-proposals' />,
}))
vi.mock('./UnplacedOrders', () => ({
  UnplacedOrders: () => <div data-testid='unplaced-orders' />,
}))
vi.mock('./FuturesKeeperRounds', () => ({
  FuturesKeeperRounds: () => <div data-testid='futures-keeper-rounds' />,
}))

vi.mock('./NewOrderModal', () => ({
  NewOrderModal: ({ open, onClose }: { open: boolean; onClose: () => void }) =>
    open ? (
      <button type='button' data-testid='new-order-modal-close' onClick={onClose}>
        close
      </button>
    ) : null,
}))

vi.mock('../../components/ThemeSelect', () => ({
  ThemeSelect: ({
    id,
    value,
    onChange,
    options,
    placeholder,
    className,
    disabled,
  }: {
    id?: string
    value: string
    onChange: (v: string) => void
    options: readonly { value: string; label: string }[]
    placeholder?: string
    className?: string
    disabled?: boolean
  }) => (
    <select
      id={id}
      value={value}
      onChange={e => onChange(e.target.value)}
      className={className}
      disabled={disabled}
    >
      {placeholder && <option value=''>{placeholder}</option>}
      {options.map(opt => (
        <option key={opt.value} value={opt.value}>
          {opt.label}
        </option>
      ))}
    </select>
  ),
}))

const cancelMutate = vi.fn()

vi.mock('../../hooks/queries/orders', () => ({
  useOrders: vi.fn(() => ({
    data: [],
    isLoading: false,
  })),
  useExecutions: vi.fn(() => ({
    data: [],
    isLoading: false,
  })),
  useCancelOrder: vi.fn(() => ({
    mutate: cancelMutate,
    isPending: false,
  })),
}))
const createQueryClient = () =>
  new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  })

const renderWithProviders = (ui: ReactNode) => {
  const queryClient = createQueryClient()

  return render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>)
}

describe('Orders', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockHasPermission.mockReturnValue(true)
  })
  it('renders orders page', () => {
    renderWithProviders(<Orders />)
    expect(screen.getByText(/Orders & Executions/i)).toBeInTheDocument()
  })
  it('shows the orders that were not placed only on the orders tab', async () => {
    renderWithProviders(<Orders />)
    expect(screen.getByTestId('futures-keeper-live-panel')).toBeInTheDocument()
    expect(screen.getByTestId('unplaced-orders')).toBeInTheDocument()
    expect(screen.getByTestId('futures-keeper-rounds')).toBeInTheDocument()
    expect(screen.getByTestId('order-proposals')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /^Executions/ }))
    expect(screen.queryByTestId('futures-keeper-live-panel')).not.toBeInTheDocument()
    expect(screen.queryByTestId('unplaced-orders')).not.toBeInTheDocument()
    expect(screen.queryByTestId('futures-keeper-rounds')).not.toBeInTheDocument()
    expect(screen.queryByTestId('order-proposals')).not.toBeInTheDocument()
  })
  it('displays orders tab', async () => {
    renderWithProviders(<Orders />)
    await waitFor(() => {
      expect(screen.getAllByText(/Orders/i).length).toBeGreaterThan(0)
    })
  })
  it('displays executions tab', async () => {
    renderWithProviders(<Orders />)
    await waitFor(() => {
      const elements = screen.getAllByText(/Executions/i)

      expect(elements[0]).toBeInTheDocument()
    })
  })
  it('shows empty state when no orders', async () => {
    renderWithProviders(<Orders />)
    await waitFor(() => {
      expect(screen.getByText(/Orders & Executions/i)).toBeInTheDocument()
    })
  })
  it('handles undefined data from hooks', async () => {
    const { useOrders, useExecutions } = await import('../../hooks/queries/orders')

    vi.mocked(useOrders).mockReturnValue({
      data: undefined,
      isLoading: false,
      refetch: vi.fn(),
    } as never)
    vi.mocked(useExecutions).mockReturnValue({
      data: undefined,
      isLoading: false,
      refetch: vi.fn(),
    } as never)
    renderWithProviders(<Orders />)
    await waitFor(() => {
      expect(screen.getByText(/Orders & Executions/i)).toBeInTheDocument()
    })
  })
  it('displays orders when data is loaded', async () => {
    const mockOrders: Order[] = [
      {
        sequenceId: 0,
        publicId: 'test-pid',
        timestamp: new Date('2024-01-01T00:00:00Z'),
        sessionId: 'test-sid',
        clientOrderId: '1',
        instrument: 'BTC/USD',
        exchange: 'kraken',
        side: 'buy',
        orderType: 'limit',
        size: 1,
        filledSize: 0,
        price: 50000,
        status: 'open',
        createdAt: new Date('2024-01-01T00:00:00Z'),
        updatedAt: new Date('2024-01-01T00:00:00Z'),
      },
    ]
    const { useOrders } = await import('../../hooks/queries/orders')

    vi.mocked(useOrders).mockReturnValue({
      data: mockOrders,
      isLoading: false,
      refetch: vi.fn(),
    } as never)
    renderWithProviders(<Orders />)
    await waitFor(() => {
      expect(screen.getByText(/Orders & Executions/i)).toBeTruthy()
    })
  })
  it('displays loading state for orders', async () => {
    const { useOrders } = await import('../../hooks/queries/orders')

    vi.mocked(useOrders).mockReturnValue({
      data: [],
      isLoading: true,
      refetch: vi.fn(),
    } as never)
    renderWithProviders(<Orders />)
    await waitFor(() => {
      expect(screen.getAllByTestId('order-card-skeleton').length).toBeGreaterThan(0)
    })
  })
  it('displays executions when data is loaded', async () => {
    const mockExecutions: Execution[] = [
      {
        sequenceId: 0,
        publicId: 'test-pid',
        timestamp: new Date('2024-01-01T00:00:00Z'),
        sessionId: 'test-sid',
        clientOrderId: '1',
        size: 1,
        price: 50000,
        lastSize: 1,
        lastPrice: 50000,
        fee: 25,
        feeAsset: 'USD',
        executedAt: new Date('2024-01-01T00:00:00Z'),
        instrument: 'BTC/USD',
        side: 'buy',
        exchange: 'kraken',
        status: 'filled',
      },
    ]
    const { useExecutions } = await import('../../hooks/queries/orders')

    vi.mocked(useExecutions).mockReturnValue({
      data: mockExecutions,
      isLoading: false,
      refetch: vi.fn(),
    } as never)
    renderWithProviders(<Orders />)
    await waitFor(() => {
      expect(screen.getByText(/Orders & Executions/i)).toBeTruthy()
    })
  })
  it('shows status filter dropdown', async () => {
    renderWithProviders(<Orders />)
    await waitFor(() => {
      expect(screen.getByText('Filter by status:')).toBeTruthy()
    })
  })
  it('shows order count in tab', async () => {
    const mockOrders: Order[] = [
      {
        sequenceId: 0,
        publicId: 'test-pid',
        timestamp: new Date('2024-01-01T00:00:00Z'),
        sessionId: 'test-sid',
        clientOrderId: '1',
        instrument: 'BTC/USD',
        exchange: 'kraken',
        side: 'buy',
        orderType: 'limit',
        size: 1,
        filledSize: 0,
        price: 50000,
        status: 'open',
        createdAt: new Date('2024-01-01T00:00:00Z'),
        updatedAt: new Date('2024-01-01T00:00:00Z'),
      },
    ]
    const { useOrders } = await import('../../hooks/queries/orders')

    vi.mocked(useOrders).mockReturnValue({
      data: mockOrders,
      isLoading: false,
      refetch: vi.fn(),
    } as never)
    renderWithProviders(<Orders />)
    await waitFor(() => {
      expect(screen.getByText(/Orders \(1\)/i)).toBeTruthy()
    })
  })
  it('shows execution count in tab', async () => {
    const mockExecutions: Execution[] = [
      {
        sequenceId: 0,
        publicId: 'test-pid',
        timestamp: new Date('2024-01-01T00:00:00Z'),
        sessionId: 'test-sid',
        clientOrderId: '1',
        size: 1,
        price: 50000,
        lastSize: 1,
        lastPrice: 50000,
        fee: 25,
        feeAsset: 'USD',
        executedAt: new Date('2024-01-01T00:00:00Z'),
        instrument: 'BTC/USD',
        side: 'sell',
        exchange: 'kraken',
        status: 'filled',
      },
    ]
    const { useExecutions } = await import('../../hooks/queries/orders')

    vi.mocked(useExecutions).mockReturnValue({
      data: mockExecutions,
      isLoading: false,
      refetch: vi.fn(),
    } as never)
    renderWithProviders(<Orders />)
    await waitFor(() => {
      expect(screen.getByText(/Executions \(1\)/i)).toBeTruthy()
    })
  })
  it('displays loading state for executions', async () => {
    const { useExecutions } = await import('../../hooks/queries/orders')

    vi.mocked(useExecutions).mockReturnValue({
      data: [],
      isLoading: true,
      refetch: vi.fn(),
    } as never)
    renderWithProviders(<Orders />)
    await waitFor(() => {
      expect(screen.getByText(/Orders & Executions/i)).toBeTruthy()
    })
  })
  it('shows executions loading state when executions tab is active', async () => {
    const user = userEvent.setup()
    const { useExecutions } = await import('../../hooks/queries/orders')

    vi.mocked(useExecutions).mockReturnValue({
      data: [],
      isLoading: true,
      refetch: vi.fn(),
    } as never)
    renderWithProviders(<Orders />)
    const executionsTab = screen.getByRole('button', { name: /Executions/i })

    await user.click(executionsTab)
    await waitFor(() => {
      expect(screen.getAllByTestId('order-card-skeleton').length).toBeGreaterThan(0)
    })
  })
  it('shows empty state for executions', async () => {
    renderWithProviders(<Orders />)
    await waitFor(() => {
      expect(screen.getByText(/Orders & Executions/i)).toBeTruthy()
    })
  })
  it('shows executions empty state when no executions', async () => {
    const user = userEvent.setup()
    const { useOrders, useExecutions } = await import('../../hooks/queries/orders')

    vi.mocked(useOrders).mockReturnValue({
      data: [],
      isLoading: false,
      refetch: vi.fn(),
    } as never)
    vi.mocked(useExecutions).mockReturnValue({
      data: [],
      isLoading: false,
      refetch: vi.fn(),
    } as never)
    renderWithProviders(<Orders />)
    const executionsTab = screen.getByRole('button', { name: /Executions/i })

    await user.click(executionsTab)
    await waitFor(() => {
      expect(screen.getByText(/No executions found/i)).toBeInTheDocument()
    })
  })
  it('renders status filter options', async () => {
    renderWithProviders(<Orders />)
    await waitFor(() => {
      expect(screen.getByText('All Orders')).toBeTruthy()
    })
  })
  it('displays order card with buy side', async () => {
    const mockOrders: Order[] = [
      {
        sequenceId: 0,
        publicId: 'test-pid',
        timestamp: new Date('2024-01-01T00:00:00Z'),
        sessionId: 'test-sid',
        clientOrderId: '1',
        instrument: 'BTC/USD',
        exchange: 'kraken',
        side: 'buy',
        orderType: 'limit',
        size: 1.5,
        filledSize: 0,
        price: 50000,
        status: 'open',
        createdAt: new Date('2024-01-01T00:00:00Z'),
        updatedAt: new Date('2024-01-01T00:00:00Z'),
      },
    ]
    const { useOrders } = await import('../../hooks/queries/orders')

    vi.mocked(useOrders).mockReturnValue({
      data: mockOrders,
      isLoading: false,
      refetch: vi.fn(),
    } as never)
    renderWithProviders(<Orders />)
    await waitFor(() => {
      expect(screen.getByText('BTC/USD')).toBeInTheDocument()
      expect(screen.getByText('Buy')).toBeInTheDocument()
      expect(screen.getByText('50,000.00').parentElement).toHaveTextContent('50,000.00 USD')
    })
  })
  it('displays order card with sell side', async () => {
    const mockOrders: Order[] = [
      {
        sequenceId: 0,
        publicId: 'test-pid',
        timestamp: new Date('2024-01-01T00:00:00Z'),
        sessionId: 'test-sid',
        clientOrderId: '2',
        instrument: 'ETH/USD',
        exchange: 'kraken',
        side: 'sell',
        orderType: 'market',
        size: 2,
        filledSize: 0,
        price: null,
        status: 'filled',
        createdAt: new Date('2024-01-01T00:00:00Z'),
        updatedAt: new Date('2024-01-01T00:00:00Z'),
      },
    ]
    const { useOrders } = await import('../../hooks/queries/orders')

    vi.mocked(useOrders).mockReturnValue({
      data: mockOrders,
      isLoading: false,
      refetch: vi.fn(),
    } as never)
    renderWithProviders(<Orders />)
    await waitFor(() => {
      expect(screen.getByText('Sell')).toBeInTheDocument()
      expect(screen.getAllByText('Market').length).toBeGreaterThan(0)
      expect(screen.getAllByText('Filled').length).toBeGreaterThan(0)
    })
  })
  it.each([
    {
      name: 'displays order with different statuses',
      clientOrderId: '3',
      status: 'cancelled',
      expectedTexts: ['Cancelled'],
    },
    {
      name: 'displays order with new status',
      clientOrderId: '6',
      status: 'new',
      expectedTexts: ['New'],
    },
    {
      name: 'displays rejected order status',
      clientOrderId: '4',
      status: 'rejected',
      expectedTexts: ['Rejected', 'BTC/USD'],
    },
    {
      name: 'displays partially_filled order status',
      clientOrderId: '5',
      status: 'partially_filled',
      expectedTexts: ['Partially Filled'],
    },
  ] satisfies {
    name: string
    clientOrderId: string
    status: Order['status']
    expectedTexts: string[]
  }[])('$name', async ({ clientOrderId, status, expectedTexts }) => {
    const mockOrders: Order[] = [
      {
        sequenceId: 0,
        publicId: 'test-pid',
        timestamp: new Date('2024-01-01T00:00:00Z'),
        sessionId: 'test-sid',
        clientOrderId,
        instrument: 'BTC/USD',
        exchange: 'kraken',
        side: 'buy',
        orderType: 'limit',
        size: 1,
        filledSize: 0,
        price: 45000,
        status,
        createdAt: new Date('2024-01-01T00:00:00Z'),
        updatedAt: null,
      },
    ]
    const { useOrders } = await import('../../hooks/queries/orders')

    vi.mocked(useOrders).mockReturnValue({
      data: mockOrders,
      isLoading: false,
      refetch: vi.fn(),
    } as never)
    renderWithProviders(<Orders />)
    await waitFor(() => {
      expectedTexts.forEach(text => {
        expect(screen.getAllByText(text).length).toBeGreaterThan(0)
      })
    })
  })
  it.each([
    { language: 'en', labels: ['Submitted', 'Pending', 'Pending new', 'Closed', 'Expired'] },
    {
      language: 'pl',
      labels: ['Wysłane', 'Oczekujące', 'Oczekujące na przyjęcie', 'Zamknięte', 'Wygasłe'],
    },
  ])('renders and filters additional wire statuses in $language', async ({ language, labels }) => {
    const statuses = ['submitted', 'pending', 'pending_new', 'closed', 'expired']
    const mockOrders: Order[] = statuses.map(status => ({
      sequenceId: 0,
      publicId: status,
      timestamp: new Date('2024-01-01T00:00:00Z'),
      sessionId: 'test-sid',
      clientOrderId: `cid-${status}`,
      instrument: 'BTC/USD',
      exchange: 'kraken',
      side: 'buy',
      orderType: 'limit',
      size: 1,
      filledSize: 0,
      price: 50000,
      status,
      createdAt: new Date('2024-01-01T00:00:00Z'),
      updatedAt: null,
    }))
    const { useOrders } = await import('../../hooks/queries/orders')

    vi.mocked(useOrders).mockReturnValue({ data: mockOrders, isLoading: false } as never)
    await i18n.changeLanguage(language)

    try {
      renderWithProviders(<Orders />)

      for (const label of labels) {
        expect(screen.getByText(label, { selector: 'span' })).toHaveClass('text-muted-700')
      }

      for (const status of ['closed', 'expired']) {
        expect(screen.queryByTestId(`cancel-order-cid-${status}`)).not.toBeInTheDocument()
      }

      for (const status of ['submitted', 'pending', 'pending_new']) {
        expect(screen.getByTestId(`cancel-order-cid-${status}`)).toBeInTheDocument()
      }

      for (const status of statuses) {
        await userEvent.selectOptions(screen.getByRole('combobox'), status)
        expect(screen.getByText(`cid-${status}`)).toBeInTheDocument()
        expect(screen.getAllByText(/^cid-/)).toHaveLength(1)
      }
    } finally {
      await i18n.changeLanguage('en')
    }
  })

  it.each([
    { language: 'en', label: 'Error' },
    { language: 'pl', label: 'Błąd' },
  ])('renders a localized error order status in $language', async ({ language, label }) => {
    const mockOrders: Order[] = [
      {
        sequenceId: 0,
        publicId: 'error-order',
        timestamp: new Date('2024-01-01T00:00:00Z'),
        sessionId: 'test-sid',
        clientOrderId: 'cid-error',
        instrument: 'BTC/USD',
        exchange: 'kraken',
        side: 'buy',
        orderType: 'limit',
        size: 1,
        filledSize: 0,
        price: 50000,
        status: 'error',
        createdAt: new Date('2024-01-01T00:00:00Z'),
        updatedAt: null,
      },
    ]
    const { useOrders } = await import('../../hooks/queries/orders')

    vi.mocked(useOrders).mockReturnValue({ data: mockOrders, isLoading: false } as never)
    await i18n.changeLanguage(language)

    try {
      renderWithProviders(<Orders />)
      expect(screen.getByText(label, { selector: 'span' })).toBeInTheDocument()
      expect(screen.queryByTestId('cancel-order-cid-error')).not.toBeInTheDocument()
    } finally {
      await i18n.changeLanguage('en')
    }
  })

  it('switches to executions tab and displays execution card', async () => {
    const user = userEvent.setup()
    const mockExecutions: Execution[] = [
      {
        sequenceId: 0,
        publicId: 'test-pid',
        timestamp: new Date('2024-01-01T00:00:00Z'),
        sessionId: 'test-sid',
        clientOrderId: '10',
        size: 1.5,
        price: 50000,
        lastSize: 1.5,
        lastPrice: 50000,
        fee: 25,
        feeAsset: 'USD',
        executedAt: new Date('2024-01-01T12:00:00Z'),
        instrument: 'BTC/USD',
        side: 'buy',
        exchange: 'kraken',
        status: 'filled',
      },
    ]
    const { useExecutions } = await import('../../hooks/queries/orders')

    vi.mocked(useExecutions).mockReturnValue({
      data: mockExecutions,
      isLoading: false,
      refetch: vi.fn(),
    } as never)
    renderWithProviders(<Orders />)
    const executionsTab = screen.getByRole('button', { name: /Executions/i })

    await user.click(executionsTab)
    await waitFor(() => {
      expect(screen.getByText('Order #10')).toBeInTheDocument()
      expect(screen.getByText('50,000.00').parentElement).toHaveTextContent('50,000.00 USD')
      expect(screen.getByText('75,000.00').parentElement).toHaveTextContent('75,000.00 USD')
      expect(screen.getByText('25.00').parentElement).toHaveTextContent('25.00 USD')
    })
  })
  it('distinguishes opposite sides on one pair and shows one order ID per fill', async () => {
    const buy: Execution = {
      sequenceId: 1,
      publicId: 'buy-first',
      timestamp: new Date('2024-01-01T12:00:00Z'),
      sessionId: 'test-sid',
      clientOrderId: 'client-buy',
      instrument: 'BTC-EUR',
      exchange: 'kraken',
      side: 'buy',
      size: 1,
      price: 50000,
      lastSize: 1,
      lastPrice: 50000,
      fee: 1,
      feeAsset: 'EUR',
      status: 'partial',
      executedAt: new Date('2024-01-01T12:00:00Z'),
    }
    const executions: Execution[] = [
      buy,
      { ...buy, sequenceId: 2, publicId: 'buy-final', status: 'filled' },
      {
        ...buy,
        sequenceId: 3,
        publicId: 'sell-fill',
        clientOrderId: 'client-sell',
        side: 'sell',
        status: 'filled',
      },
    ]
    const { useExecutions } = await import('../../hooks/queries/orders')

    vi.mocked(useExecutions).mockReturnValue({ data: executions, isLoading: false } as never)
    await i18n.changeLanguage('pl')

    try {
      renderWithProviders(<Orders />)
      await userEvent.click(screen.getByRole('button', { name: /^Realizacje/ }))

      const cards = screen.getAllByRole('article')

      expect(cards).toHaveLength(3)
      cards.forEach((card, index) => {
        const fill = within(card)
        const isBuy = index < 2
        const orderId = isBuy ? 'client-buy' : 'client-sell'
        const status = index === 0 ? 'Częściowo zrealizowane' : 'ZREALIZOWANE'
        const tone = index === 0 ? 'text-warning-700' : 'text-gain-700'

        expect(fill.getByText('BTC-EUR')).toBeInTheDocument()
        expect(fill.getByText(isBuy ? 'Kup' : 'Sprzedaj')).toHaveClass(
          isBuy ? 'text-rising-700' : 'text-falling-700'
        )
        expect(fill.getByText(orderId, { exact: false })).toHaveTextContent(`Zlecenie #${orderId}`)
        expect(fill.getByText(status)).toHaveClass(tone)
      })
    } finally {
      await i18n.changeLanguage('en')
    }
  })

  it('switches back to orders tab', async () => {
    const user = userEvent.setup()

    renderWithProviders(<Orders />)
    const executionsTab = screen.getByRole('button', { name: /Executions/i })

    await user.click(executionsTab)
    const ordersTab = screen.getByRole('button', { name: /Orders/i })

    await user.click(ordersTab)
    await waitFor(() => {
      expect(screen.getByText('Filter by status:')).toBeInTheDocument()
    })
  })
  it('displays execution card without fees', async () => {
    const user = userEvent.setup()
    const mockExecutions: Execution[] = [
      {
        sequenceId: 0,
        publicId: 'test-pid',
        timestamp: new Date('2024-01-01T00:00:00Z'),
        sessionId: 'test-sid',
        clientOrderId: '20',
        size: 2,
        price: 30000,
        lastSize: 2,
        lastPrice: 30000,
        fee: 0,
        feeAsset: '',
        executedAt: new Date('2024-01-02T12:00:00Z'),
        instrument: 'ETH/USD',
        side: 'sell',
        exchange: 'kraken',
        status: 'filled',
      },
    ]
    const { useExecutions } = await import('../../hooks/queries/orders')

    vi.mocked(useExecutions).mockReturnValue({
      data: mockExecutions,
      isLoading: false,
      refetch: vi.fn(),
    } as never)
    renderWithProviders(<Orders />)
    const executionsTab = screen.getByRole('button', { name: /Executions/i })

    await user.click(executionsTab)
    await waitFor(() => {
      expect(screen.getByText('Order #20')).toBeInTheDocument()
      expect(screen.queryByText(/\$0\.00/)).not.toBeInTheDocument()
    })
  })
  it('filters orders by status', async () => {
    const user = userEvent.setup()
    const mockOrders: Order[] = [
      {
        sequenceId: 0,
        publicId: 'test-pid',
        timestamp: new Date('2024-01-01T00:00:00Z'),
        sessionId: 'test-sid',
        clientOrderId: '1',
        instrument: 'BTC/USD',
        exchange: 'kraken',
        side: 'buy',
        orderType: 'limit',
        size: 1,
        filledSize: 0,
        price: 50000,
        status: 'open',
        createdAt: new Date('2024-01-01T00:00:00Z'),
        updatedAt: null,
      },
      {
        sequenceId: 0,
        publicId: 'test-pid',
        timestamp: new Date('2024-01-01T00:00:00Z'),
        sessionId: 'test-sid',
        clientOrderId: '2',
        instrument: 'ETH/USD',
        exchange: 'kraken',
        side: 'sell',
        orderType: 'market',
        size: 2,
        filledSize: 0,
        price: null,
        status: 'filled',
        createdAt: new Date('2024-01-01T00:00:00Z'),
        updatedAt: null,
      },
    ]
    const { useOrders } = await import('../../hooks/queries/orders')

    vi.mocked(useOrders).mockReturnValue({
      data: mockOrders,
      isLoading: false,
      refetch: vi.fn(),
    } as never)
    renderWithProviders(<Orders />)
    await waitFor(() => {
      expect(screen.getByText('BTC/USD')).toBeInTheDocument()
      expect(screen.getByText('ETH/USD')).toBeInTheDocument()
    })
    const statusSelect = screen.getByRole('combobox')

    await user.selectOptions(statusSelect, 'filled')
    await waitFor(() => {
      expect(screen.queryByText('BTC/USD')).not.toBeInTheDocument()
      expect(screen.getByText('ETH/USD')).toBeInTheDocument()
    })
  })
  it('shows filtered empty state for orders', async () => {
    const user = userEvent.setup()
    const { useOrders, useExecutions } = await import('../../hooks/queries/orders')

    vi.mocked(useOrders).mockReturnValue({
      data: [],
      isLoading: false,
      refetch: vi.fn(),
    } as never)
    vi.mocked(useExecutions).mockReturnValue({
      data: [],
      isLoading: false,
      refetch: vi.fn(),
    } as never)
    renderWithProviders(<Orders />)
    const statusSelect = screen.getByRole('combobox')

    await user.selectOptions(statusSelect, 'filled')
    await waitFor(() => {
      expect(screen.getByText('No filled orders')).toBeInTheDocument()
    })
  })
  it('translates the status in the Polish filtered empty state', async () => {
    const user = userEvent.setup()
    const { useOrders, useExecutions } = await import('../../hooks/queries/orders')

    vi.mocked(useOrders).mockReturnValue({
      data: [],
      isLoading: false,
      refetch: vi.fn(),
    } as never)
    vi.mocked(useExecutions).mockReturnValue({
      data: [],
      isLoading: false,
      refetch: vi.fn(),
    } as never)
    await i18n.changeLanguage('pl')

    try {
      renderWithProviders(<Orders />)
      await user.selectOptions(screen.getByRole('combobox'), 'open')
      await waitFor(() => {
        expect(screen.getByText('Brak zleceń o statusie otwarte')).toBeInTheDocument()
      })
    } finally {
      await i18n.changeLanguage('en')
    }
  })
  it('displays order with rejected status', async () => {
    const mockOrders: Order[] = [
      {
        sequenceId: 0,
        publicId: 'test-pid',
        timestamp: new Date('2024-01-01T00:00:00Z'),
        sessionId: 'test-sid',
        clientOrderId: '1',
        instrument: 'BTC/USD',
        exchange: 'kraken',
        side: 'buy',
        orderType: 'limit',
        size: 1,
        filledSize: 0,
        price: 50000,
        status: 'rejected',
        createdAt: new Date('2024-01-01T00:00:00Z'),
        updatedAt: new Date('2024-01-01T00:00:00Z'),
      },
    ]
    const { useOrders } = await import('../../hooks/queries/orders')

    vi.mocked(useOrders).mockReturnValue({
      data: mockOrders,
      isLoading: false,
      refetch: vi.fn(),
    } as never)
    renderWithProviders(<Orders />)
    await waitFor(() => {
      expect(screen.getByText('BTC/USD')).toBeInTheDocument()
      expect(screen.getAllByText('Rejected').length).toBeGreaterThan(0)
    })
  })
  it('displays order with error status', async () => {
    const mockOrders: Order[] = [
      {
        sequenceId: 0,
        publicId: 'test-pid',
        timestamp: new Date('2024-01-01T00:00:00Z'),
        sessionId: 'test-sid',
        clientOrderId: '1',
        instrument: 'ETH/USD',
        exchange: 'kraken',
        side: 'sell',
        orderType: 'market',
        size: 2,
        filledSize: 0,
        price: null,
        status: 'rejected',
        createdAt: new Date('2024-01-01T00:00:00Z'),
        updatedAt: new Date('2024-01-01T00:00:00Z'),
      },
    ]
    const { useOrders } = await import('../../hooks/queries/orders')

    vi.mocked(useOrders).mockReturnValue({
      data: mockOrders,
      isLoading: false,
      refetch: vi.fn(),
    } as never)
    renderWithProviders(<Orders />)
    await waitFor(() => {
      expect(screen.getByText('ETH/USD')).toBeInTheDocument()
      expect(screen.getAllByText('Rejected').length).toBeGreaterThan(0)
    })
  })
  it('displays order with partially_filled status', async () => {
    const mockOrders: Order[] = [
      {
        sequenceId: 0,
        publicId: 'test-pid',
        timestamp: new Date('2024-01-01T00:00:00Z'),
        sessionId: 'test-sid',
        clientOrderId: '1',
        instrument: 'SOL/USD',
        exchange: 'kraken',
        side: 'buy',
        orderType: 'limit',
        size: 10,
        filledSize: 0,
        price: 100,
        status: 'partially_filled',
        createdAt: new Date('2024-01-01T00:00:00Z'),
        updatedAt: new Date('2024-01-01T00:00:00Z'),
      },
    ]
    const { useOrders } = await import('../../hooks/queries/orders')

    vi.mocked(useOrders).mockReturnValue({
      data: mockOrders,
      isLoading: false,
      refetch: vi.fn(),
    } as never)
    renderWithProviders(<Orders />)
    await waitFor(() => {
      expect(screen.getByText('SOL/USD')).toBeInTheDocument()
      expect(screen.getAllByText('Partially Filled').length).toBeGreaterThan(0)
    })
  })
  it('shows N/A when order created_at is missing', async () => {
    const mockOrders = [
      {
        sequenceId: 0,
        publicId: 'test-pid',
        timestamp: new Date('2024-01-01T00:00:00Z'),
        sessionId: 'test-sid',
        clientOrderId: '7',
        instrument: 'BTC/USD',
        exchange: 'kraken',
        side: 'buy' as const,
        orderType: 'limit' as const,
        size: 1,
        filledSize: 0,
        price: 45000,
        status: 'open' as const,
        createdAt: null as unknown as Date,
        updatedAt: null,
      },
    ]
    const { useOrders } = await import('../../hooks/queries/orders')

    vi.mocked(useOrders).mockReturnValue({
      data: mockOrders,
      isLoading: false,
      refetch: vi.fn(),
    } as never)
    renderWithProviders(<Orders />)
    await waitFor(() => {
      expect(screen.getByText('N/A')).toBeInTheDocument()
    })
  })
  it('displays order with unknown status using default styling', async () => {
    const mockOrders: Order[] = [
      {
        sequenceId: 0,
        publicId: 'test-pid',
        timestamp: new Date('2024-01-01T00:00:00Z'),
        sessionId: 'test-sid',
        clientOrderId: '1',
        instrument: 'DOGE/USD',
        exchange: 'kraken',
        side: 'buy',
        orderType: 'limit',
        size: 100,
        filledSize: 0,
        price: 0.1,
        status: 'unknown_status',
        createdAt: new Date('2024-01-01T00:00:00Z'),
        updatedAt: null,
      },
    ]
    const { useOrders } = await import('../../hooks/queries/orders')

    vi.mocked(useOrders).mockReturnValue({
      data: mockOrders,
      isLoading: false,
      refetch: vi.fn(),
    } as never)
    renderWithProviders(<Orders />)
    await waitFor(() => {
      expect(screen.getByText('DOGE/USD')).toBeInTheDocument()
      expect(screen.getByText('unknown_status')).toBeInTheDocument()
    })
  })
  it('shows N/A when order side is null', async () => {
    const mockOrders: Order[] = [
      {
        sequenceId: 0,
        publicId: 'test-pid',
        timestamp: new Date('2024-01-01T00:00:00Z'),
        sessionId: 'test-sid',
        clientOrderId: '8',
        instrument: 'LTC/USD',
        exchange: 'kraken',
        side: null as unknown as Order['side'],
        orderType: 'market',
        size: 5,
        filledSize: 0,
        price: null,
        status: 'open',
        createdAt: new Date('2024-01-01T00:00:00Z'),
        updatedAt: null,
      },
    ]
    const { useOrders } = await import('../../hooks/queries/orders')

    vi.mocked(useOrders).mockReturnValue({
      data: mockOrders,
      isLoading: false,
      refetch: vi.fn(),
    } as never)
    renderWithProviders(<Orders />)
    await waitFor(() => {
      expect(screen.getByText('LTC/USD')).toBeInTheDocument()
      expect(screen.getByText('N/A')).toBeInTheDocument()
    })
  })
  it('shows formatted date when execution executedAt is present', async () => {
    const user = userEvent.setup()
    const executedDate = new Date('2024-01-01T00:00:00Z')
    const mockExecutions: Execution[] = [
      {
        sequenceId: 0,
        publicId: 'test-pid',
        timestamp: new Date('2024-01-01T00:00:00Z'),
        sessionId: 'test-sid',
        clientOrderId: '200',
        size: 1,
        price: 40000,
        lastSize: 1,
        lastPrice: 40000,
        fee: 10,
        feeAsset: 'USD',
        executedAt: executedDate,
        instrument: 'BTC/USD',
        side: 'buy',
        exchange: 'kraken',
        status: 'filled',
      },
    ]
    const { useExecutions } = await import('../../hooks/queries/orders')

    vi.mocked(useExecutions).mockReturnValue({
      data: mockExecutions,
      isLoading: false,
      refetch: vi.fn(),
    } as never)
    renderWithProviders(<Orders />)
    const executionsTab = screen.getByRole('button', { name: /Executions/i })

    await user.click(executionsTab)
    await waitFor(() => {
      expect(screen.getByText('Order #200')).toBeInTheDocument()
      expect(screen.getByText(fmtDt(executedDate))).toBeInTheDocument()
    })
  })
  it('exports orders to CSV when export button clicked', async () => {
    const { exportToCSV } = await import('../../lib/csvExport')
    const user = userEvent.setup()
    const mockOrders: Order[] = [
      {
        sequenceId: 0,
        publicId: 'test-pid',
        timestamp: new Date('2024-01-01T00:00:00Z'),
        sessionId: 'test-sid',
        clientOrderId: '1',
        instrument: 'BTC/USD',
        exchange: 'kraken',
        side: 'buy',
        orderType: 'limit',
        size: 1.5,
        filledSize: 0,
        price: 50000,
        status: 'open',
        createdAt: new Date('2024-01-01T00:00:00Z'),
        updatedAt: null,
      },
    ]
    const { useOrders } = await import('../../hooks/queries/orders')

    vi.mocked(useOrders).mockReturnValue({
      data: mockOrders,
      isLoading: false,
      refetch: vi.fn(),
    } as never)
    renderWithProviders(<Orders />)
    await waitFor(() => {
      expect(screen.getByText('BTC/USD')).toBeInTheDocument()
    })
    const exportButton = screen.getByRole('button', { name: /Export CSV/i })

    await user.click(exportButton)
    expect(exportToCSV).toHaveBeenCalledWith(
      'orders.csv',
      [
        'Instrument',
        'Side',
        'Type',
        'Status',
        'Quantity',
        'Price',
        'Leverage',
        'Reduce Only',
        'Created',
        'Ignored in paper trading',
      ],
      expect.arrayContaining([expect.arrayContaining(['BTC/USD', 'buy', 'limit', 'open'])])
    )
  })
  it('exports executions to CSV when export button clicked on executions tab', async () => {
    const { exportToCSV } = await import('../../lib/csvExport')
    const user = userEvent.setup()
    const mockExecutions: Execution[] = [
      {
        sequenceId: 0,
        publicId: 'test-pid',
        timestamp: new Date('2024-01-01T00:00:00Z'),
        sessionId: 'test-sid',
        clientOrderId: 'client-10',
        size: 1.5,
        price: 50000,
        lastSize: 1.5,
        lastPrice: 50000,
        fee: 25,
        feeAsset: 'USD',
        executedAt: new Date('2024-01-01T12:00:00Z'),
        instrument: 'BTC/USD',
        side: 'buy',
        exchange: 'kraken',
        status: 'filled',
      },
    ]
    const { useExecutions } = await import('../../hooks/queries/orders')

    vi.mocked(useExecutions).mockReturnValue({
      data: mockExecutions,
      isLoading: false,
      refetch: vi.fn(),
    } as never)
    renderWithProviders(<Orders />)
    const executionsTab = screen.getByRole('button', { name: /Executions/i })

    await user.click(executionsTab)
    await waitFor(() => {
      expect(screen.getByText('Order #client-10')).toBeInTheDocument()
    })
    const exportButton = screen.getByRole('button', { name: /Export CSV/i })

    await user.click(exportButton)
    expect(exportToCSV).toHaveBeenCalledWith(
      'executions.csv',
      ['Order ID', 'Instrument', 'Side', 'Size', 'Price', 'Total', 'Fee', 'Fee Asset', 'Executed'],
      expect.arrayContaining([expect.arrayContaining(['client-10', 'BTC/USD', 'buy'])])
    )
  })
  it('exports orders with null fields using fallback values', async () => {
    const { exportToCSV } = await import('../../lib/csvExport')
    const user = userEvent.setup()
    const mockOrders: Order[] = [
      {
        sequenceId: 0,
        publicId: 'test-pid',
        timestamp: new Date('2024-01-01T00:00:00Z'),
        sessionId: 'test-sid',
        clientOrderId: '9',
        instrument: 'ETH/USD',
        exchange: 'kraken',
        side: null as unknown as Order['side'],
        orderType: 'market',
        size: 2,
        filledSize: 0,
        price: null,
        status: 'open',
        createdAt: null as unknown as Date,
        updatedAt: null,
      },
    ]
    const { useOrders } = await import('../../hooks/queries/orders')

    vi.mocked(useOrders).mockReturnValue({
      data: mockOrders,
      isLoading: false,
      refetch: vi.fn(),
    } as never)
    renderWithProviders(<Orders />)
    await waitFor(() => {
      expect(screen.getByText('ETH/USD')).toBeInTheDocument()
    })
    const exportButton = screen.getByRole('button', { name: /Export CSV/i })

    await user.click(exportButton)
    expect(exportToCSV).toHaveBeenCalledWith(
      'orders.csv',
      [
        'Instrument',
        'Side',
        'Type',
        'Status',
        'Quantity',
        'Price',
        'Leverage',
        'Reduce Only',
        'Created',
        'Ignored in paper trading',
      ],
      [['ETH/USD', '', 'market', 'open', '2', 'Market', '', 'false', '', '']]
    )
  })
  it('exports executions with zero fee and null feeAsset', async () => {
    const { exportToCSV } = await import('../../lib/csvExport')
    const user = userEvent.setup()
    const executedDate = new Date('2024-01-01T00:00:00Z')
    const mockExecutions: Execution[] = [
      {
        sequenceId: 0,
        publicId: 'test-pid',
        timestamp: new Date('2024-01-01T00:00:00Z'),
        sessionId: 'test-sid',
        clientOrderId: 'client-20',
        size: 1,
        price: 30000,
        lastSize: 1,
        lastPrice: 30000,
        fee: 0,
        feeAsset: null as unknown as string,
        executedAt: executedDate,
        instrument: 'BTC/USD',
        side: 'sell',
        exchange: 'kraken',
        status: 'filled',
      },
    ]
    const { useExecutions } = await import('../../hooks/queries/orders')

    vi.mocked(useExecutions).mockReturnValue({
      data: mockExecutions,
      isLoading: false,
      refetch: vi.fn(),
    } as never)
    renderWithProviders(<Orders />)
    const executionsTab = screen.getByRole('button', { name: /Executions/i })

    await user.click(executionsTab)
    await waitFor(() => {
      expect(screen.getByText('Order #client-20')).toBeInTheDocument()
    })
    const exportButton = screen.getByRole('button', { name: /Export CSV/i })

    await user.click(exportButton)
    expect(exportToCSV).toHaveBeenCalledWith(
      'executions.csv',
      ['Order ID', 'Instrument', 'Side', 'Size', 'Price', 'Total', 'Fee', 'Fee Asset', 'Executed'],
      [['client-20', 'BTC/USD', 'sell', '1', '30000', '30000', '0', '', fmtDt(executedDate)]]
    )
  })
  it('renders leverage badge when order.leverage is set', async () => {
    const mockOrders: Order[] = [
      {
        sequenceId: 0,
        publicId: 'test-pid',
        timestamp: new Date('2024-01-01T00:00:00Z'),
        sessionId: 'test-sid',
        clientOrderId: 'lev-1',
        instrument: 'BTC/USD',
        exchange: 'kraken',
        side: 'sell',
        orderType: 'limit',
        size: 1,
        filledSize: 0,
        price: 50000,
        status: 'open',
        createdAt: new Date('2024-01-01T00:00:00Z'),
        updatedAt: null,
        leverage: 3,
        reduceOnly: false,
      },
    ]
    const { useOrders } = await import('../../hooks/queries/orders')

    vi.mocked(useOrders).mockReturnValue({
      data: mockOrders,
      isLoading: false,
      refetch: vi.fn(),
    } as never)
    renderWithProviders(<Orders />)
    await waitFor(() => {
      expect(screen.getByTestId('order-leverage-lev-1')).toHaveTextContent('3x')
    })
    expect(screen.queryByTestId('order-reduce-only-lev-1')).not.toBeInTheDocument()
  })
  it('renders reduce-only badge when order.reduceOnly is true', async () => {
    const mockOrders: Order[] = [
      {
        sequenceId: 0,
        publicId: 'test-pid',
        timestamp: new Date('2024-01-01T00:00:00Z'),
        sessionId: 'test-sid',
        clientOrderId: 'ro-1',
        instrument: 'BTC/USD',
        exchange: 'kraken',
        side: 'buy',
        orderType: 'limit',
        size: 1,
        filledSize: 0,
        price: 50000,
        status: 'open',
        createdAt: new Date('2024-01-01T00:00:00Z'),
        updatedAt: null,
        leverage: 5,
        reduceOnly: true,
      },
    ]
    const { useOrders } = await import('../../hooks/queries/orders')

    vi.mocked(useOrders).mockReturnValue({
      data: mockOrders,
      isLoading: false,
      refetch: vi.fn(),
    } as never)
    renderWithProviders(<Orders />)
    await waitFor(() => {
      expect(screen.getByTestId('order-leverage-ro-1')).toHaveTextContent('5x')
      expect(screen.getByTestId('order-reduce-only-ro-1')).toHaveTextContent('REDUCE-ONLY')
    })
  })
  it.each(['live', 'paper'] as const)(
    'does not invent modifiers for a %s cash order',
    async mode => {
      const mockOrders: Order[] = [
        {
          sequenceId: 0,
          publicId: 'test-pid',
          timestamp: new Date('2024-01-01T00:00:00Z'),
          sessionId: 'test-sid',
          clientOrderId: 'spot-1',
          instrument: 'BTC/USD',
          mode,
          exchange: 'kraken',
          side: 'buy',
          orderType: 'limit',
          size: 1,
          filledSize: 0,
          price: 50000,
          status: 'open',
          createdAt: new Date('2024-01-01T00:00:00Z'),
          updatedAt: null,
        },
      ]
      const { useOrders } = await import('../../hooks/queries/orders')

      vi.mocked(useOrders).mockReturnValue({
        data: mockOrders,
        isLoading: false,
        refetch: vi.fn(),
      } as never)
      renderWithProviders(<Orders />)
      await waitFor(() => {
        expect(screen.getByText('BTC/USD')).toBeInTheDocument()
      })
      expect(screen.queryByTestId('order-leverage-spot-1')).not.toBeInTheDocument()
      expect(screen.queryByTestId('order-reduce-only-spot-1')).not.toBeInTheDocument()
      expect(screen.queryByTestId('order-post-only-spot-1')).not.toBeInTheDocument()
    }
  )
  it('exports orders CSV with leverage and reduce_only columns', async () => {
    const { exportToCSV } = await import('../../lib/csvExport')
    const user = userEvent.setup()
    const created = new Date('2024-01-01T00:00:00Z')
    const mockOrders: Order[] = [
      {
        sequenceId: 0,
        publicId: 'test-pid',
        timestamp: created,
        sessionId: 'test-sid',
        clientOrderId: 'lev-csv',
        instrument: 'BTC/USD',
        exchange: 'kraken',
        side: 'sell',
        orderType: 'limit',
        size: 1.5,
        filledSize: 0,
        price: 50000,
        status: 'open',
        createdAt: created,
        updatedAt: null,
        leverage: 4,
        reduceOnly: true,
      },
    ]
    const { useOrders } = await import('../../hooks/queries/orders')

    vi.mocked(useOrders).mockReturnValue({
      data: mockOrders,
      isLoading: false,
      refetch: vi.fn(),
    } as never)
    renderWithProviders(<Orders />)
    await waitFor(() => {
      expect(screen.getByText('BTC/USD')).toBeInTheDocument()
    })
    const exportButton = screen.getByRole('button', { name: /Export CSV/i })

    await user.click(exportButton)
    expect(exportToCSV).toHaveBeenCalledWith(
      'orders.csv',
      [
        'Instrument',
        'Side',
        'Type',
        'Status',
        'Quantity',
        'Price',
        'Leverage',
        'Reduce Only',
        'Created',
        'Ignored in paper trading',
      ],
      [['BTC/USD', 'sell', 'limit', 'open', '1.5', '50000', '4', 'true', fmtDt(created), '']]
    )
  })

  it.each([
    {
      description: 'explicit wire disclosure',
      paperTerms: {
        inertFlags: ['leverage', 'post_only', 'reduce_only'],
        postOnly: true,
      } satisfies Partial<Order>,
      ignored: 'leverage, post_only, reduce_only',
    },
    {
      description: 'authoritative explicit flags on a paper order',
      paperTerms: {
        mode: 'paper',
        postOnly: true,
        inertFlags: ['post_only'],
      } satisfies Partial<Order>,
      ignored: 'post_only',
    },
    {
      description: 'legacy paper mode',
      paperTerms: { mode: 'paper' } satisfies Partial<Order>,
      ignored: 'leverage, reduce_only',
    },
    {
      description: 'legacy paper exchange',
      paperTerms: { exchange: 'paper', postOnly: true, inertFlags: [] } satisfies Partial<Order>,
      ignored: 'leverage, post_only, reduce_only',
    },
  ])(
    'discloses ignored paper terms on the order card and in CSV for $description',
    async ({ paperTerms, ignored }) => {
      const { exportToCSV } = await import('../../lib/csvExport')
      const { useOrders } = await import('../../hooks/queries/orders')
      const user = userEvent.setup()
      const created = new Date('2024-01-01T00:00:00Z')
      const order: Order = {
        sequenceId: 0,
        publicId: 'paper-disclosure',
        timestamp: created,
        sessionId: 'test-sid',
        clientOrderId: 'paper-1',
        instrument: 'ETH/EUR',
        exchange: 'kraken',
        side: 'sell',
        orderType: 'limit',
        size: 0.01,
        filledSize: 0,
        price: 2000,
        status: 'open',
        createdAt: created,
        leverage: 2,
        reduceOnly: true,
        ...paperTerms,
      }

      vi.mocked(useOrders).mockReturnValue({
        data: [order],
        isLoading: false,
        refetch: vi.fn(),
      } as never)
      renderWithProviders(<Orders />)

      expect(await screen.findByTestId('order-leverage-paper-1')).toHaveTextContent(
        ignored.includes('leverage') ? '2x · Ignored in paper trading' : /^2x$/
      )
      expect(screen.getByTestId('order-reduce-only-paper-1')).toHaveTextContent(
        ignored.includes('reduce_only') ? 'REDUCE-ONLY · Ignored in paper trading' : /^REDUCE-ONLY$/
      )

      if (ignored.includes('post_only')) {
        expect(screen.getByTestId('order-post-only-paper-1')).toHaveTextContent(
          'Maker only · Ignored in paper trading'
        )
      } else {
        expect(screen.queryByTestId('order-post-only-paper-1')).not.toBeInTheDocument()
      }

      await user.click(screen.getByRole('button', { name: /Export CSV/i }))
      expect(exportToCSV).toHaveBeenCalledWith(
        'orders.csv',
        expect.arrayContaining(['Leverage', 'Reduce Only', 'Ignored in paper trading']),
        [['ETH/EUR', 'sell', 'limit', 'open', '0.01', '2000', '2', 'true', fmtDt(created), ignored]]
      )
    }
  )

  it('writes raw dot-decimal order numbers in the CSV', async () => {
    const { exportToCSV } = await import('../../lib/csvExport')
    const user = userEvent.setup()
    const created = new Date('2024-01-01T00:00:00Z')
    const mockOrders: Order[] = [
      {
        sequenceId: 0,
        publicId: 'test-pid',
        timestamp: created,
        sessionId: 'test-sid',
        clientOrderId: 'raw-csv',
        instrument: 'XRP/EUR',
        exchange: 'kraken',
        side: 'buy',
        orderType: 'limit',
        size: 9.99999993923e-9,
        filledSize: 0,
        price: 12345.67,
        status: 'open',
        createdAt: created,
        updatedAt: null,
      },
    ]
    const { useOrders } = await import('../../hooks/queries/orders')

    await i18n.changeLanguage('pl')

    try {
      vi.mocked(useOrders).mockReturnValue({
        data: mockOrders,
        isLoading: false,
        refetch: vi.fn(),
      } as never)
      renderWithProviders(<Orders />)
      await waitFor(() => {
        expect(screen.getByText('XRP/EUR')).toBeInTheDocument()
      })
      await user.click(screen.getByRole('button', { name: /Eksportuj CSV|Export CSV/i }))
      const rows = vi.mocked(exportToCSV).mock.calls[0]?.[2]

      expect(rows?.[0]?.[4]).toBe('0.00000000999999993923')
      expect(rows?.[0]?.[5]).toBe('12345.67')
      expect(rows?.[0]?.join(' ')).not.toContain('≈')
      expect(rows?.[0]?.[4]).not.toContain(',')
      expect(rows?.[0]?.[5]).not.toContain(',')
    } finally {
      await i18n.changeLanguage('en')
    }
  })

  it('shows New Order button and opens modal on click', async () => {
    renderWithProviders(<Orders />)
    const button = screen.getByText('New Order')

    expect(button).toBeInTheDocument()
    await userEvent.click(button)
    const closeBtn = await screen.findByTestId('new-order-modal-close')

    await userEvent.click(closeBtn)
    await waitFor(() => {
      expect(screen.queryByTestId('new-order-modal-close')).not.toBeInTheDocument()
    })
  })

  it('evaluates order creation independently from cancellation permission', () => {
    mockHasPermission.mockImplementation(permission => permission !== 'create:orders')
    renderWithProviders(<Orders />)

    expect(screen.queryByText('New Order')).not.toBeInTheDocument()
  })

  it('renders cancel button on non-terminal order and invokes mutation', async () => {
    const mockOrders: Order[] = [
      {
        sequenceId: 0,
        publicId: 'test-pid',
        timestamp: new Date('2024-01-01T00:00:00Z'),
        sessionId: 'test-sid',
        clientOrderId: 'cid-open',
        instrument: 'BTC/USD',
        exchange: 'kraken',
        side: 'buy',
        orderType: 'limit',
        size: 1,
        filledSize: 0,
        price: 50000,
        status: 'open',
        createdAt: new Date('2024-01-01T00:00:00Z'),
        updatedAt: null,
      },
    ]
    const { useOrders } = await import('../../hooks/queries/orders')

    vi.mocked(useOrders).mockReturnValue({
      data: mockOrders,
      isLoading: false,
      refetch: vi.fn(),
    } as never)
    renderWithProviders(<Orders />)
    const cancelBtn = await screen.findByTestId('cancel-order-cid-open')

    await userEvent.click(cancelBtn)
    expect(cancelMutate).toHaveBeenCalledWith('cid-open')
  })

  it('keeps open orders visible but hides cancel without cancel:orders', async () => {
    mockHasPermission.mockImplementation(permission => permission !== 'cancel:orders')
    const mockOrders: Order[] = [
      {
        sequenceId: 0,
        publicId: 'test-pid',
        timestamp: new Date('2024-01-01T00:00:00Z'),
        sessionId: 'test-sid',
        clientOrderId: 'cid-readonly',
        instrument: 'BTC/USD',
        exchange: 'kraken',
        side: 'buy',
        orderType: 'limit',
        size: 1,
        filledSize: 0,
        price: 50000,
        status: 'open',
        createdAt: new Date('2024-01-01T00:00:00Z'),
        updatedAt: null,
      },
    ]
    const { useOrders } = await import('../../hooks/queries/orders')

    vi.mocked(useOrders).mockReturnValue({ data: mockOrders, isLoading: false } as never)
    renderWithProviders(<Orders />)

    await screen.findByText('BTC/USD')
    expect(screen.queryByTestId('cancel-order-cid-readonly')).not.toBeInTheDocument()
    expect(screen.getByText('New Order')).toBeInTheDocument()
    expect(cancelMutate).not.toHaveBeenCalled()
  })

  it('rechecks order permissions before already-rendered controls execute', async () => {
    const mockOrders: Order[] = [
      {
        sequenceId: 0,
        publicId: 'test-pid',
        timestamp: new Date('2024-01-01T00:00:00Z'),
        sessionId: 'test-sid',
        clientOrderId: 'cid-revoked',
        instrument: 'BTC/USD',
        exchange: 'kraken',
        side: 'buy',
        orderType: 'limit',
        size: 1,
        filledSize: 0,
        price: 50000,
        status: 'open',
        createdAt: new Date('2024-01-01T00:00:00Z'),
        updatedAt: null,
      },
    ]
    const { useOrders } = await import('../../hooks/queries/orders')

    vi.mocked(useOrders).mockReturnValue({ data: mockOrders, isLoading: false } as never)
    renderWithProviders(<Orders />)
    const cancelButton = await screen.findByTestId('cancel-order-cid-revoked')
    const createButton = screen.getByText('New Order')

    mockHasPermission.mockReturnValue(false)
    await userEvent.click(cancelButton)
    await userEvent.click(createButton)

    expect(cancelMutate).not.toHaveBeenCalled()
    expect(screen.queryByTestId('new-order-modal-close')).not.toBeInTheDocument()
  })

  it('hides cancel button on terminal order statuses', async () => {
    const mockOrders: Order[] = [
      {
        sequenceId: 0,
        publicId: 'test-pid',
        timestamp: new Date('2024-01-01T00:00:00Z'),
        sessionId: 'test-sid',
        clientOrderId: 'cid-filled',
        instrument: 'BTC/USD',
        exchange: 'kraken',
        side: 'buy',
        orderType: 'limit',
        size: 1,
        filledSize: 1,
        price: 50000,
        status: 'filled',
        createdAt: new Date('2024-01-01T00:00:00Z'),
        updatedAt: null,
      },
    ]
    const { useOrders } = await import('../../hooks/queries/orders')

    vi.mocked(useOrders).mockReturnValue({
      data: mockOrders,
      isLoading: false,
      refetch: vi.fn(),
    } as never)
    renderWithProviders(<Orders />)
    await waitFor(() => {
      expect(screen.getAllByText('Filled').length).toBeGreaterThan(0)
    })
    expect(screen.queryByTestId('cancel-order-cid-filled')).not.toBeInTheDocument()
  })

  it.each([
    { language: 'en', label: 'Cancelled' },
    { language: 'pl', label: 'Anulowane' },
  ])('localizes canceled and filters both spellings in $language', async ({ language, label }) => {
    const mockOrders: Order[] = [
      {
        sequenceId: 0,
        publicId: 'test-pid',
        timestamp: new Date('2024-01-01T00:00:00Z'),
        sessionId: 'test-sid',
        clientOrderId: 'cid-canceled',
        instrument: 'BTC/USD',
        exchange: 'kraken',
        side: 'buy',
        orderType: 'limit',
        size: 1,
        filledSize: 0,
        price: 50000,
        status: 'canceled',
        createdAt: new Date('2024-01-01T00:00:00Z'),
        updatedAt: null,
      },
    ]
    const { useOrders } = await import('../../hooks/queries/orders')

    const canceledOrder = mockOrders[0] as Order

    mockOrders.push(
      { ...canceledOrder, clientOrderId: 'cid-cancelled', status: 'cancelled' },
      { ...canceledOrder, clientOrderId: 'cid-open', status: 'open' }
    )
    vi.mocked(useOrders).mockReturnValue({
      data: mockOrders,
      isLoading: false,
      refetch: vi.fn(),
    } as never)
    await i18n.changeLanguage(language)

    try {
      renderWithProviders(<Orders />)
      expect(screen.getAllByText(label, { selector: 'span' })).toHaveLength(2)
      expect(screen.queryByText('canceled')).not.toBeInTheDocument()
      expect(screen.queryByTestId('cancel-order-cid-canceled')).not.toBeInTheDocument()
      expect(screen.queryByTestId('cancel-order-cid-cancelled')).not.toBeInTheDocument()
      expect(screen.getByText('cid-open')).toBeInTheDocument()
      expect(screen.queryByRole('option', { name: 'canceled' })).not.toBeInTheDocument()
      expect(screen.getAllByRole('option', { name: label })).toHaveLength(1)

      await userEvent.selectOptions(screen.getByRole('combobox'), 'cancelled')

      expect(screen.getByText('cid-canceled')).toBeInTheDocument()
      expect(screen.getByText('cid-cancelled')).toBeInTheDocument()
      expect(screen.queryByText('cid-open')).not.toBeInTheDocument()
      expect(screen.getAllByText(label, { selector: 'span' })).toHaveLength(2)
      expect(mockOrders.map(order => order.status)).toEqual(['canceled', 'cancelled', 'open'])
    } finally {
      await i18n.changeLanguage('en')
    }
  })

  it('hides cancel button on closed status (venue spelling)', async () => {
    const mockOrders: Order[] = [
      {
        sequenceId: 0,
        publicId: 'test-pid',
        timestamp: new Date('2024-01-01T00:00:00Z'),
        sessionId: 'test-sid',
        clientOrderId: 'cid-closed',
        instrument: 'BTC/USD',
        exchange: 'kraken',
        side: 'buy',
        orderType: 'limit',
        size: 1,
        filledSize: 1,
        price: 50000,
        status: 'closed',
        createdAt: new Date('2024-01-01T00:00:00Z'),
        updatedAt: null,
      },
    ]
    const { useOrders } = await import('../../hooks/queries/orders')

    vi.mocked(useOrders).mockReturnValue({
      data: mockOrders,
      isLoading: false,
      refetch: vi.fn(),
    } as never)
    renderWithProviders(<Orders />)
    expect(screen.queryByTestId('cancel-order-cid-closed')).not.toBeInTheDocument()
  })

  it('cancel button is disabled while the mutation is pending', async () => {
    const { useOrders, useCancelOrder } = await import('../../hooks/queries/orders')
    const mockOrders: Order[] = [
      {
        sequenceId: 0,
        publicId: 'test-pid',
        timestamp: new Date('2024-01-01T00:00:00Z'),
        sessionId: 'test-sid',
        clientOrderId: 'cid-pending',
        instrument: 'BTC/USD',
        exchange: 'kraken',
        side: 'buy',
        orderType: 'limit',
        size: 1,
        filledSize: 0,
        price: 50000,
        status: 'open',
        createdAt: new Date('2024-01-01T00:00:00Z'),
        updatedAt: null,
      },
    ]

    vi.mocked(useOrders).mockReturnValue({
      data: mockOrders,
      isLoading: false,
      refetch: vi.fn(),
    } as never)
    vi.mocked(useCancelOrder).mockReturnValue({
      mutate: cancelMutate,
      isPending: true,
    } as never)
    renderWithProviders(<Orders />)
    const cancelBtn = await screen.findByTestId('cancel-order-cid-pending')

    expect(cancelBtn).toBeDisabled()
    expect(cancelBtn).toHaveTextContent(/Cancelling/i)
  })

  it('renders an unresolved symbol as a bare number', async () => {
    const user = userEvent.setup()
    const { useOrders, useExecutions } = await import('../../hooks/queries/orders')

    vi.mocked(useOrders).mockReturnValue({
      data: [
        {
          sequenceId: 0,
          publicId: 'bare',
          timestamp: new Date('2024-01-01T00:00:00Z'),
          sessionId: 'test-sid',
          clientOrderId: 'bare-1',
          instrument: 'BTCUSD',
          exchange: 'kraken',
          side: 'buy',
          orderType: 'limit',
          size: 1,
          filledSize: 0,
          price: 50000,
          status: 'open',
          createdAt: new Date('2024-01-01T00:00:00Z'),
          updatedAt: new Date('2024-01-01T00:00:00Z'),
        },
      ],
      isLoading: false,
      refetch: vi.fn(),
    } as never)
    vi.mocked(useExecutions).mockReturnValue({
      data: [
        {
          sequenceId: 0,
          publicId: 'bare-exec',
          timestamp: new Date('2024-01-01T00:00:00Z'),
          sessionId: 'test-sid',
          clientOrderId: 'bare-1',
          size: 1,
          price: 50000,
          lastSize: 1,
          lastPrice: 50000,
          fee: 1,
          feeAsset: '',
          executedAt: new Date('2024-01-01T00:00:00Z'),
          instrument: 'BTCUSD',
          side: 'buy',
          exchange: 'kraken',
          status: 'filled',
        },
      ],
      isLoading: false,
      refetch: vi.fn(),
    } as never)
    renderWithProviders(<Orders />)
    expect(await screen.findByText('50,000.00')).toBeInTheDocument()
    expect(
      screen.getByText('50,000.00').parentElement?.textContent?.replace(/\s+/g, ' ').trim()
    ).toBe('50,000.00')
    await user.click(screen.getByRole('button', { name: /Executions/i }))
    expect(await screen.findAllByText('50,000.00')).not.toHaveLength(0)
  })
})
