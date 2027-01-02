import { afterEach, describe, it, expect, vi, beforeEach } from 'vitest'
import { act, render, screen, waitFor, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useMemo, type ReactNode } from 'react'
import { NewOrderModal } from './NewOrderModal'
import i18n from '../../i18n/config'
import { useAppStore } from '../../stores/app'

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

vi.mock('../../components/ThemeSelect', () => ({
  ThemeSelect: ({
    value,
    onChange,
    options,
  }: {
    value: string
    onChange: (v: string) => void
    options: readonly { value: string; label: string }[]
  }) => (
    <select value={value} onChange={e => onChange(e.target.value)}>
      {options.map(opt => (
        <option key={opt.value} value={opt.value}>
          {opt.label}
        </option>
      ))}
    </select>
  ),
}))

const mockLiveSafety = { mode: 'enabled', latch: 'released' }

vi.mock('../../hooks/useLiveSafety', () => ({
  useLiveSafety: () => ({
    mode: { status: mockLiveSafety.mode },
    latch: { status: mockLiveSafety.latch },
  }),
}))

const mockMutateAsync = vi.fn()
const mockCreateOrderState = { isPending: false }

type MockInstrumentRow = {
  symbol: string
  can_trade: boolean
  exchange?: string
  instrument_public_id?: string
  instrument_resolved?: boolean
  instrument_kind?: string
  supports_margin?: boolean | null
}

type MockInstrumentCatalog = { payload: MockInstrumentRow[]; isError?: boolean }

const mockHookState: {
  exchanges: { payload: string[] } | undefined
  instruments: MockInstrumentCatalog | undefined
  instrumentsByExchange: Record<string, MockInstrumentCatalog> | undefined
  wallets: { public_id: string; label: string; is_paper: boolean }[] | undefined
} = {
  exchanges: { payload: ['kraken', 'walutomat'] },
  instruments: {
    payload: [
      { symbol: 'BTC-USD', can_trade: true, supports_margin: true },
      { symbol: 'ETH-USD', can_trade: true, supports_margin: true },
    ],
  },
  instrumentsByExchange: undefined,
  wallets: [
    { public_id: 'wallet-1', label: 'default', is_paper: false },
    { public_id: 'wallet-2', label: 'paper', is_paper: true },
  ],
}

vi.mock('../../hooks/queries/market', () => ({
  useExchanges: () => ({
    data: mockHookState.exchanges,
  }),
  useExchangeInstrumentsDetail: (exchange: string | null) => {
    const catalog =
      mockHookState.instrumentsByExchange === undefined
        ? mockHookState.instruments
        : mockHookState.instrumentsByExchange[exchange ?? '']
    const data = useMemo(() => {
      if (!exchange || !catalog) return undefined

      return {
        payload: catalog.payload.map(row => ({
          exchange,
          instrument_public_id: row.symbol,
          instrument_resolved: true,
          ...row,
        })),
      }
    }, [catalog, exchange])

    return { data, isError: catalog?.isError === true }
  },
}))
vi.mock('../../hooks/queries/orders', () => ({
  useCreateOrder: () => ({
    mutateAsync: mockMutateAsync,
    isPending: mockCreateOrderState.isPending,
  }),
}))
vi.mock('../../hooks/queries/wallets', () => ({
  useWallets: () => ({
    data: mockHookState.wallets ? { payload: mockHookState.wallets } : undefined,
  }),
}))

function createWrapper() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })

  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  )
}

function fillLimitOrder(): void {
  fireEvent.change(screen.getByLabelText('Quantity'), { target: { value: '0.5' } })
  fireEvent.change(screen.getByLabelText('Price'), { target: { value: '50000' } })
}

async function confirmOrder(): Promise<void> {
  await userEvent.click(screen.getByRole('button', { name: 'Review Order' }))
  await userEvent.click(await screen.findByRole('button', { name: 'Confirm Order' }))
}

function pendingSubmission(): {
  promise: Promise<void>
  resolve: () => void
  reject: (error: Error) => void
} {
  let resolve!: () => void
  let reject!: (error: Error) => void
  const promise = new Promise<void>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise
    reject = rejectPromise
  })

  return { promise, resolve, reject }
}

describe('NewOrderModal', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockHasPermission.mockReturnValue(true)
    mockCreateOrderState.isPending = false
    Object.assign(mockLiveSafety, { mode: 'enabled', latch: 'released' })
    useAppStore.setState({ currentWalletPublicId: null })
  })

  it('does not render when closed', () => {
    render(<NewOrderModal open={false} onClose={vi.fn()} />, {
      wrapper: createWrapper(),
    })
    expect(screen.queryByTestId('modal')).toBeNull()
  })

  it('renders form when open', () => {
    render(<NewOrderModal open={true} onClose={vi.fn()} />, {
      wrapper: createWrapper(),
    })
    expect(screen.getByText('New Manual Order')).toBeTruthy()
    expect(screen.getByText('Review Order')).toBeTruthy()
  })

  it('does not expose order creation without create:orders', () => {
    mockHasPermission.mockReturnValue(false)
    render(<NewOrderModal open={true} onClose={vi.fn()} />, {
      wrapper: createWrapper(),
    })

    expect(screen.getByTestId('modal')).toBeInTheDocument()
    expect(screen.getByText('Review Order')).toBeDisabled()
    expect(mockMutateAsync).not.toHaveBeenCalled()
  })

  it('rechecks create:orders before reviewing an already-rendered order', async () => {
    render(<NewOrderModal open={true} onClose={vi.fn()} />, {
      wrapper: createWrapper(),
    })
    mockHasPermission.mockReturnValue(false)
    await userEvent.click(screen.getByText('Review Order'))

    expect(screen.queryByText('All required fields must be filled')).not.toBeInTheDocument()
    expect(mockMutateAsync).not.toHaveBeenCalled()
  })

  it('rechecks create:orders before confirming an already-reviewed order', async () => {
    render(<NewOrderModal open={true} onClose={vi.fn()} />, {
      wrapper: createWrapper(),
    })
    const inputs = screen.getAllByPlaceholderText('0.00')

    fireEvent.change(inputs[0] as HTMLElement, { target: { value: '0.5' } })
    fireEvent.change(inputs[1] as HTMLElement, { target: { value: '50000' } })
    await userEvent.click(screen.getByText('Review Order'))
    await screen.findByRole('button', { name: 'Confirm Order' })
    mockHasPermission.mockReturnValue(false)
    await userEvent.click(screen.getByRole('button', { name: 'Confirm Order' }))

    expect(mockMutateAsync).not.toHaveBeenCalled()
  })

  it('shows validation error when required fields empty', async () => {
    render(<NewOrderModal open={true} onClose={vi.fn()} />, {
      wrapper: createWrapper(),
    })
    await userEvent.click(screen.getByText('Review Order'))
    expect(screen.getByText('All required fields must be filled')).toBeTruthy()
  })

  it('shows confirmation view after filling form', async () => {
    render(<NewOrderModal open={true} onClose={vi.fn()} />, {
      wrapper: createWrapper(),
    })

    const inputs = screen.getAllByPlaceholderText('0.00')

    fireEvent.change(inputs[0] as HTMLElement, { target: { value: '0.5' } })
    fireEvent.change(inputs[1] as HTMLElement, { target: { value: '50000' } })
    await userEvent.click(screen.getByText('Review Order'))

    await waitFor(() => {
      expect(screen.getAllByText('Confirm Order').length).toBeGreaterThan(0)
    })
  })

  it('calls createOrder on confirm', async () => {
    mockMutateAsync.mockResolvedValueOnce({})
    const onClose = vi.fn()

    render(<NewOrderModal open={true} onClose={onClose} />, {
      wrapper: createWrapper(),
    })

    const inputs = screen.getAllByPlaceholderText('0.00')

    fireEvent.change(inputs[0] as HTMLElement, { target: { value: '0.5' } })
    fireEvent.change(inputs[1] as HTMLElement, { target: { value: '50000' } })
    await userEvent.click(screen.getByText('Review Order'))

    await waitFor(() => {
      expect(screen.getAllByText('Confirm Order').length).toBeGreaterThan(0)
    })

    await userEvent.click(screen.getByRole('button', { name: 'Confirm Order' }))

    await waitFor(() => {
      expect(mockMutateAsync).toHaveBeenCalledTimes(1)
    })
  })

  it('shows error on submit failure', async () => {
    mockMutateAsync.mockRejectedValueOnce(new Error('API error'))

    render(<NewOrderModal open={true} onClose={vi.fn()} />, {
      wrapper: createWrapper(),
    })

    const inputs = screen.getAllByPlaceholderText('0.00')

    fireEvent.change(inputs[0] as HTMLElement, { target: { value: '0.5' } })
    fireEvent.change(inputs[1] as HTMLElement, { target: { value: '50000' } })
    await userEvent.click(screen.getByText('Review Order'))

    await waitFor(() => {
      expect(screen.getAllByText('Confirm Order').length).toBeGreaterThan(0)
    })

    await userEvent.click(screen.getByRole('button', { name: 'Confirm Order' }))

    await waitFor(() => {
      expect(screen.getByText('API error')).toBeTruthy()
    })
  })

  it('shows fallback error message when thrown value is not an Error', async () => {
    mockMutateAsync.mockRejectedValueOnce('string failure')

    render(<NewOrderModal open={true} onClose={vi.fn()} />, {
      wrapper: createWrapper(),
    })

    const inputs = screen.getAllByPlaceholderText('0.00')

    fireEvent.change(inputs[0] as HTMLElement, { target: { value: '0.5' } })
    fireEvent.change(inputs[1] as HTMLElement, { target: { value: '50000' } })
    await userEvent.click(screen.getByText('Review Order'))
    await waitFor(() => {
      expect(screen.getAllByText('Confirm Order').length).toBeGreaterThan(0)
    })
    await userEvent.click(screen.getByRole('button', { name: 'Confirm Order' }))
    await waitFor(() => {
      expect(screen.getByText('Order creation failed')).toBeTruthy()
    })
  })

  it('goes back from confirmation', async () => {
    render(<NewOrderModal open={true} onClose={vi.fn()} />, {
      wrapper: createWrapper(),
    })

    const inputs = screen.getAllByPlaceholderText('0.00')

    fireEvent.change(inputs[0] as HTMLElement, { target: { value: '0.5' } })
    fireEvent.change(inputs[1] as HTMLElement, { target: { value: '50000' } })
    await userEvent.click(screen.getByText('Review Order'))

    await waitFor(() => {
      expect(screen.getAllByText('Confirm Order').length).toBeGreaterThan(0)
    })

    await userEvent.click(screen.getByText('Back'))

    await waitFor(() => {
      expect(screen.getByText('New Manual Order')).toBeTruthy()
    })
  })

  it('shows stop price field for stop order type', () => {
    render(<NewOrderModal open={true} onClose={vi.fn()} />, {
      wrapper: createWrapper(),
    })
    const selects = screen.getAllByRole('combobox')

    fireEvent.change(selects[3] as HTMLElement, { target: { value: 'stop' } })
    expect(screen.getByText('Stop Price')).toBeTruthy()
  })

  it.each([
    {
      name: 'shows error for zero quantity',
      inputValues: [
        [0, '0'],
        [1, '50000'],
      ],
      expectedError: 'Quantity must be a positive number',
    },
    {
      name: 'shows error for negative price',
      inputValues: [
        [0, '1'],
        [1, '-5'],
      ],
      expectedError: 'Price must be a positive number',
    },
    {
      name: 'shows price required error for limit without price',
      inputValues: [
        [0, '1'],
        [1, ''],
      ],
      expectedError: 'Price is required for this order type',
    },
    {
      name: 'shows stop price required error for stop without stop_price',
      orderType: 'stop',
      inputValues: [[0, '1']],
      expectedError: 'Stop price is required for this order type',
    },
    {
      name: 'shows stop price positive error for stop with non-positive stop_price',
      orderType: 'stop',
      inputValues: [
        [0, '1'],
        [1, '0'],
      ],
      expectedError: 'Stop price must be a positive number',
    },
  ] satisfies {
    name: string
    orderType?: 'stop'
    inputValues: [number, string][]
    expectedError: string
  }[])('$name', async ({ orderType, inputValues, expectedError }) => {
    render(<NewOrderModal open={true} onClose={vi.fn()} />, {
      wrapper: createWrapper(),
    })

    if (orderType !== undefined) {
      const selects = screen.getAllByRole('combobox')

      fireEvent.change(selects[3] as HTMLElement, { target: { value: orderType } })
    }

    const inputs = screen.getAllByPlaceholderText('0.00')

    inputValues.forEach(([index, value]) => {
      fireEvent.change(inputs[index] as HTMLElement, { target: { value } })
    })
    await userEvent.click(screen.getByText('Review Order'))
    expect(screen.getByText(expectedError)).toBeTruthy()
  })

  it('renders with empty fallback lists when hooks return undefined data', () => {
    const prev = {
      exchanges: mockHookState.exchanges,
      instruments: mockHookState.instruments,
      wallets: mockHookState.wallets,
    }

    mockHookState.exchanges = undefined
    mockHookState.instruments = undefined
    mockHookState.wallets = undefined

    try {
      render(<NewOrderModal open={true} onClose={vi.fn()} />, {
        wrapper: createWrapper(),
      })
      expect(screen.getByTestId('modal')).toBeTruthy()
    } finally {
      mockHookState.exchanges = prev.exchanges
      mockHookState.instruments = prev.instruments
      mockHookState.wallets = prev.wallets
    }
  })

  it('blocks review when the instrument catalog has loaded empty', (): void => {
    const previous = mockHookState.instruments

    mockHookState.instruments = { payload: [] }

    try {
      render(<NewOrderModal open={true} onClose={vi.fn()} />, { wrapper: createWrapper() })

      expect(screen.getByLabelText('Instrument')).toHaveValue('')
      expect(screen.getByRole('button', { name: 'Review Order' })).toBeDisabled()
    } finally {
      mockHookState.instruments = previous
    }
  })

  it('submits stop_limit order with both price and stop_price', async () => {
    mockMutateAsync.mockResolvedValueOnce({})
    render(<NewOrderModal open={true} onClose={vi.fn()} />, {
      wrapper: createWrapper(),
    })
    const selects = screen.getAllByRole('combobox')

    fireEvent.change(selects[3] as HTMLElement, { target: { value: 'stop_limit' } })
    const inputs = screen.getAllByPlaceholderText('0.00')

    fireEvent.change(inputs[0] as HTMLElement, { target: { value: '0.5' } })
    fireEvent.change(inputs[1] as HTMLElement, { target: { value: '50000' } })
    fireEvent.change(inputs[2] as HTMLElement, { target: { value: '48000' } })
    await userEvent.click(screen.getByText('Review Order'))
    await waitFor(() => {
      expect(screen.getAllByText('Confirm Order').length).toBeGreaterThan(0)
    })
    await userEvent.click(screen.getByRole('button', { name: 'Confirm Order' }))
    await waitFor(() => {
      expect(mockMutateAsync).toHaveBeenCalledTimes(1)
    })
    const body = mockMutateAsync.mock.calls[0]?.[0] as Record<string, unknown>

    expect(body.price).toBe(50000)
    expect(body.stop_price).toBe(48000)
  })

  it('submits market order with null price and null stop_price', async () => {
    mockMutateAsync.mockResolvedValueOnce({})
    render(<NewOrderModal open={true} onClose={vi.fn()} />, {
      wrapper: createWrapper(),
    })
    const selects = screen.getAllByRole('combobox')

    fireEvent.change(selects[3] as HTMLElement, { target: { value: 'market' } })
    const inputs = screen.getAllByPlaceholderText('0.00')

    fireEvent.change(inputs[0] as HTMLElement, { target: { value: '0.5' } })
    await userEvent.click(screen.getByText('Review Order'))
    await waitFor(() => {
      expect(screen.getAllByText('Confirm Order').length).toBeGreaterThan(0)
    })
    await userEvent.click(screen.getByRole('button', { name: 'Confirm Order' }))
    await waitFor(() => {
      expect(mockMutateAsync).toHaveBeenCalledTimes(1)
    })
    const body = mockMutateAsync.mock.calls[0]?.[0] as Record<string, unknown>

    expect(body.price).toBeNull()
    expect(body.stop_price).toBeNull()
  })

  it('shows sell side styling in confirmation view', async () => {
    render(<NewOrderModal open={true} onClose={vi.fn()} />, {
      wrapper: createWrapper(),
    })
    const selects = screen.getAllByRole('combobox')

    fireEvent.change(selects[2] as HTMLElement, { target: { value: 'sell' } })
    const inputs = screen.getAllByPlaceholderText('0.00')

    fireEvent.change(inputs[0] as HTMLElement, { target: { value: '0.5' } })
    fireEvent.change(inputs[1] as HTMLElement, { target: { value: '50000' } })
    await userEvent.click(screen.getByText('Review Order'))
    await waitFor(() => {
      expect(screen.getAllByText('Confirm Order').length).toBeGreaterThan(0)
    })
    expect(screen.getAllByText('Sell').length).toBeGreaterThan(0)
  })

  it('shows submitting label only while the current ticket request is pending', async () => {
    const pending = pendingSubmission()

    mockMutateAsync.mockImplementationOnce(() => pending.promise)
    render(<NewOrderModal open={true} onClose={vi.fn()} />, { wrapper: createWrapper() })
    fillLimitOrder()
    await confirmOrder()
    expect(screen.getByRole('button', { name: 'Submitting...' })).toBeDisabled()
    await act(async () => {
      pending.resolve()
    })
  })

  it('confirmation shows stop price and mode', async () => {
    render(<NewOrderModal open={true} onClose={vi.fn()} />, {
      wrapper: createWrapper(),
    })
    const selects = screen.getAllByRole('combobox')

    fireEvent.change(selects[3] as HTMLElement, { target: { value: 'stop' } })
    const inputs = screen.getAllByPlaceholderText('0.00')

    fireEvent.change(inputs[0] as HTMLElement, { target: { value: '1' } })
    fireEvent.change(inputs[1] as HTMLElement, { target: { value: '48000' } })
    await userEvent.click(screen.getByText('Review Order'))
    await waitFor(() => {
      expect(screen.getAllByText('Confirm Order').length).toBeGreaterThan(0)
    })
    expect(screen.getByText('Stop Price')).toBeTruthy()
    expect(screen.getByText('48000.00 USD')).toBeTruthy()
  })

  it('handles instrument change via select', () => {
    render(<NewOrderModal open={true} onClose={vi.fn()} />, {
      wrapper: createWrapper(),
    })
    const selects = screen.getAllByRole('combobox')

    expect(() => {
      fireEvent.change(selects[1] as HTMLElement, { target: { value: 'ETH-USD' } })
    }).not.toThrow()
    expect((selects[1] as HTMLSelectElement).value).toBe('ETH-USD')
  })

  it('clears terms and blocks review when the instrument selection is cleared', async (): Promise<void> => {
    render(<NewOrderModal open={true} onClose={vi.fn()} />, { wrapper: createWrapper() })
    fillLimitOrder()
    const instrument = screen.getByLabelText('Instrument')

    expect(instrument).toHaveValue('BTC-USD')
    await userEvent.selectOptions(instrument, '')

    expect(instrument).toHaveValue('')
    expect(screen.getByLabelText('Quantity')).toHaveValue(null)
    expect(screen.getByLabelText('Price')).toHaveValue(null)
    expect(screen.getByRole('button', { name: 'Review Order' })).toBeDisabled()
    expect(mockMutateAsync).not.toHaveBeenCalled()
  })

  it('clears a removed selection and requires a fresh review for an explicit replacement', async (): Promise<void> => {
    const previous = mockHookState.instruments
    const onClose = vi.fn()
    const replacement = {
      symbol: 'ETH-USD',
      can_trade: true,
      instrument_public_id: 'instrument-eth-spot',
    }

    try {
      const { rerender } = render(<NewOrderModal open={true} onClose={onClose} />, {
        wrapper: createWrapper(),
      })

      expect(screen.getByLabelText('Instrument')).toHaveValue('BTC-USD')
      fillLimitOrder()
      mockHookState.instruments = { payload: [replacement] }
      rerender(<NewOrderModal open={true} onClose={onClose} />)

      expect(screen.getByLabelText('Instrument')).toHaveValue('')
      expect(screen.getByLabelText('Quantity')).toHaveValue(null)
      expect(screen.getByLabelText('Price')).toHaveValue(null)
      const review = screen.getByRole('button', { name: 'Review Order' })

      expect(review).toBeDisabled()
      review.removeAttribute('disabled')
      fireEvent.click(review)
      expect(screen.queryByRole('button', { name: 'Confirm Order' })).not.toBeInTheDocument()
      expect(mockMutateAsync).not.toHaveBeenCalled()

      fireEvent.change(screen.getByLabelText('Instrument'), { target: { value: 'ETH-USD' } })
      fillLimitOrder()
      mockMutateAsync.mockResolvedValueOnce({})
      await confirmOrder()

      expect(mockMutateAsync).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          exchange: 'kraken',
          instrument: 'ETH-USD',
          instrument_public_id: 'instrument-eth-spot',
        })
      )
    } finally {
      mockHookState.instruments = previous
    }
  })

  it('clears sizing, prices and protection when selecting another futures instrument', async (): Promise<void> => {
    const previousExchanges = mockHookState.exchanges
    const previousInstruments = mockHookState.instruments

    mockHookState.exchanges = { payload: ['kraken_futures'] }
    mockHookState.instruments = {
      payload: [
        { symbol: 'BTC-USD-PERP', can_trade: true },
        { symbol: 'ETH-USD-PERP', can_trade: true },
      ],
    }

    try {
      render(<NewOrderModal open={true} onClose={vi.fn()} />, { wrapper: createWrapper() })
      fireEvent.change(screen.getByLabelText('Wallet'), { target: { value: 'wallet-1' } })
      fireEvent.change(screen.getByLabelText('Order Type'), { target: { value: 'stop_limit' } })
      fillLimitOrder()
      fireEvent.change(screen.getByLabelText('Stop Price'), { target: { value: '48000' } })
      await userEvent.click(screen.getByRole('checkbox', { name: 'Reduce Only' }))

      fireEvent.change(screen.getByLabelText('Instrument'), { target: { value: 'ETH-USD-PERP' } })

      expect(screen.getByLabelText('Instrument')).toHaveValue('ETH-USD-PERP')
      expect(screen.getByLabelText('Quantity')).toHaveValue(null)
      expect(screen.getByLabelText('Price')).toHaveValue(null)
      expect(screen.getByLabelText('Stop Price')).toHaveValue(null)
      expect(screen.getByRole('checkbox', { name: 'Reduce Only' })).not.toBeChecked()
      await userEvent.click(screen.getByRole('button', { name: 'Review Order' }))
      expect(screen.queryByRole('button', { name: 'Confirm Order' })).not.toBeInTheDocument()
      expect(mockMutateAsync).not.toHaveBeenCalled()
    } finally {
      mockHookState.exchanges = previousExchanges
      mockHookState.instruments = previousInstruments
    }
  })

  it('requires new terms after switching a protected futures order to a token', async (): Promise<void> => {
    const previousExchanges = mockHookState.exchanges
    const previousCatalogs = mockHookState.instrumentsByExchange

    mockHookState.exchanges = { payload: ['kraken_futures', 'kraken'] }
    mockHookState.instrumentsByExchange = {
      kraken_futures: { payload: [{ symbol: 'BTC-USD-PERP', can_trade: true }] },
      kraken: {
        payload: [
          { symbol: 'NVDAx-EUR', can_trade: true, instrument_public_id: 'instrument-nvdax' },
        ],
      },
    }

    try {
      render(<NewOrderModal open={true} onClose={vi.fn()} />, { wrapper: createWrapper() })
      fireEvent.change(screen.getByLabelText('Wallet'), { target: { value: 'wallet-1' } })
      fireEvent.change(screen.getByLabelText('Side'), { target: { value: 'sell' } })
      fillLimitOrder()
      await userEvent.click(screen.getByRole('checkbox', { name: 'Maker only' }))
      await userEvent.click(screen.getByRole('checkbox', { name: 'Reduce Only' }))

      fireEvent.change(screen.getByLabelText('Exchange'), { target: { value: 'kraken' } })

      expect(screen.getByLabelText('Instrument')).toHaveValue('NVDAx-EUR')
      expect(screen.getByLabelText('Quantity')).toHaveValue(null)
      expect(screen.getByLabelText('Price')).toHaveValue(null)
      expect(screen.getByRole('checkbox', { name: 'Maker only' })).not.toBeChecked()
      expect(screen.queryByRole('checkbox', { name: 'Reduce Only' })).not.toBeInTheDocument()
      await userEvent.click(screen.getByRole('button', { name: 'Review Order' }))
      expect(screen.queryByRole('button', { name: 'Confirm Order' })).not.toBeInTheDocument()
      expect(mockMutateAsync).not.toHaveBeenCalled()

      fireEvent.change(screen.getByLabelText('Quantity'), { target: { value: '0.1' } })
      fireEvent.change(screen.getByLabelText('Price'), { target: { value: '140' } })
      mockMutateAsync.mockResolvedValueOnce({})
      await confirmOrder()

      expect(mockMutateAsync).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          exchange: 'kraken',
          instrument: 'NVDAx-EUR',
          instrument_public_id: 'instrument-nvdax',
          quantity: 0.1,
          price: 140,
        })
      )
      expect(mockMutateAsync.mock.calls[0]?.[0]).not.toHaveProperty('post_only')
      expect(mockMutateAsync.mock.calls[0]?.[0]).not.toHaveProperty('reduce_only')
    } finally {
      mockHookState.exchanges = previousExchanges
      mockHookState.instrumentsByExchange = previousCatalogs
    }
  })

  it('resets state on close', async () => {
    const onClose = vi.fn()

    render(<NewOrderModal open={true} onClose={onClose} />, {
      wrapper: createWrapper(),
    })
    await userEvent.click(screen.getByText('Cancel'))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('disables submit and shows inline notice when instrument is market-data-only', async () => {
    const prev = mockHookState.instruments

    mockHookState.instruments = {
      payload: [{ symbol: 'MNQM6-CME', can_trade: false }],
    }

    try {
      render(<NewOrderModal open={true} onClose={vi.fn()} />, {
        wrapper: createWrapper(),
      })
      await waitFor(() => {
        const badges = screen.getAllByTestId('market-data-only-badge')

        expect(badges.length).toBeGreaterThan(0)
      })
      expect(
        screen.getByText(
          /This instrument is observation-only — place orders on an execution-capable instrument\./
        )
      ).toBeTruthy()
      const reviewBtn = screen.getByText('Review Order') as HTMLButtonElement

      expect(reviewBtn.disabled).toBe(true)
    } finally {
      mockHookState.instruments = prev
    }
  })

  it('does not show badge or disable submit for tradable instruments', () => {
    render(<NewOrderModal open={true} onClose={vi.fn()} />, {
      wrapper: createWrapper(),
    })
    expect(screen.queryByTestId('market-data-only-badge')).toBeNull()
    const reviewBtn = screen.getByText('Review Order') as HTMLButtonElement

    expect(reviewBtn.disabled).toBe(false)
  })

  it('shows mapped error when APIError carries instrument_market_data_only code', async () => {
    const { APIError } = await import('../../lib/apiClient')
    const rejection = new APIError('raw reason text', 422, 'Unprocessable Entity', {
      error_code: 'instrument_market_data_only',
      symbol: 'MNQM6-CME',
      exchange: 'kraken_equities',
      reason: 'raw reason text',
    })

    mockMutateAsync.mockRejectedValueOnce(rejection)

    render(<NewOrderModal open={true} onClose={vi.fn()} />, {
      wrapper: createWrapper(),
    })

    const inputs = screen.getAllByPlaceholderText('0.00')

    fireEvent.change(inputs[0] as HTMLElement, { target: { value: '0.5' } })
    fireEvent.change(inputs[1] as HTMLElement, { target: { value: '50000' } })
    await userEvent.click(screen.getByText('Review Order'))
    await waitFor(() => {
      expect(screen.getAllByText('Confirm Order').length).toBeGreaterThan(0)
    })
    await userEvent.click(screen.getByRole('button', { name: 'Confirm Order' }))
    await waitFor(() => {
      expect(
        screen.getByText(
          /This instrument is observation-only — place orders on an execution-capable instrument\./
        )
      ).toBeTruthy()
    })
  })

  it('falls back to APIError.message when error_code is unknown', async () => {
    const { APIError } = await import('../../lib/apiClient')
    const rejection = new APIError('raw 500 message', 500, 'Internal Server Error', {
      error_code: 'not_in_map',
      reason: 'raw 500 message',
    })

    mockMutateAsync.mockRejectedValueOnce(rejection)

    render(<NewOrderModal open={true} onClose={vi.fn()} />, {
      wrapper: createWrapper(),
    })

    const inputs = screen.getAllByPlaceholderText('0.00')

    fireEvent.change(inputs[0] as HTMLElement, { target: { value: '0.5' } })
    fireEvent.change(inputs[1] as HTMLElement, { target: { value: '50000' } })
    await userEvent.click(screen.getByText('Review Order'))
    await waitFor(() => {
      expect(screen.getAllByText('Confirm Order').length).toBeGreaterThan(0)
    })
    await userEvent.click(screen.getByRole('button', { name: 'Confirm Order' }))
    await waitFor(() => {
      expect(screen.getByText('raw 500 message')).toBeTruthy()
    })
  })

  it('reuses the submission key after a lost response and equivalent numeric formatting', async () => {
    mockMutateAsync.mockRejectedValueOnce(new Error('Response lost')).mockResolvedValueOnce({})
    render(<NewOrderModal open={true} onClose={vi.fn()} />, { wrapper: createWrapper() })
    fillLimitOrder()
    await confirmOrder()
    await screen.findByText('Response lost')
    fireEvent.change(screen.getByLabelText('Quantity'), { target: { value: '0.5000' } })
    await confirmOrder()

    const first = mockMutateAsync.mock.calls[0]?.[0] as Record<string, unknown>
    const retry = mockMutateAsync.mock.calls[1]?.[0] as Record<string, unknown>

    expect(retry.idempotency_key).toBe(first.idempotency_key)
    expect(retry).toEqual(first)
  })

  it('retries the same live order with its original key after the wallet list recovers', async () => {
    const previous = mockHookState.wallets
    const onClose = vi.fn()

    mockMutateAsync.mockRejectedValueOnce(new Error('Response lost')).mockResolvedValueOnce({})
    useAppStore.setState({ currentWalletPublicId: 'wallet-1' })

    try {
      const { rerender } = render(<NewOrderModal open={true} onClose={onClose} />, {
        wrapper: createWrapper(),
      })

      fillLimitOrder()
      await confirmOrder()
      await screen.findByText('Response lost')

      mockHookState.wallets = previous?.filter(wallet => wallet.public_id !== 'wallet-1')
      rerender(<NewOrderModal open={true} onClose={onClose} />)
      mockHookState.wallets = previous
      rerender(<NewOrderModal open={true} onClose={onClose} />)
      await confirmOrder()

      expect(mockMutateAsync).toHaveBeenCalledTimes(2)
      const first = mockMutateAsync.mock.calls[0]?.[0] as Record<string, unknown>
      const retry = mockMutateAsync.mock.calls[1]?.[0] as Record<string, unknown>

      expect(first).toMatchObject({
        wallet_public_id: 'wallet-1',
        mode: 'live',
        idempotency_key: expect.any(String),
      })
      expect(retry).toEqual(first)
    } finally {
      mockHookState.wallets = previous
    }
  })

  it('keeps the original submission key when the same catalog row returns after a lost response', async (): Promise<void> => {
    const previous = mockHookState.instruments
    const onClose = vi.fn()

    mockMutateAsync.mockRejectedValueOnce(new Error('Response lost')).mockResolvedValueOnce({})

    try {
      const { rerender } = render(<NewOrderModal open={true} onClose={onClose} />, {
        wrapper: createWrapper(),
      })

      fillLimitOrder()
      await confirmOrder()
      await screen.findByText('Response lost')
      mockHookState.instruments = undefined
      rerender(<NewOrderModal open={true} onClose={onClose} />)

      expect(screen.getByRole('button', { name: 'Review Order' })).toBeDisabled()
      expect(mockMutateAsync).toHaveBeenCalledTimes(1)
      mockHookState.instruments = previous
      rerender(<NewOrderModal open={true} onClose={onClose} />)
      await confirmOrder()

      expect(mockMutateAsync).toHaveBeenCalledTimes(2)
      expect(mockMutateAsync.mock.calls[1]?.[0]).toEqual(mockMutateAsync.mock.calls[0]?.[0])
    } finally {
      mockHookState.instruments = previous
    }
  })

  it.each([
    {
      scenario: 'the original terms are restored',
      quantity: '0.5000',
      editAndRevert: false,
      newKey: false,
    },
    {
      scenario: 'different terms are entered',
      quantity: '0.7500',
      editAndRevert: false,
      newKey: true,
    },
    {
      scenario: 'the restored terms are deliberately changed and then reverted',
      quantity: '0.5000',
      editAndRevert: true,
      newKey: true,
    },
  ])(
    'uses the correct submission key after an empty catalog when $scenario',
    async ({ quantity, editAndRevert, newKey }): Promise<void> => {
      const catalog = mockHookState.instruments
      const onClose = vi.fn()

      mockMutateAsync.mockRejectedValueOnce(new Error('Response lost')).mockResolvedValueOnce({})

      try {
        const { rerender } = render(<NewOrderModal open={true} onClose={onClose} />, {
          wrapper: createWrapper(),
        })

        fillLimitOrder()
        await confirmOrder()
        await screen.findByText('Response lost')
        mockHookState.instruments = { payload: [] }
        rerender(<NewOrderModal open={true} onClose={onClose} />)

        expect(screen.getByLabelText('Instrument')).toHaveValue('')
        expect(screen.getByRole('button', { name: 'Review Order' })).toBeDisabled()
        expect(mockMutateAsync).toHaveBeenCalledTimes(1)

        mockHookState.instruments = catalog
        rerender(<NewOrderModal open={true} onClose={onClose} />)

        expect(screen.getByLabelText('Instrument')).toHaveValue('')
        expect(screen.getByLabelText('Quantity')).toHaveValue(null)
        expect(screen.getByLabelText('Price')).toHaveValue(null)
        expect(screen.getByRole('button', { name: 'Review Order' })).toBeDisabled()
        await userEvent.selectOptions(screen.getByLabelText('Instrument'), 'BTC-USD')

        const quantityInput = screen.getByLabelText('Quantity')

        fireEvent.change(quantityInput, { target: { value: quantity } })
        fireEvent.change(screen.getByLabelText('Price'), { target: { value: '50000.0' } })

        if (editAndRevert) {
          fireEvent.change(quantityInput, { target: { value: '0.7500' } })
          fireEvent.change(quantityInput, { target: { value: quantity } })
        }

        await confirmOrder()

        expect(mockMutateAsync).toHaveBeenCalledTimes(2)
        const initial = mockMutateAsync.mock.calls[0]?.[0] as Record<string, unknown>
        const retry = mockMutateAsync.mock.calls[1]?.[0] as Record<string, unknown>

        expect(initial).toEqual(
          expect.objectContaining({
            instrument: 'BTC-USD',
            quantity: 0.5,
            price: 50000,
            idempotency_key: expect.any(String),
          })
        )
        expect(retry).toEqual({
          ...initial,
          quantity: Number(quantity),
          idempotency_key: expect.any(String),
        })
        if (newKey) expect(retry.idempotency_key).not.toBe(initial.idempotency_key)
        else expect(retry.idempotency_key).toBe(initial.idempotency_key)
      } finally {
        mockHookState.instruments = catalog
      }
    }
  )

  it.each([
    ['Quantity', '1'],
    ['Price', '49000'],
    ['Side', 'sell'],
    ['Exchange', 'walutomat'],
    ['Instrument', 'ETH-USD'],
    ['Wallet', 'wallet-1'],
    ['Order Type', 'market'],
  ])('rotates the submission key after changing %s', async (label: string, value: string) => {
    mockMutateAsync.mockRejectedValueOnce(new Error('Response lost')).mockResolvedValueOnce({})
    render(<NewOrderModal open={true} onClose={vi.fn()} />, { wrapper: createWrapper() })
    fillLimitOrder()
    await confirmOrder()
    await screen.findByText('Response lost')
    fireEvent.change(screen.getByLabelText(label), { target: { value } })
    if (label === 'Exchange' || label === 'Instrument') fillLimitOrder()
    await confirmOrder()

    const first = mockMutateAsync.mock.calls[0]?.[0] as Record<string, unknown>
    const changed = mockMutateAsync.mock.calls[1]?.[0] as Record<string, unknown>

    expect(changed.idempotency_key).not.toBe(first.idempotency_key)
  })

  it.each([
    { scenario: 'with the paper wallet available', omitLiveWallet: false },
    { scenario: 'while the selected live wallet is missing', omitLiveWallet: true },
  ])(
    'rotates the key when a material edit is reverted before retry $scenario',
    async ({ omitLiveWallet }) => {
      const previous = mockHookState.wallets
      const onClose = vi.fn()

      mockMutateAsync.mockRejectedValueOnce(new Error('Response lost')).mockResolvedValueOnce({})
      if (omitLiveWallet) useAppStore.setState({ currentWalletPublicId: 'wallet-1' })

      try {
        const { rerender } = render(<NewOrderModal open={true} onClose={onClose} />, {
          wrapper: createWrapper(),
        })

        fillLimitOrder()
        await confirmOrder()
        await screen.findByText('Response lost')

        if (omitLiveWallet) {
          mockHookState.wallets = previous?.filter(wallet => wallet.public_id !== 'wallet-1')
          rerender(<NewOrderModal open={true} onClose={onClose} />)
        }

        fireEvent.change(screen.getByLabelText('Quantity'), { target: { value: '1' } })
        fireEvent.change(screen.getByLabelText('Quantity'), { target: { value: '0.5' } })

        if (omitLiveWallet) {
          mockHookState.wallets = previous
          rerender(<NewOrderModal open={true} onClose={onClose} />)
        }

        await confirmOrder()

        expect(mockMutateAsync).toHaveBeenCalledTimes(2)
        const first = mockMutateAsync.mock.calls[0]?.[0] as Record<string, unknown>
        const retry = mockMutateAsync.mock.calls[1]?.[0] as Record<string, unknown>

        expect(first).toMatchObject({
          wallet_public_id: omitLiveWallet ? 'wallet-1' : 'wallet-2',
          mode: omitLiveWallet ? 'live' : 'paper',
          quantity: 0.5,
          idempotency_key: expect.any(String),
        })
        expect(retry.idempotency_key).not.toBe(first.idempotency_key)
        expect(retry).toEqual({ ...first, idempotency_key: expect.any(String) })
      } finally {
        mockHookState.wallets = previous
      }
    }
  )

  it('starts another submission when an unchanged ticket is closed and reopened by its parent', async () => {
    mockMutateAsync.mockRejectedValueOnce(new Error('Response lost')).mockResolvedValueOnce({})
    const onClose = vi.fn()
    const { rerender } = render(<NewOrderModal open={true} onClose={onClose} />, {
      wrapper: createWrapper(),
    })

    fillLimitOrder()
    await confirmOrder()
    await screen.findByText('Response lost')
    rerender(<NewOrderModal open={false} onClose={onClose} />)
    rerender(<NewOrderModal open={true} onClose={onClose} />)
    await confirmOrder()

    const first = mockMutateAsync.mock.calls[0]?.[0] as Record<string, unknown>
    const reopened = mockMutateAsync.mock.calls[1]?.[0] as Record<string, unknown>

    expect(reopened.idempotency_key).not.toBe(first.idempotency_key)
  })

  it('does not submit twice while the first confirmation is still in flight', async () => {
    let finishSubmission!: () => void

    mockMutateAsync.mockImplementationOnce(
      () =>
        new Promise<void>(resolve => {
          finishSubmission = resolve
        })
    )
    render(<NewOrderModal open={true} onClose={vi.fn()} />, { wrapper: createWrapper() })
    fillLimitOrder()
    await userEvent.click(screen.getByRole('button', { name: 'Review Order' }))
    const confirm = await screen.findByRole('button', { name: 'Confirm Order' })

    act(() => {
      fireEvent.click(confirm)
      fireEvent.click(confirm)
    })
    expect(mockMutateAsync).toHaveBeenCalledTimes(1)
    await act(async () => {
      finishSubmission()
    })
  })

  it('prevents editing a ticket while its confirmation is pending', async (): Promise<void> => {
    const pending = pendingSubmission()
    const onClose = vi.fn()

    mockMutateAsync.mockImplementationOnce(() => pending.promise)
    render(<NewOrderModal open={true} onClose={onClose} />, { wrapper: createWrapper() })
    fillLimitOrder()
    await confirmOrder()
    const back = screen.getByRole('button', { name: 'Back' })

    expect(back).toBeDisabled()
    await userEvent.click(back)
    expect(screen.getByRole('heading', { name: 'Confirm Order' })).toBeInTheDocument()
    expect(screen.queryByLabelText('Quantity')).not.toBeInTheDocument()
    expect(mockMutateAsync).toHaveBeenCalledTimes(1)
    expect(mockMutateAsync).toHaveBeenCalledWith(
      expect.objectContaining({ quantity: 0.5, price: 50000 })
    )
    expect(onClose).not.toHaveBeenCalled()
    await act(async () => {
      pending.resolve()
    })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['EUR-PLN', 'walutomat', 'PLN'],
    ['NVDAx-EUR', 'kraken', 'EUR'],
    ['BTC-USD-PERP', 'kraken_futures', 'USD'],
    ['BTC-USD-261225-INV', 'kraken_futures', 'USD'],
    ['BTC-USD-BTNL', 'kraken', 'USD'],
    ['SPX', 'kraken_equities', ''],
  ])(
    'reviews %s prices in their quote currency',
    async (symbol: string, exchange: string, quote: string) => {
      const previous = {
        exchanges: mockHookState.exchanges,
        instruments: mockHookState.instruments,
      }

      mockHookState.exchanges = { payload: [exchange] }
      mockHookState.instruments = { payload: [{ symbol, can_trade: true }] }

      try {
        render(<NewOrderModal open={true} onClose={vi.fn()} />, { wrapper: createWrapper() })
        fireEvent.change(screen.getByLabelText('Order Type'), { target: { value: 'stop_limit' } })
        fillLimitOrder()
        fireEvent.change(screen.getByLabelText('Stop Price'), { target: { value: '48000' } })
        await userEvent.click(screen.getByRole('button', { name: 'Review Order' }))
        expect(
          screen.getByText(quote === '' ? '50000.00' : `50000.00 ${quote}`)
        ).toBeInTheDocument()
        expect(
          screen.getByText(quote === '' ? '48000.00' : `48000.00 ${quote}`)
        ).toBeInTheDocument()
      } finally {
        mockHookState.exchanges = previous.exchanges
        mockHookState.instruments = previous.instruments
      }
    }
  )

  it.each([
    ['kraken', 'limit', 'live', true, false, true],
    ['kraken', 'stop_limit', 'live', true, false, true],
    ['kraken', 'market', 'live', false, false, true],
    ['kraken', 'stop', 'live', false, false, true],
    ['kraken_futures', 'limit', 'live', true, true, false],
    ['kraken_futures', 'stop_limit', 'live', false, true, false],
    ['kraken_futures', 'market', 'live', false, true, false],
    ['walutomat', 'limit', 'live', false, false, false],
    ['kraken_equities', 'limit', 'live', false, false, false],
    ['kraken', 'limit', 'paper', false, false, false],
    ['kraken_futures', 'limit', 'paper', false, false, false],
  ] as const)(
    'offers only effective modifiers for %s %s in %s mode',
    (
      exchange: string,
      orderType: string,
      mode: string,
      maker: boolean,
      reduce: boolean,
      leverageShown: boolean
    ): void => {
      const previous = mockHookState.exchanges

      mockHookState.exchanges = { payload: [exchange] }

      try {
        render(<NewOrderModal open={true} onClose={vi.fn()} />, { wrapper: createWrapper() })
        fireEvent.change(screen.getByLabelText('Order Type'), { target: { value: orderType } })
        fireEvent.change(screen.getByLabelText('Wallet'), {
          target: { value: mode === 'live' ? 'wallet-1' : 'wallet-2' },
        })
        expect(screen.queryByRole('checkbox', { name: 'Maker only' }) !== null).toBe(maker)
        expect(screen.queryByRole('checkbox', { name: 'Reduce Only' }) !== null).toBe(reduce)
        expect(screen.queryByLabelText('Leverage') !== null).toBe(leverageShown)
      } finally {
        mockHookState.exchanges = previous
      }
    }
  )

  it('reviews and submits maker-only and reduce-only futures intent', async () => {
    const previous = mockHookState.exchanges

    mockHookState.exchanges = { payload: ['kraken_futures'] }

    try {
      render(<NewOrderModal open={true} onClose={vi.fn()} />, { wrapper: createWrapper() })
      fireEvent.change(screen.getByLabelText('Wallet'), { target: { value: 'wallet-1' } })
      fillLimitOrder()
      await userEvent.click(screen.getByRole('checkbox', { name: 'Maker only' }))
      await userEvent.click(screen.getByRole('checkbox', { name: 'Reduce Only' }))
      await userEvent.click(screen.getByRole('button', { name: 'Review Order' }))
      expect(screen.getByText('Maker only')).toBeInTheDocument()
      expect(screen.getByText('Reduce Only')).toBeInTheDocument()
      await userEvent.click(screen.getByRole('button', { name: 'Confirm Order' }))
      expect(mockMutateAsync).toHaveBeenCalledWith(
        expect.objectContaining({
          exchange: 'kraken_futures',
          post_only: true,
          reduce_only: true,
        })
      )
    } finally {
      mockHookState.exchanges = previous
    }
  })

  it('blocks confirmation while the live wallet is missing and preserves reviewed modifiers', async () => {
    const previousExchanges = mockHookState.exchanges
    const previousWallets = mockHookState.wallets
    const onClose = vi.fn()

    mockHookState.exchanges = { payload: ['kraken_futures'] }
    mockMutateAsync.mockResolvedValueOnce({})
    useAppStore.setState({ currentWalletPublicId: 'wallet-1' })

    try {
      const { rerender } = render(<NewOrderModal open={true} onClose={onClose} />, {
        wrapper: createWrapper(),
      })

      fillLimitOrder()
      await userEvent.click(screen.getByRole('checkbox', { name: 'Maker only' }))
      await userEvent.click(screen.getByRole('checkbox', { name: 'Reduce Only' }))
      await userEvent.click(screen.getByRole('button', { name: 'Review Order' }))
      expect(screen.getByText('default (Live)')).toBeInTheDocument()
      expect(screen.getByText('Maker only')).toBeInTheDocument()
      expect(screen.getByText('Reduce Only')).toBeInTheDocument()

      mockHookState.wallets = previousWallets?.filter(wallet => wallet.public_id !== 'wallet-1')
      rerender(<NewOrderModal open={true} onClose={onClose} />)
      const disabledConfirm = screen.getByRole('button', { name: 'Confirm Order' })

      await userEvent.click(disabledConfirm)
      expect(mockMutateAsync).not.toHaveBeenCalled()

      mockHookState.wallets = previousWallets
      rerender(<NewOrderModal open={true} onClose={onClose} />)
      expect(screen.getByText('Maker only')).toBeInTheDocument()
      expect(screen.getByText('Reduce Only')).toBeInTheDocument()
      await userEvent.click(screen.getByRole('button', { name: 'Confirm Order' }))

      expect(mockMutateAsync).toHaveBeenCalledTimes(1)
      expect(mockMutateAsync).toHaveBeenCalledWith(
        expect.objectContaining({
          wallet_public_id: 'wallet-1',
          mode: 'live',
          exchange: 'kraken_futures',
          post_only: true,
          reduce_only: true,
        })
      )
    } finally {
      mockHookState.exchanges = previousExchanges
      mockHookState.wallets = previousWallets
    }
  })

  it('requires a new review when the selected wallet changes from live to paper', async () => {
    const previous = mockHookState.wallets
    const onClose = vi.fn()

    useAppStore.setState({ currentWalletPublicId: 'wallet-1' })

    try {
      const { rerender } = render(<NewOrderModal open={true} onClose={onClose} />, {
        wrapper: createWrapper(),
      })

      fillLimitOrder()
      await userEvent.click(screen.getByRole('button', { name: 'Review Order' }))
      expect(screen.getByText('default (Live)')).toBeInTheDocument()

      mockHookState.wallets = previous?.map(wallet =>
        wallet.public_id === 'wallet-1' ? { ...wallet, is_paper: true } : wallet
      )
      rerender(<NewOrderModal open={true} onClose={onClose} />)
      const confirm = screen.getByRole('button', { name: 'Confirm Order' })

      expect(confirm).toBeDisabled()
      await userEvent.click(confirm)
      expect(mockMutateAsync).not.toHaveBeenCalled()

      await userEvent.click(screen.getByRole('button', { name: 'Back' }))
      await userEvent.click(screen.getByRole('button', { name: 'Review Order' }))
      expect(screen.getByText('default (Paper)')).toBeInTheDocument()

      mockMutateAsync.mockResolvedValueOnce({})
      await userEvent.click(screen.getByRole('button', { name: 'Confirm Order' }))

      expect(mockMutateAsync).toHaveBeenCalledTimes(1)
      expect(mockMutateAsync).toHaveBeenCalledWith(
        expect.objectContaining({ wallet_public_id: 'wallet-1', mode: 'paper' })
      )
    } finally {
      mockHookState.wallets = previous
    }
  })

  it('resets maker-only when a changed order type cannot carry it', async () => {
    render(<NewOrderModal open={true} onClose={vi.fn()} />, { wrapper: createWrapper() })
    fireEvent.change(screen.getByLabelText('Wallet'), { target: { value: 'wallet-1' } })
    await userEvent.click(screen.getByRole('checkbox', { name: 'Maker only' }))
    fireEvent.change(screen.getByLabelText('Order Type'), { target: { value: 'market' } })
    fireEvent.change(screen.getByLabelText('Order Type'), { target: { value: 'limit' } })
    expect(screen.getByRole('checkbox', { name: 'Maker only' })).not.toBeChecked()
  })

  it('resets futures modifiers when switching away from live wallet mode', async () => {
    const previous = mockHookState.exchanges

    mockHookState.exchanges = { payload: ['kraken_futures'] }

    try {
      render(<NewOrderModal open={true} onClose={vi.fn()} />, { wrapper: createWrapper() })
      fireEvent.change(screen.getByLabelText('Wallet'), { target: { value: 'wallet-1' } })
      fillLimitOrder()
      await userEvent.click(screen.getByRole('checkbox', { name: 'Maker only' }))
      await userEvent.click(screen.getByRole('checkbox', { name: 'Reduce Only' }))
      fireEvent.change(screen.getByLabelText('Wallet'), { target: { value: 'wallet-2' } })
      expect(screen.getByLabelText('Quantity')).toHaveValue(null)
      fireEvent.change(screen.getByLabelText('Wallet'), { target: { value: 'wallet-1' } })
      expect(screen.getByRole('checkbox', { name: 'Maker only' })).not.toBeChecked()
      expect(screen.getByRole('checkbox', { name: 'Reduce Only' })).not.toBeChecked()
    } finally {
      mockHookState.exchanges = previous
    }
  })

  it('rotates the submission key when changing a requested execution modifier', async () => {
    mockMutateAsync.mockRejectedValueOnce(new Error('Response lost')).mockResolvedValueOnce({})
    render(<NewOrderModal open={true} onClose={vi.fn()} />, { wrapper: createWrapper() })
    fireEvent.change(screen.getByLabelText('Wallet'), { target: { value: 'wallet-1' } })
    fillLimitOrder()
    await userEvent.click(screen.getByRole('checkbox', { name: 'Maker only' }))
    await confirmOrder()
    await screen.findByText('Response lost')
    await userEvent.click(screen.getByRole('checkbox', { name: 'Maker only' }))
    await confirmOrder()

    const first = mockMutateAsync.mock.calls[0]?.[0] as Record<string, unknown>
    const changed = mockMutateAsync.mock.calls[1]?.[0] as Record<string, unknown>

    expect(first.post_only).toBe(true)
    expect(changed).not.toHaveProperty('post_only')
    expect(changed.idempotency_key).not.toBe(first.idempotency_key)
  })

  it.each(['success', 'error'] as const)(
    'ignores stale %s completion after a new ticket starts another pending submission',
    async (outcome: 'success' | 'error') => {
      const first = pendingSubmission()
      const second = pendingSubmission()
      const onClose = vi.fn()

      mockMutateAsync.mockImplementationOnce(() => {
        mockCreateOrderState.isPending = true

        return first.promise
      })
      mockMutateAsync.mockImplementationOnce(() => second.promise)
      const { rerender } = render(<NewOrderModal open={true} onClose={onClose} />, {
        wrapper: createWrapper(),
      })

      fillLimitOrder()
      await confirmOrder()
      rerender(<NewOrderModal open={false} onClose={onClose} />)
      rerender(<NewOrderModal open={true} onClose={onClose} />)
      await userEvent.click(screen.getByRole('button', { name: 'Back' }))
      fireEvent.change(screen.getByLabelText('Quantity'), { target: { value: '2' } })
      await userEvent.click(screen.getByRole('button', { name: 'Review Order' }))
      expect(screen.getByRole('button', { name: 'Confirm Order' })).toBeEnabled()
      await userEvent.click(screen.getByRole('button', { name: 'Confirm Order' }))
      expect(mockMutateAsync).toHaveBeenCalledTimes(2)
      await act(async () => {
        if (outcome === 'success') first.resolve()
        else first.reject(new Error('Stale request failed'))
      })
      expect(onClose).not.toHaveBeenCalled()
      expect(screen.getByRole('heading', { name: 'Confirm Order' })).toBeInTheDocument()
      expect(screen.queryByText('Stale request failed')).not.toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: 'Submitting...' }))
      expect(mockMutateAsync).toHaveBeenCalledTimes(2)
      await act(async () => {
        second.resolve()
      })
      expect(onClose).toHaveBeenCalledTimes(1)
    }
  )

  it('blocks confirmation when the reviewed instrument becomes market-data-only', async () => {
    const previous = mockHookState.instruments
    const onClose = vi.fn()
    const { rerender } = render(<NewOrderModal open={true} onClose={onClose} />, {
      wrapper: createWrapper(),
    })

    fillLimitOrder()
    await userEvent.click(screen.getByRole('button', { name: 'Review Order' }))
    mockHookState.instruments = { payload: [{ symbol: 'BTC-USD', can_trade: false }] }

    try {
      rerender(<NewOrderModal open={true} onClose={onClose} />)
      const confirm = screen.getByRole('button', { name: 'Confirm Order' })

      expect(confirm).toBeDisabled()
      expect(screen.getByRole('alert')).toHaveTextContent(
        'This instrument is observation-only — place orders on an execution-capable instrument.'
      )
      fireEvent.click(confirm)
      expect(mockMutateAsync).not.toHaveBeenCalled()
    } finally {
      mockHookState.instruments = previous
    }
  })

  it.each([
    ['is absent from an unavailable catalog', undefined],
    [
      'is cached after a catalog request fails',
      { payload: [{ symbol: 'BTC-USD', can_trade: true }], isError: true },
    ],
    ['is removed', { payload: [{ symbol: 'ETH-USD', can_trade: true }] }],
    [
      'is unresolved',
      { payload: [{ symbol: 'BTC-USD', can_trade: true, instrument_resolved: false }] },
    ],
    [
      'has no public ID',
      { payload: [{ symbol: 'BTC-USD', can_trade: true, instrument_public_id: '' }] },
    ],
    [
      'gets a new public ID',
      {
        payload: [{ symbol: 'BTC-USD', can_trade: true, instrument_public_id: 'different-btc-id' }],
      },
    ],
    [
      'belongs to a different exchange',
      { payload: [{ symbol: 'BTC-USD', can_trade: true, exchange: 'walutomat' }] },
    ],
  ] satisfies [string, MockInstrumentCatalog | undefined][])(
    'keeps the review visible but blocks confirm when its instrument %s',
    async (_reason: string, catalog: MockInstrumentCatalog | undefined): Promise<void> => {
      const previous = mockHookState.instruments
      const onClose = vi.fn()

      try {
        const { rerender } = render(<NewOrderModal open={true} onClose={onClose} />, {
          wrapper: createWrapper(),
        })

        fillLimitOrder()
        await userEvent.click(screen.getByRole('button', { name: 'Review Order' }))
        expect(screen.getByRole('button', { name: 'Confirm Order' })).toBeEnabled()
        mockHookState.instruments = catalog
        rerender(<NewOrderModal open={true} onClose={onClose} />)

        expect(screen.getByRole('heading', { name: 'Confirm Order' })).toBeInTheDocument()
        expect(screen.getByText('BTC-USD')).toBeVisible()
        expect(screen.getByText('0.5')).toBeVisible()
        expect(screen.getByText('50000.00 USD')).toBeVisible()
        expect(screen.queryByText(/NaN/)).not.toBeInTheDocument()
        expect(screen.getByRole('alert')).toHaveTextContent(
          'This instrument is not recognised. Reload the list and try again.'
        )
        const confirm = screen.getByRole('button', { name: 'Confirm Order' })

        expect(confirm).toBeDisabled()
        confirm.removeAttribute('disabled')
        fireEvent.click(confirm)
        confirm.setAttribute('disabled', '')
        expect(mockMutateAsync).not.toHaveBeenCalled()

        mockHookState.instruments = previous
        rerender(<NewOrderModal open={true} onClose={onClose} />)
        expect(screen.getByRole('button', { name: 'Confirm Order' })).toBeDisabled()

        await userEvent.click(screen.getByRole('button', { name: 'Back' }))
        expect(screen.getByLabelText('Instrument')).toHaveValue('BTC-USD')
        expect(screen.getByLabelText('Quantity')).toHaveValue(0.5)
        expect(screen.getByLabelText('Price')).toHaveValue(50000)
        expect(screen.getByRole('button', { name: 'Review Order' })).toBeEnabled()

        await userEvent.click(screen.getByRole('button', { name: 'Review Order' }))
        expect(screen.getByRole('button', { name: 'Confirm Order' })).toBeEnabled()
      } finally {
        mockHookState.instruments = previous
      }
    }
  )

  it('ignores an old successful request after the ticket unmounts and is created again', async () => {
    const pending = pendingSubmission()
    const onClose = vi.fn()

    mockMutateAsync.mockImplementationOnce(() => pending.promise)
    const previous = render(<NewOrderModal open={true} onClose={onClose} />, {
      wrapper: createWrapper(),
    })

    fillLimitOrder()
    await confirmOrder()
    previous.unmount()
    render(<NewOrderModal open={true} onClose={onClose} />, { wrapper: createWrapper() })
    fireEvent.change(screen.getByLabelText('Quantity'), { target: { value: '2' } })
    await act(async () => {
      pending.resolve()
    })
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.getByLabelText('Quantity')).toHaveValue(2)
  })

  it('does not advertise margin or add leverage fields to an xStock order', async () => {
    const previous = mockHookState.instruments

    mockHookState.instruments = {
      payload: [{ symbol: 'NVDAx-EUR', can_trade: true, supports_margin: false }],
    }

    try {
      render(<NewOrderModal open={true} onClose={vi.fn()} />, { wrapper: createWrapper() })
      expect(screen.queryByLabelText('Leverage')).not.toBeInTheDocument()
      expect(screen.queryByRole('checkbox', { name: 'Reduce Only' })).not.toBeInTheDocument()
      fillLimitOrder()
      await confirmOrder()
      const body = mockMutateAsync.mock.calls[0]?.[0] as Record<string, unknown>

      expect(body.instrument).toBe('NVDAx-EUR')
      expect(body).not.toHaveProperty('leverage')
      expect(body).not.toHaveProperty('reduce_only')
    } finally {
      mockHookState.instruments = previous
    }
  })

  it.each([false, null, undefined] as const)(
    'hides Leverage on live Kraken Spot when supports_margin is %s and clears prefilled modifiers (#788)',
    async supportsMargin => {
      const previous = mockHookState.instruments

      mockHookState.instruments = {
        payload: [
          {
            symbol: 'NVDAx-EUR',
            can_trade: true,
            instrument_public_id: 'inst-nvdax',
            instrument_kind: 'spot',
            ...(supportsMargin === undefined ? {} : { supports_margin: supportsMargin }),
          },
        ],
      }
      mockMutateAsync.mockResolvedValueOnce({})

      try {
        render(
          <NewOrderModal
            open={true}
            onClose={vi.fn()}
            initialValues={{
              exchange: 'kraken',
              instrumentSymbol: 'NVDAx-EUR',
              instrumentPublicId: 'inst-nvdax',
              walletPublicId: 'wallet-1',
              side: 'buy',
              orderType: 'limit',
              quantity: '1',
              leverage: 2,
              reduceOnly: true,
            }}
          />,
          { wrapper: createWrapper() }
        )
        expect(screen.queryByLabelText('Leverage')).not.toBeInTheDocument()
        expect(screen.queryByRole('checkbox', { name: 'Reduce Only' })).not.toBeInTheDocument()
        fireEvent.change(screen.getByLabelText('Price'), { target: { value: '100' } })
        await confirmOrder()
        const body = mockMutateAsync.mock.calls[0]?.[0] as Record<string, unknown>

        expect(body.instrument).toBe('NVDAx-EUR')
        expect(body).not.toHaveProperty('leverage')
        expect(body).not.toHaveProperty('reduce_only')
      } finally {
        mockHookState.instruments = previous
      }
    }
  )

  it('defaults to the active live wallet and live mode on open without an editable mode select', async () => {
    mockMutateAsync.mockResolvedValueOnce({})
    useAppStore.setState({ currentWalletPublicId: 'wallet-1' })

    render(<NewOrderModal open={true} onClose={vi.fn()} />, { wrapper: createWrapper() })

    expect((screen.getByLabelText('Wallet') as HTMLSelectElement).value).toBe('wallet-1')
    expect(screen.queryByRole('combobox', { name: 'Mode' })).not.toBeInTheDocument()
    expect(screen.getByTestId('new-order-mode-display')).toHaveTextContent('Live')
    expect(screen.getByTestId('new-order-mode-display')).toHaveClass('text-warning-700')

    fillLimitOrder()
    await userEvent.click(screen.getByRole('button', { name: 'Review Order' }))
    expect(screen.getByText('Wallet')).toBeInTheDocument()
    expect(screen.getByText('default (Live)')).toBeInTheDocument()
    expect(screen.getByText('Live')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Confirm Order' }))
    expect(mockMutateAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        wallet_public_id: 'wallet-1',
        mode: 'live',
      })
    )
  })

  it('defaults to the active paper wallet and paper mode on open', async () => {
    mockMutateAsync.mockResolvedValueOnce({})
    useAppStore.setState({ currentWalletPublicId: 'wallet-2' })

    render(<NewOrderModal open={true} onClose={vi.fn()} />, { wrapper: createWrapper() })

    expect((screen.getByLabelText('Wallet') as HTMLSelectElement).value).toBe('wallet-2')
    expect(screen.getByTestId('new-order-mode-display')).toHaveTextContent('Paper')

    fillLimitOrder()
    await userEvent.click(screen.getByRole('button', { name: 'Review Order' }))
    expect(screen.getByText('Wallet')).toBeInTheDocument()
    expect(screen.getByText('paper (Paper)')).toBeInTheDocument()
    expect(screen.getByText('Paper')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Confirm Order' }))
    expect(mockMutateAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        wallet_public_id: 'wallet-2',
        mode: 'paper',
      })
    )
  })

  it('falls back to the first paper wallet and paper mode when no wallet is active', async () => {
    mockMutateAsync.mockResolvedValueOnce({})
    useAppStore.setState({ currentWalletPublicId: null })

    render(<NewOrderModal open={true} onClose={vi.fn()} />, { wrapper: createWrapper() })

    expect((screen.getByLabelText('Wallet') as HTMLSelectElement).value).toBe('wallet-2')
    expect(screen.getByTestId('new-order-mode-display')).toHaveTextContent('Paper')

    fillLimitOrder()
    await confirmOrder()
    expect(mockMutateAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        wallet_public_id: 'wallet-2',
        mode: 'paper',
      })
    )
  })

  it('flips displayed and submitted mode when switching between paper and live wallets', async () => {
    mockMutateAsync.mockResolvedValue({})
    useAppStore.setState({ currentWalletPublicId: 'wallet-2' })

    render(<NewOrderModal open={true} onClose={vi.fn()} />, { wrapper: createWrapper() })

    expect(screen.getByTestId('new-order-mode-display')).toHaveTextContent('Paper')

    fireEvent.change(screen.getByLabelText('Wallet'), { target: { value: 'wallet-1' } })
    expect(screen.getByTestId('new-order-mode-display')).toHaveTextContent('Live')
    expect(screen.getByTestId('new-order-mode-display')).toHaveClass('text-warning-700')

    fillLimitOrder()
    await userEvent.click(screen.getByRole('button', { name: 'Review Order' }))
    expect(screen.getByText('default (Live)')).toBeInTheDocument()
    expect(screen.getByText('Live')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Confirm Order' }))

    expect(mockMutateAsync).toHaveBeenLastCalledWith(
      expect.objectContaining({
        wallet_public_id: 'wallet-1',
        mode: 'live',
      })
    )
  })

  it('never silently selects a live wallet when no active wallet or paper wallet exists', async () => {
    const previous = mockHookState.wallets

    mockHookState.wallets = [{ public_id: 'wallet-1', label: 'default', is_paper: false }]

    try {
      render(<NewOrderModal open={true} onClose={vi.fn()} />, { wrapper: createWrapper() })

      expect((screen.getByLabelText('Wallet') as HTMLSelectElement).value).toBe('')
      expect(screen.getByTestId('new-order-mode-display')).toHaveTextContent('Paper')

      fillLimitOrder()
      await userEvent.click(screen.getByRole('button', { name: 'Review Order' }))
      expect(screen.getByText('All required fields must be filled')).toBeInTheDocument()
      expect(mockMutateAsync).not.toHaveBeenCalled()

      fireEvent.change(screen.getByLabelText('Wallet'), { target: { value: 'wallet-1' } })
      expect(screen.getByTestId('new-order-mode-display')).toHaveTextContent('Live')

      fireEvent.change(screen.getByLabelText('Wallet'), { target: { value: '' } })
      expect(screen.getByTestId('new-order-mode-display')).toHaveTextContent('Paper')
    } finally {
      mockHookState.wallets = previous
    }
  })

  it('falls back to paper when active wallet id is missing from wallet list', () => {
    useAppStore.setState({ currentWalletPublicId: 'missing-wallet' })

    render(<NewOrderModal open={true} onClose={vi.fn()} />, { wrapper: createWrapper() })

    expect((screen.getByLabelText('Wallet') as HTMLSelectElement).value).toBe('wallet-2')
    expect(screen.getByTestId('new-order-mode-display')).toHaveTextContent('Paper')
  })

  it('keeps wallet unselected and mode paper when wallets list is empty', () => {
    const previous = mockHookState.wallets

    mockHookState.wallets = []

    try {
      render(<NewOrderModal open={true} onClose={vi.fn()} />, { wrapper: createWrapper() })

      expect((screen.getByLabelText('Wallet') as HTMLSelectElement).value).toBe('')
      expect(screen.getByTestId('new-order-mode-display')).toHaveTextContent('Paper')
    } finally {
      mockHookState.wallets = previous
    }
  })

  it('applies active wallet defaults on open and refreshes after cancel when active wallet changes', async () => {
    const onClose = vi.fn()
    const { rerender } = render(<NewOrderModal open={false} onClose={onClose} />, {
      wrapper: createWrapper(),
    })

    useAppStore.setState({ currentWalletPublicId: 'wallet-1' })
    rerender(<NewOrderModal open={true} onClose={onClose} />)

    expect((screen.getByLabelText('Wallet') as HTMLSelectElement).value).toBe('wallet-1')
    expect(screen.getByTestId('new-order-mode-display')).toHaveTextContent('Live')

    fireEvent.change(screen.getByLabelText('Wallet'), { target: { value: 'wallet-2' } })
    expect(screen.getByTestId('new-order-mode-display')).toHaveTextContent('Paper')

    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    rerender(<NewOrderModal open={false} onClose={onClose} />)
    useAppStore.setState({ currentWalletPublicId: 'wallet-2' })
    rerender(<NewOrderModal open={true} onClose={onClose} />)

    expect((screen.getByLabelText('Wallet') as HTMLSelectElement).value).toBe('wallet-2')
    expect(screen.getByTestId('new-order-mode-display')).toHaveTextContent('Paper')
  })

  it('falls back to wallet public id in confirmation if wallet metadata is absent', async () => {
    const previous = mockHookState.wallets
    const { rerender } = render(<NewOrderModal open={true} onClose={vi.fn()} />, {
      wrapper: createWrapper(),
    })

    fillLimitOrder()
    await userEvent.click(screen.getByRole('button', { name: 'Review Order' }))
    mockHookState.wallets = []

    try {
      rerender(<NewOrderModal open={true} onClose={vi.fn()} />)
      expect(screen.getByText('wallet-2')).toBeInTheDocument()
    } finally {
      mockHookState.wallets = previous
    }
  })

  describe('summary of the order', () => {
    const HALTED = 'Live trading is halted. This order may be refused.'
    const REDUCE_ONLY =
      'Live trading is in reduce-only mode. Orders that increase a position may be refused.'
    const UNKNOWN = 'Live trading status could not be read. This order may be refused.'
    const previous = mockHookState.instruments

    const review = async (kind: string, type: string, terms: Record<string, string>) => {
      mockHookState.instruments = {
        payload: [{ symbol: 'BTC-USD', can_trade: true, instrument_kind: kind }],
      }
      render(<NewOrderModal open={true} onClose={vi.fn()} />, { wrapper: createWrapper() })
      fireEvent.change(screen.getByLabelText('Order Type'), { target: { value: type } })

      for (const [label, value] of Object.entries(terms)) {
        fireEvent.change(screen.getByLabelText(label), { target: { value } })
      }

      await userEvent.click(screen.getByRole('button', { name: 'Review Order' }))
      await screen.findByRole('button', { name: 'Confirm Order' })
    }

    const valueOf = (label: string) => screen.getByText(label).nextElementSibling

    afterEach(async () => {
      mockHookState.instruments = previous
      Object.assign(mockLiveSafety, { mode: 'enabled', latch: 'released' })
      await i18n.changeLanguage('en')
    })

    it.each([
      ['spot', 'limit', { Quantity: '0.5', Price: '50000.1' }, '25000.05 USD'],
      ['spot', 'stop', { Quantity: '3', 'Stop Price': '64000.1' }, '192000.30 USD'],
      ['etf', 'stop_limit', { Quantity: '2', Price: '10', 'Stop Price': '11' }, '20.00 USD'],
      ['spot', 'market', { Quantity: '0.5' }, 'Depends on the market price'],
    ])('shows the value of a %s %s order', async (kind, type, terms, value) => {
      await review(kind, type, terms)

      expect(valueOf('Order value')?.textContent).toBe(value)
    })

    it('shows no value for a contract, because its multiplier is unknown', async () => {
      await review('future', 'limit', { Quantity: '1', Price: '50000' })

      expect(valueOf('Price')?.textContent).toBe('50000.00 USD')
      expect(screen.queryByText('Order value')).not.toBeInTheDocument()
    })

    it('writes quantity, price and value with the decimal mark of the language', async () => {
      await review('spot', 'limit', { Quantity: '0.5', Price: '50000.1' })
      await act(async () => {
        await i18n.changeLanguage('pl')
      })

      expect(valueOf('Ilość')?.textContent).toBe('0,5')
      expect(valueOf('Cena')?.textContent).toBe('50000,10 USD')
      expect(valueOf('Wartość zlecenia')?.textContent).toBe('25000,05 USD')
    })

    it.each([
      ['halted', 'released', HALTED],
      ['enabled', 'latched', HALTED],
      ['reduce_only', 'latched', HALTED],
      ['unknown', 'latched', HALTED],
      ['reduce_only', 'released', REDUCE_ONLY],
      ['reduce_only', 'unknown', REDUCE_ONLY],
      ['unknown', 'released', UNKNOWN],
      ['unknown', 'unknown', UNKNOWN],
      ['enabled', 'unknown', UNKNOWN],
    ])('warns on a live order for mode %s and latch %s', async (mode, latch, expectedNotice) => {
      Object.assign(mockLiveSafety, { mode, latch })
      useAppStore.setState({ currentWalletPublicId: 'wallet-1' })
      await review('spot', 'limit', { Quantity: '0.5', Price: '50000' })

      expect(screen.getByRole('status')).toHaveTextContent(expectedNotice)
      expect(screen.getByRole('button', { name: 'Confirm Order' })).toBeEnabled()
    })

    it.each([
      ['wallet-1', 'enabled', 'released'],
      ['wallet-2', 'halted', 'latched'],
      ['wallet-2', 'reduce_only', 'released'],
      ['wallet-2', 'unknown', 'unknown'],
    ])('says nothing for %s with mode %s and latch %s', async (wallet, mode, latch) => {
      Object.assign(mockLiveSafety, { mode, latch })
      useAppStore.setState({ currentWalletPublicId: wallet })
      await review('spot', 'limit', { Quantity: '0.5', Price: '50000' })

      expect(screen.queryByRole('status')).not.toBeInTheDocument()
    })
  })

  describe('Kraken Spot 2x leverage and reduce-only (#782)', () => {
    it.each(['buy', 'sell'] as const)(
      'opens a live Kraken Spot %s order with 2x leverage, shows review leverage and full value, and omits reduce_only when unchecked',
      async side => {
        const previous = mockHookState.instruments

        mockHookState.instruments = {
          payload: [
            { symbol: 'BTC-USD', can_trade: true, instrument_kind: 'spot', supports_margin: true },
          ],
        }
        mockMutateAsync.mockResolvedValueOnce({})

        try {
          render(<NewOrderModal open={true} onClose={vi.fn()} />, { wrapper: createWrapper() })
          fireEvent.change(screen.getByLabelText('Wallet'), { target: { value: 'wallet-1' } })
          fireEvent.change(screen.getByLabelText('Side'), { target: { value: side } })

          const leverageSelect = screen.getByLabelText('Leverage') as HTMLSelectElement
          const optionValues = Array.from(leverageSelect.options).map(opt => opt.value)

          expect(optionValues).toEqual(['', '2'])
          expect(screen.queryByRole('checkbox', { name: 'Reduce Only' })).not.toBeInTheDocument()

          fillLimitOrder()
          fireEvent.change(leverageSelect, { target: { value: '2' } })
          expect(screen.getByRole('checkbox', { name: 'Reduce Only' })).toBeInTheDocument()

          await userEvent.click(screen.getByRole('button', { name: 'Review Order' }))
          expect(screen.getByTestId('review-order-leverage')).toHaveTextContent('2x')
          expect(screen.getByTestId('review-order-full-value-note')).toHaveTextContent(
            'Wallet limits count the full value of the order.'
          )
          expect(screen.getByText('25000.00 USD')).toBeInTheDocument()
          expect(screen.queryByText('Reduce Only')).not.toBeInTheDocument()

          await userEvent.click(screen.getByRole('button', { name: 'Confirm Order' }))
          expect(mockMutateAsync).toHaveBeenCalledWith(
            expect.objectContaining({
              exchange: 'kraken',
              mode: 'live',
              side,
              quantity: 0.5,
              price: 50000,
              leverage: 2,
            })
          )
          expect(mockMutateAsync.mock.calls[0]?.[0]).not.toHaveProperty('reduce_only')
        } finally {
          mockHookState.instruments = previous
        }
      }
    )

    it.each(['buy', 'sell'] as const)(
      'closes a live Kraken Spot leveraged position on %s with 2x leverage and reduce_only',
      async side => {
        mockMutateAsync.mockResolvedValueOnce({})
        render(<NewOrderModal open={true} onClose={vi.fn()} />, { wrapper: createWrapper() })
        fireEvent.change(screen.getByLabelText('Wallet'), { target: { value: 'wallet-1' } })
        fireEvent.change(screen.getByLabelText('Side'), { target: { value: side } })
        fireEvent.change(screen.getByLabelText('Order Type'), { target: { value: 'market' } })
        fireEvent.change(screen.getByLabelText('Quantity'), { target: { value: '0.25' } })
        fireEvent.change(screen.getByLabelText('Leverage'), { target: { value: '2' } })

        const reduceCheckbox = screen.getByRole('checkbox', { name: 'Reduce Only' })

        await userEvent.click(reduceCheckbox)
        expect(reduceCheckbox).toBeChecked()

        await userEvent.click(screen.getByRole('button', { name: 'Review Order' }))
        expect(screen.getByTestId('review-order-leverage')).toHaveTextContent('2x')
        expect(screen.getByText('Reduce Only')).toBeInTheDocument()

        await userEvent.click(screen.getByRole('button', { name: 'Confirm Order' }))
        expect(mockMutateAsync).toHaveBeenCalledWith(
          expect.objectContaining({
            exchange: 'kraken',
            mode: 'live',
            side,
            order_type: 'market',
            quantity: 0.25,
            leverage: 2,
            reduce_only: true,
          })
        )
      }
    )

    it('clears reduce_only without wiping quantity when switching leverage back to no leverage, and hides controls on market-data-only instruments', async () => {
      const previous = mockHookState.instruments

      mockHookState.instruments = {
        payload: [
          { symbol: 'BTC-USD', can_trade: true, instrument_kind: 'spot', supports_margin: true },
          {
            symbol: 'NVDAx-USD',
            can_trade: false,
            instrument_kind: 'spot',
            supports_margin: false,
          },
        ],
      }

      try {
        render(<NewOrderModal open={true} onClose={vi.fn()} />, { wrapper: createWrapper() })
        fireEvent.change(screen.getByLabelText('Wallet'), { target: { value: 'wallet-1' } })
        fireEvent.change(screen.getByLabelText('Quantity'), { target: { value: '0.4' } })
        fireEvent.change(screen.getByLabelText('Leverage'), { target: { value: '2' } })
        await userEvent.click(screen.getByRole('checkbox', { name: 'Reduce Only' }))

        fireEvent.change(screen.getByLabelText('Leverage'), { target: { value: '' } })
        expect(screen.queryByRole('checkbox', { name: 'Reduce Only' })).not.toBeInTheDocument()
        expect(screen.getByLabelText('Quantity')).toHaveValue(0.4)

        fireEvent.change(screen.getByLabelText('Leverage'), { target: { value: '2' } })
        expect(screen.getByRole('checkbox', { name: 'Reduce Only' })).not.toBeChecked()

        fireEvent.change(screen.getByLabelText('Wallet'), { target: { value: 'wallet-2' } })
        expect(screen.queryByLabelText('Leverage')).not.toBeInTheDocument()
        expect(screen.getByLabelText('Quantity')).toHaveValue(null)

        fireEvent.change(screen.getByLabelText('Wallet'), { target: { value: 'wallet-1' } })
        fireEvent.change(screen.getByLabelText('Instrument'), { target: { value: 'NVDAx-USD' } })
        expect(screen.queryByLabelText('Leverage')).not.toBeInTheDocument()
        expect(screen.queryByRole('checkbox', { name: 'Reduce Only' })).not.toBeInTheDocument()
      } finally {
        mockHookState.instruments = previous
      }
    })

    it('keeps 2x leverage and reduce-only when switching from limit to market with Maker only ticked, clears reduce-only on side change, and clears both on wallet change', async () => {
      const previousWallets = mockHookState.wallets

      mockHookState.wallets = [
        { public_id: 'wallet-1', label: 'default', is_paper: false },
        { public_id: 'wallet-3', label: 'secondary live', is_paper: false },
        { public_id: 'wallet-2', label: 'paper', is_paper: true },
      ]

      try {
        render(<NewOrderModal open={true} onClose={vi.fn()} />, { wrapper: createWrapper() })
        fireEvent.change(screen.getByLabelText('Wallet'), { target: { value: 'wallet-1' } })
        fireEvent.change(screen.getByLabelText('Quantity'), { target: { value: '0.5' } })
        fireEvent.change(screen.getByLabelText('Price'), { target: { value: '50000' } })
        fireEvent.change(screen.getByLabelText('Leverage'), { target: { value: '2' } })
        await userEvent.click(screen.getByRole('checkbox', { name: 'Maker only' }))
        await userEvent.click(screen.getByRole('checkbox', { name: 'Reduce Only' }))

        fireEvent.change(screen.getByLabelText('Order Type'), { target: { value: 'market' } })
        expect(screen.queryByRole('checkbox', { name: 'Maker only' })).not.toBeInTheDocument()
        expect(screen.getByLabelText('Leverage')).toHaveValue('2')
        expect(screen.getByRole('checkbox', { name: 'Reduce Only' })).toBeChecked()
        expect(screen.getByLabelText('Quantity')).toHaveValue(0.5)

        fireEvent.change(screen.getByLabelText('Order Type'), { target: { value: 'limit' } })
        expect(screen.getByRole('checkbox', { name: 'Maker only' })).not.toBeChecked()
        expect(screen.getByLabelText('Leverage')).toHaveValue('2')
        expect(screen.getByRole('checkbox', { name: 'Reduce Only' })).toBeChecked()

        fireEvent.change(screen.getByLabelText('Side'), { target: { value: 'sell' } })
        expect(screen.getByLabelText('Leverage')).toHaveValue('2')
        expect(screen.getByRole('checkbox', { name: 'Reduce Only' })).not.toBeChecked()

        await userEvent.click(screen.getByRole('checkbox', { name: 'Reduce Only' }))
        expect(screen.getByRole('checkbox', { name: 'Reduce Only' })).toBeChecked()

        fireEvent.change(screen.getByLabelText('Wallet'), { target: { value: 'wallet-3' } })
        expect(screen.getByLabelText('Leverage')).toHaveValue('')
        expect(screen.queryByRole('checkbox', { name: 'Reduce Only' })).not.toBeInTheDocument()
      } finally {
        mockHookState.wallets = previousWallets
      }
    })

    it('hides leverage when no tradable instrument is chosen', () => {
      render(<NewOrderModal open={true} onClose={vi.fn()} />, { wrapper: createWrapper() })
      fireEvent.change(screen.getByLabelText('Wallet'), { target: { value: 'wallet-1' } })
      expect(screen.getByLabelText('Leverage')).toBeInTheDocument()

      fireEvent.change(screen.getByLabelText('Instrument'), { target: { value: '' } })
      expect(screen.queryByLabelText('Leverage')).not.toBeInTheDocument()
      expect(screen.queryByRole('checkbox', { name: 'Maker only' })).not.toBeInTheDocument()
      expect(screen.queryByRole('checkbox', { name: 'Reduce Only' })).not.toBeInTheDocument()
    })

    it('prefills a full leveraged short close from initialValues, locks close controls, and submits on confirmation', async () => {
      const previous = mockHookState.instruments

      mockHookState.instruments = {
        payload: [
          {
            symbol: 'BTC-USD',
            can_trade: true,
            instrument_public_id: 'inst-btc',
            instrument_kind: 'spot',
            supports_margin: true,
          },
          {
            symbol: 'ETH-USD',
            can_trade: true,
            instrument_public_id: 'inst-eth',
            instrument_kind: 'spot',
            supports_margin: true,
          },
        ],
      }
      mockMutateAsync.mockResolvedValueOnce({})
      useAppStore.setState({ currentWalletPublicId: 'wallet-2' })

      try {
        render(
          <NewOrderModal
            open={true}
            onClose={vi.fn()}
            initialValues={{
              exchange: 'kraken',
              instrumentSymbol: 'ETH-USD',
              instrumentPublicId: 'inst-eth',
              walletPublicId: 'wallet-1',
              side: 'buy',
              orderType: 'market',
              quantity: '0.75',
              leverage: 2,
              reduceOnly: true,
              closingPosition: true,
            }}
          />,
          { wrapper: createWrapper() }
        )

        expect(screen.getByTestId('new-order-full-close-note')).toHaveTextContent(
          'Prefilled for the full open position size.'
        )
        expect(screen.getByLabelText('Instrument')).toHaveValue('ETH-USD')
        expect(screen.getByLabelText('Side')).toHaveValue('buy')
        expect(screen.getByLabelText('Order Type')).toHaveValue('market')
        expect(screen.getByLabelText('Quantity')).toHaveValue(0.75)
        expect(screen.getByLabelText('Leverage')).toHaveValue('2')
        expect(screen.getByRole('checkbox', { name: 'Reduce Only' })).toBeChecked()
        expect(screen.getByLabelText('Wallet')).toHaveValue('wallet-1')

        fireEvent.change(screen.getByLabelText('Exchange'), { target: { value: 'walutomat' } })
        fireEvent.change(screen.getByLabelText('Instrument'), { target: { value: 'BTC-USD' } })
        fireEvent.change(screen.getByLabelText('Side'), { target: { value: 'sell' } })
        fireEvent.change(screen.getByLabelText('Wallet'), { target: { value: 'wallet-2' } })
        fireEvent.change(screen.getByLabelText('Leverage'), { target: { value: '' } })
        fireEvent.click(screen.getByRole('checkbox', { name: 'Reduce Only' }))

        expect(screen.getByLabelText('Exchange')).toHaveValue('kraken')
        expect(screen.getByLabelText('Instrument')).toHaveValue('ETH-USD')
        expect(screen.getByLabelText('Side')).toHaveValue('buy')
        expect(screen.getByLabelText('Wallet')).toHaveValue('wallet-1')
        expect(screen.getByLabelText('Leverage')).toHaveValue('2')
        expect(screen.getByRole('checkbox', { name: 'Reduce Only' })).toBeChecked()

        await userEvent.click(screen.getByRole('button', { name: 'Review Order' }))
        expect(screen.getByTestId('review-order-leverage')).toHaveTextContent('2x')
        expect(screen.getByText('Reduce Only')).toBeInTheDocument()
        expect(screen.getByText('Depends on the market price')).toBeInTheDocument()

        await userEvent.click(screen.getByRole('button', { name: 'Confirm Order' }))
        expect(mockMutateAsync).toHaveBeenCalledWith(
          expect.objectContaining({
            exchange: 'kraken',
            instrument: 'ETH-USD',
            instrument_public_id: 'inst-eth',
            wallet_public_id: 'wallet-1',
            mode: 'live',
            side: 'buy',
            order_type: 'market',
            quantity: 0.75,
            leverage: 2,
            reduce_only: true,
          })
        )
      } finally {
        mockHookState.instruments = previous
      }
    })

    it('refuses a closing prefill when walletPublicId or instrumentPublicId is missing or unmatched', () => {
      const { unmount } = render(
        <NewOrderModal
          open={true}
          onClose={vi.fn()}
          initialValues={{
            exchange: 'kraken',
            instrumentSymbol: 'BTC-USD',
            side: 'buy',
            orderType: 'market',
            quantity: '0.5',
            leverage: 2,
            reduceOnly: true,
            closingPosition: true,
          }}
        />,
        { wrapper: createWrapper() }
      )

      expect(screen.getByLabelText('Wallet')).toHaveValue('')
      expect(screen.getByLabelText('Instrument')).toHaveValue('')
      expect(screen.getByTestId('close-wallet-unavailable')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Review Order' })).toBeDisabled()
      unmount()

      render(
        <NewOrderModal
          open={true}
          onClose={vi.fn()}
          initialValues={{
            exchange: 'kraken',
            instrumentSymbol: 'BTC-USD',
            instrumentPublicId: 'BTC-USD',
            walletPublicId: 'wallet-2',
            side: 'buy',
            orderType: 'market',
            quantity: '0.5',
            leverage: 2,
            reduceOnly: true,
            closingPosition: true,
          }}
        />,
        { wrapper: createWrapper() }
      )

      expect(screen.getByLabelText('Wallet')).toHaveValue('')
      expect(screen.getByTestId('close-wallet-unavailable')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Review Order' })).toBeDisabled()
    })

    it('uses localized non-English copy for Kraken Spot leverage and close notes', async () => {
      await i18n.changeLanguage('de')

      try {
        render(
          <NewOrderModal
            open={true}
            onClose={vi.fn()}
            initialValues={{
              exchange: 'kraken',
              instrumentSymbol: 'BTC-USD',
              instrumentPublicId: 'BTC-USD',
              walletPublicId: 'wallet-1',
              side: 'buy',
              orderType: 'market',
              quantity: '0.25',
              leverage: 2,
              reduceOnly: true,
              closingPosition: true,
            }}
          />,
          { wrapper: createWrapper() }
        )

        expect(screen.getByTestId('new-order-full-close-note')).toHaveTextContent(
          'Für die gesamte offene Positionsgröße vorausgefüllt.'
        )
      } finally {
        await i18n.changeLanguage('en')
      }
    })

    it('keeps 2x leverage and Reduce Only across a temporary instrument catalog load failure', async () => {
      const previous = mockHookState.instruments

      mockMutateAsync.mockResolvedValueOnce({})

      try {
        const { rerender } = render(<NewOrderModal open={true} onClose={vi.fn()} />, {
          wrapper: createWrapper(),
        })

        fireEvent.change(screen.getByLabelText('Wallet'), { target: { value: 'wallet-1' } })
        fillLimitOrder()
        fireEvent.change(screen.getByLabelText('Leverage'), { target: { value: '2' } })
        await userEvent.click(screen.getByRole('checkbox', { name: 'Reduce Only' }))

        mockHookState.instruments = { payload: [], isError: true }
        rerender(<NewOrderModal open={true} onClose={vi.fn()} />)
        expect(screen.queryByLabelText('Leverage')).not.toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'Review Order' })).toBeDisabled()

        mockHookState.instruments = previous
        rerender(<NewOrderModal open={true} onClose={vi.fn()} />)
        expect(screen.getByLabelText('Leverage')).toHaveValue('2')
        expect(screen.getByRole('checkbox', { name: 'Reduce Only' })).toBeChecked()

        await userEvent.click(screen.getByRole('button', { name: 'Review Order' }))
        await userEvent.click(screen.getByRole('button', { name: 'Confirm Order' }))
        expect(mockMutateAsync).toHaveBeenCalledWith(
          expect.objectContaining({
            leverage: 2,
            reduce_only: true,
            quantity: 0.5,
            price: 50000,
          })
        )
      } finally {
        mockHookState.instruments = previous
      }
    })

    it('keeps 2x leverage and Reduce Only when the catalog temporarily marks the instrument non-tradable', async () => {
      const previous = mockHookState.instruments

      mockMutateAsync.mockResolvedValueOnce({})

      try {
        const { rerender } = render(<NewOrderModal open={true} onClose={vi.fn()} />, {
          wrapper: createWrapper(),
        })

        fireEvent.change(screen.getByLabelText('Wallet'), { target: { value: 'wallet-1' } })
        fillLimitOrder()
        fireEvent.change(screen.getByLabelText('Leverage'), { target: { value: '2' } })
        await userEvent.click(screen.getByRole('checkbox', { name: 'Reduce Only' }))

        mockHookState.instruments = { payload: [{ symbol: 'BTC-USD', can_trade: false }] }
        rerender(<NewOrderModal open={true} onClose={vi.fn()} />)
        expect(screen.queryByLabelText('Leverage')).not.toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'Review Order' })).toBeDisabled()

        mockHookState.instruments = previous
        rerender(<NewOrderModal open={true} onClose={vi.fn()} />)
        expect(screen.getByLabelText('Leverage')).toHaveValue('2')
        expect(screen.getByRole('checkbox', { name: 'Reduce Only' })).toBeChecked()
        expect(screen.getByLabelText('Quantity')).toHaveValue(0.5)
        expect(screen.getByLabelText('Price')).toHaveValue(50000)

        await userEvent.click(screen.getByRole('button', { name: 'Review Order' }))
        await userEvent.click(screen.getByRole('button', { name: 'Confirm Order' }))
        expect(mockMutateAsync).toHaveBeenCalledWith(
          expect.objectContaining({
            leverage: 2,
            reduce_only: true,
            quantity: 0.5,
            price: 50000,
          })
        )
      } finally {
        mockHookState.instruments = previous
      }
    })

    it('keeps the locked close draft when clicking Back after a failed catalog load and lets the user re-review once it recovers', async () => {
      const previous = mockHookState.instruments

      mockMutateAsync.mockResolvedValueOnce({})

      try {
        const closePrefill = {
          exchange: 'kraken',
          instrumentSymbol: 'BTC-USD',
          instrumentPublicId: 'BTC-USD',
          walletPublicId: 'wallet-1',
          side: 'buy' as const,
          orderType: 'market' as const,
          quantity: '0.75',
          maxQuantity: 0.75,
          positionIdentity: 'cycle-1',
          leverage: 2 as const,
          reduceOnly: true,
          closingPosition: true,
        }
        const { rerender } = render(
          <NewOrderModal open={true} onClose={vi.fn()} initialValues={closePrefill} />,
          { wrapper: createWrapper() }
        )

        await userEvent.click(screen.getByRole('button', { name: 'Review Order' }))
        expect(screen.getByRole('button', { name: 'Confirm Order' })).toBeEnabled()

        mockHookState.instruments = { payload: [], isError: true }
        rerender(<NewOrderModal open={true} onClose={vi.fn()} initialValues={closePrefill} />)
        expect(screen.getByRole('button', { name: 'Confirm Order' })).toBeDisabled()

        await userEvent.click(screen.getByRole('button', { name: 'Back' }))
        expect(screen.getByLabelText('Quantity')).toHaveValue(0.75)
        expect(screen.getByRole('button', { name: 'Review Order' })).toBeDisabled()

        mockHookState.instruments = previous
        rerender(<NewOrderModal open={true} onClose={vi.fn()} initialValues={closePrefill} />)
        expect(screen.getByLabelText('Instrument')).toHaveValue('BTC-USD')
        expect(screen.getByLabelText('Quantity')).toHaveValue(0.75)
        expect(screen.getByLabelText('Leverage')).toHaveValue('2')
        expect(screen.getByRole('checkbox', { name: 'Reduce Only' })).toBeChecked()
        expect(screen.getByRole('button', { name: 'Review Order' })).toBeEnabled()

        await userEvent.click(screen.getByRole('button', { name: 'Review Order' }))
        await userEvent.click(screen.getByRole('button', { name: 'Confirm Order' }))
        expect(mockMutateAsync).toHaveBeenCalledWith(
          expect.objectContaining({
            instrument: 'BTC-USD',
            quantity: 0.75,
            leverage: 2,
            reduce_only: true,
          })
        )
      } finally {
        mockHookState.instruments = previous
      }
    })

    it('blocks close confirmation when position maxQuantity shrinks below reviewed quantity or position identity changes', async () => {
      const onClose = vi.fn()
      const basePrefill = {
        exchange: 'kraken',
        instrumentSymbol: 'BTC-USD',
        instrumentPublicId: 'BTC-USD',
        walletPublicId: 'wallet-1',
        side: 'buy' as const,
        orderType: 'market' as const,
        quantity: '0.75',
        maxQuantity: 0.75,
        positionIdentity: 'cycle-1',
        leverage: 2 as const,
        reduceOnly: true,
        closingPosition: true,
      }
      const { rerender } = render(
        <NewOrderModal open={true} onClose={onClose} initialValues={basePrefill} />,
        { wrapper: createWrapper() }
      )

      await userEvent.click(screen.getByRole('button', { name: 'Review Order' }))
      expect(screen.getByRole('button', { name: 'Confirm Order' })).toBeEnabled()

      rerender(
        <NewOrderModal
          open={true}
          onClose={onClose}
          initialValues={{ ...basePrefill, maxQuantity: 0.5 }}
        />
      )
      expect(screen.getByRole('button', { name: 'Confirm Order' })).toBeDisabled()

      rerender(
        <NewOrderModal
          open={true}
          onClose={onClose}
          initialValues={{ ...basePrefill, positionIdentity: 'cycle-2' }}
        />
      )
      expect(screen.queryByRole('button', { name: 'Confirm Order' })).not.toBeInTheDocument()
      expect(screen.getByTestId('close-size-changed')).toBeInTheDocument()
    })

    it('uses explicit prefill walletPublicId and handles missing prefill instrument gracefully', () => {
      const previous = mockHookState.instruments

      mockHookState.instruments = {
        payload: [{ symbol: 'BTC-USD', can_trade: true, instrument_public_id: 'inst-btc' }],
      }

      try {
        render(
          <NewOrderModal
            open={true}
            onClose={vi.fn()}
            initialValues={{
              exchange: 'kraken',
              instrumentSymbol: 'SOL-USD',
              walletPublicId: 'wallet-1',
              side: 'buy',
              orderType: 'market',
              quantity: '1',
              leverage: 2,
              reduceOnly: true,
            }}
          />,
          { wrapper: createWrapper() }
        )

        expect(screen.getByLabelText('Wallet')).toHaveValue('wallet-1')
        expect(screen.getByRole('alert')).toHaveTextContent('This instrument is not recognised')
        expect(screen.getByRole('button', { name: 'Review Order' })).toBeDisabled()
      } finally {
        mockHookState.instruments = previous
      }
    })

    it('falls back to symbol match when prefill instrumentPublicId differs and displays plain-language modifier refusals', async () => {
      const { APIError } = await import('../../lib/apiClient')

      mockMutateAsync.mockRejectedValueOnce(
        new APIError('raw backend error', 400, 'Bad Request', {
          error_code: 'reduce_only_requires_margin',
        })
      )
      render(
        <NewOrderModal
          open={true}
          onClose={vi.fn()}
          initialValues={{
            exchange: 'kraken',
            instrumentSymbol: 'BTC-USD',
            instrumentPublicId: 'stale-id',
            side: 'buy',
            orderType: 'market',
            quantity: '0.1',
            leverage: 2,
            reduceOnly: true,
          }}
        />,
        { wrapper: createWrapper() }
      )

      await userEvent.click(screen.getByRole('button', { name: 'Review Order' }))
      await userEvent.click(screen.getByRole('button', { name: 'Confirm Order' }))
      expect(
        await screen.findByText(
          /Reduce Only on Kraken Spot applies only to leveraged margin orders/i
        )
      ).toBeInTheDocument()
    })

    it('falls back cleanly when preferred wallet is unknown, no live wallet exists, or prefill omits leverage', () => {
      const previousWallets = mockHookState.wallets

      mockHookState.wallets = [{ public_id: 'wallet-2', label: 'paper', is_paper: true }]

      try {
        const { unmount } = render(
          <NewOrderModal
            open={true}
            onClose={vi.fn()}
            initialValues={{
              exchange: 'kraken',
              instrumentSymbol: 'BTC-USD',
              walletPublicId: 'missing-wallet',
              side: 'buy',
              orderType: 'market',
              quantity: '0.2',
              leverage: 2,
              reduceOnly: true,
            }}
          />,
          { wrapper: createWrapper() }
        )

        expect(screen.getByLabelText('Wallet')).toHaveValue('wallet-2')
        unmount()

        render(
          <NewOrderModal
            open={true}
            onClose={vi.fn()}
            initialValues={{
              exchange: 'kraken',
              instrumentSymbol: 'BTC-USD',
              side: 'sell',
              orderType: 'limit',
              quantity: '0.2',
            }}
          />,
          { wrapper: createWrapper() }
        )
        expect(screen.getByLabelText('Quantity')).toHaveValue(0.2)
      } finally {
        mockHookState.wallets = previousWallets
      }
    })

    it('prefers a live wallet for a non-closing leveraged prefill when active wallet is paper', () => {
      useAppStore.setState({ currentWalletPublicId: 'wallet-2' })

      render(
        <NewOrderModal
          open={true}
          onClose={vi.fn()}
          initialValues={{
            exchange: 'kraken',
            instrumentSymbol: 'BTC-USD',
            side: 'buy',
            orderType: 'limit',
            quantity: '0.2',
            leverage: 2,
          }}
        />,
        { wrapper: createWrapper() }
      )

      expect(screen.getByLabelText('Wallet')).toHaveValue('wallet-1')
    })
  })
})
