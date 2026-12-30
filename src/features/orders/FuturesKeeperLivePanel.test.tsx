import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { FuturesKeeperLivePanel } from './FuturesKeeperLivePanel'
import { APIError } from '../../lib/api/error'
import * as keeperApi from '../../lib/api/futures-keeper'
import type {
  FuturesKeeperContractPreview,
  FuturesKeeperOwnerStateResponse,
  FuturesKeeperRequestView,
  UserProfile,
} from '../../types/api'
import { Permission, ROLE_PERMISSIONS } from '../../types/permissions.generated'

const authState: { isAuthenticated: boolean; user: UserProfile | null } = {
  isAuthenticated: true,
  user: null,
}
let isReadOnlyState = false
const appState: { currentWalletPublicId: string | null } = { currentWalletPublicId: null }

vi.mock('../../stores/auth', () => ({
  useAuth: () => authState,
}))

vi.mock('../../hooks/useIsReadOnly', () => ({
  useIsReadOnly: () => isReadOnlyState,
}))

vi.mock('../../stores/app', () => ({
  useAppStore: (select: (state: typeof appState) => unknown) => select(appState),
}))

const OWNER_USER: UserProfile = {
  type: 'user_profile',
  sequence_id: 1,
  public_id: '01950000-0000-7000-8000-000000000099',
  timestamp: '2026-12-29T00:00:00Z',
  session_id: 'session-owner',
  username: 'owner',
  role: 'admin',
  is_active: true,
  created_at: '2026-12-29T00:00:00Z',
  operator_public_ids: [],
  effective_permissions: [Permission.OPERATE_FUTURES_KEEPER_LIVE],
  delegate_public_id: null,
}

const WALLET_ID = '01950000-0000-7000-8000-000000000001'
const OTHER_WALLET_ID = '01950000-0000-7000-8000-000000000011'
const OTHER_OWNER_ID = '01950000-0000-7000-8000-000000000098'
const CREDENTIAL_ID = '01950000-0000-7000-8000-000000000002'
const PROOF_ID = '01950000-0000-7000-8000-000000000003'
const OPEN_ID = '01950000-0000-7000-8000-000000000004'
const CLOSE_ID = '01950000-0000-7000-8000-000000000005'
const LATEST_ID = '01950000-0000-7000-8000-000000000006'
const ROTATED_BINDING = {
  wallet_public_id: WALLET_ID,
  native_account_id: 'kf-native-uid-1',
  environment: 'production' as const,
  credential_public_id: '01950000-0000-7000-8000-000000000012',
  credential_timestamp: '2026-12-29T04:00:00Z',
  identity_proof_public_id: '01950000-0000-7000-8000-000000000013',
}

const makeContract = (
  overrides: Partial<FuturesKeeperContractPreview> = {}
): FuturesKeeperContractPreview => ({
  instrument: 'BTC-USD-PERP',
  configured: true,
  strategy_window_active: false,
  next_strategy_reservation_at: '2026-12-29T05:00:00Z',
  has_open_round: false,
  allowable_directions: ['buy', 'sell'],
  step_size: '0.0001',
  max_size: '0.001',
  max_notional_usd: '25',
  max_hold_minutes: 60,
  max_valid_seconds: 300,
  plan_value_usd: '10',
  equity_floor_usd: '50',
  loss_limit_usd: '15',
  loss_limit_reached: false,
  target_error: null,
  ...overrides,
})

const makeRequest = (
  overrides: Partial<FuturesKeeperRequestView> = {}
): FuturesKeeperRequestView => ({
  public_id: OPEN_ID,
  parent_open_public_id: null,
  wallet_public_id: WALLET_ID,
  native_account_id: 'kf-native-uid-1',
  environment: 'production',
  credential_public_id: CREDENTIAL_ID,
  credential_timestamp: '2026-12-29T01:00:00Z',
  identity_proof_public_id: PROOF_ID,
  mode: 'live',
  instrument: 'BTC-USD-PERP',
  action: 'open',
  side: 'buy',
  size: '0.0001',
  reference_price: '100000',
  reference_price_at: '2026-12-29T03:00:00Z',
  trading_day: null,
  round_number: null,
  status: 'open',
  refusal_code: null,
  created_at: '2026-12-29T03:00:00Z',
  expires_at: '2026-12-29T03:05:00Z',
  claimed_at: '2026-12-29T03:00:01Z',
  opened_at: '2026-12-29T03:00:02Z',
  resolved_at: null,
  ...overrides,
})

const makeState = (
  overrides: Partial<FuturesKeeperOwnerStateResponse> = {}
): FuturesKeeperOwnerStateResponse => ({
  web_enabled: true,
  switch: 'on',
  live_obstacle: null,
  binding: {
    wallet_public_id: WALLET_ID,
    native_account_id: 'kf-native-uid-1',
    environment: 'production',
    credential_public_id: CREDENTIAL_ID,
    credential_timestamp: '2026-12-29T01:00:00Z',
    identity_proof_public_id: PROOF_ID,
  },
  binding_error: null,
  wallet_result_usd: '-1.50',
  contracts: [
    makeContract({ instrument: 'BTC-USD-PERP', step_size: '0.0001' }),
    makeContract({ instrument: 'ETH-USD-PERP', step_size: '0.001' }),
  ],
  active_requests: [],
  latest_request: null,
  server_time: '2026-12-29T03:00:00Z',
  ...overrides,
})

const renderPanel = () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })

  const panel = () => (
    <QueryClientProvider client={queryClient}>
      <FuturesKeeperLivePanel />
    </QueryClientProvider>
  )
  const rendered = render(panel())

  return { queryClient, ...rendered, rerenderPanel: () => rendered.rerender(panel()) }
}

describe('FuturesKeeperLivePanel', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    authState.isAuthenticated = true
    authState.user = OWNER_USER
    isReadOnlyState = false
    appState.currentWalletPublicId = null
    localStorage.clear()
  })

  it('renders nothing for non-owner, delegate, or time-travel sessions', () => {
    const spy = vi.spyOn(keeperApi, 'getFuturesKeeperOwnerState')

    authState.user = {
      ...OWNER_USER,
      role: 'operator',
      effective_permissions: [...ROLE_PERMISSIONS.operator],
    }
    const { container, unmount } = renderPanel()

    expect(container).toBeEmptyDOMElement()
    unmount()

    authState.user = OWNER_USER
    isReadOnlyState = true
    const { container: readOnlyContainer } = renderPanel()

    expect(readOnlyContainer).toBeEmptyDOMElement()
    expect(spy).not.toHaveBeenCalled()
  })

  it('shows disabled-until-drill-passes banner and keeps open/close disabled when web_enabled is false', async () => {
    vi.spyOn(keeperApi, 'getFuturesKeeperOwnerState').mockResolvedValue(
      makeState({
        web_enabled: false,
        switch: 'dry_run',
        live_obstacle: 'the stop is set',
        wallet_result_usd: null,
        active_requests: [makeRequest({ status: 'open' })],
      })
    )

    renderPanel()

    expect(await screen.findByTestId('futures-keeper-web-disabled')).toBeInTheDocument()
    expect(screen.getByTestId('futures-keeper-obstacle')).toHaveTextContent('the stop is set')
    expect(screen.getByTestId('futures-keeper-open-submit')).toBeDisabled()
    expect(screen.getByTestId(`futures-keeper-close-${OPEN_ID}`)).toBeDisabled()
  })

  it('shows binding error, contract warnings, loading, and fetch error states', async () => {
    const stateSpy = vi
      .spyOn(keeperApi, 'getFuturesKeeperOwnerState')
      .mockRejectedValueOnce(new APIError('denied', 403, 'Forbidden'))
      .mockResolvedValueOnce(
        makeState({
          binding: null,
          binding_error: null,
          wallet_result_usd: null,
          contracts: [
            makeContract({
              strategy_window_active: true,
              loss_limit_reached: true,
              has_open_round: true,
              target_error: 'Malformed target JSON',
              next_strategy_reservation_at: null,
            }),
          ],
          active_requests: [
            makeRequest({ public_id: OPEN_ID, status: 'closing', side: 'sell' }),
            makeRequest({
              public_id: CLOSE_ID,
              action: 'close',
              parent_open_public_id: OPEN_ID,
              side: null,
              size: null,
              status: 'venue_unknown',
            }),
          ],
          latest_request: makeRequest({
            public_id: LATEST_ID,
            status: 'refused',
            refusal_code: 'loss_limit_reached',
          }),
        })
      )

    renderPanel()

    expect(await screen.findByRole('alert')).toHaveTextContent('operate:futures_keeper_live')
    await userEvent.click(screen.getByRole('button', { name: /Refresh/i }))

    expect(await screen.findByText('Malformed target JSON')).toBeInTheDocument()
    expect(screen.getByText(/Strategy priority window is active/i)).toBeInTheDocument()
    expect(screen.getByText(/loss limit has been reached/i)).toBeInTheDocument()
    expect(screen.getByText(/active manual round is already open/i)).toBeInTheDocument()
    expect(screen.getByText(/Refusal: loss_limit_reached/i)).toBeInTheDocument()
    expect(stateSpy).toHaveBeenCalledTimes(2)
  })

  it('blocks an open during an unsuccessful readiness refresh and allows a scoped close', async () => {
    const openRow = makeRequest({ public_id: OPEN_ID, status: 'open' })
    const state = makeState({
      contracts: [
        makeContract({ has_open_round: true }),
        makeContract({ instrument: 'ETH-USD-PERP', step_size: '0.001' }),
      ],
      active_requests: [openRow],
    })
    let rejectRefresh!: (error: Error) => void
    const refresh = new Promise<FuturesKeeperOwnerStateResponse>((_resolve, reject) => {
      rejectRefresh = reject
    })

    vi.spyOn(keeperApi, 'getFuturesKeeperOwnerState')
      .mockResolvedValue(state)
      .mockResolvedValueOnce(state)
      .mockReturnValueOnce(refresh)

    const openSpy = vi.spyOn(keeperApi, 'submitFuturesKeeperLiveOpen').mockResolvedValue({
      request: makeRequest({ status: 'queued' }),
    })
    const closeSpy = vi.spyOn(keeperApi, 'submitFuturesKeeperLiveClose').mockResolvedValue({
      request: makeRequest({
        public_id: CLOSE_ID,
        action: 'close',
        parent_open_public_id: OPEN_ID,
        status: 'queued',
      }),
    })

    vi.spyOn(keeperApi, 'getFuturesKeeperLiveRequest').mockResolvedValue({ request: openRow })

    renderPanel()

    await userEvent.selectOptions(await screen.findByLabelText('Contract'), 'ETH-USD-PERP')
    await userEvent.type(screen.getByLabelText('Reference Price (USD)'), '3000')
    await userEvent.click(screen.getByLabelText(/real-money live Kraken Futures order/i))

    const openButton = screen.getByTestId('futures-keeper-open-submit')
    const form = openButton.closest('form') as HTMLFormElement

    expect(openButton).toBeEnabled()
    await userEvent.click(screen.getByRole('button', { name: /Refresh/i }))
    await waitFor(() => expect(openButton).toBeDisabled())
    fireEvent.submit(form)
    expect(openSpy).not.toHaveBeenCalled()

    rejectRefresh(new APIError('readiness unavailable', 503, 'Service Unavailable'))

    expect(await screen.findByRole('alert')).toHaveTextContent(/outcome is uncertain/i)
    expect(openButton).toBeDisabled()
    fireEvent.submit(form)
    expect(openSpy).not.toHaveBeenCalled()

    await userEvent.click(
      screen.getByLabelText(new RegExp(`closing open BTC-USD-PERP round ${OPEN_ID}`))
    )
    await userEvent.click(screen.getByTestId(`futures-keeper-close-${OPEN_ID}`))
    await waitFor(() =>
      expect(closeSpy).toHaveBeenCalledWith(
        expect.objectContaining({ parent_open_public_id: OPEN_ID, confirmed_close: true })
      )
    )
  })

  it('rejects a stale entered price and sends the new input time after a fresh edit', async () => {
    const enteredAt = Date.parse('2026-12-29T03:00:00Z')
    const clock = vi.spyOn(Date, 'now').mockReturnValue(enteredAt)

    vi.spyOn(keeperApi, 'getFuturesKeeperOwnerState').mockResolvedValue(makeState())
    const open = vi.spyOn(keeperApi, 'submitFuturesKeeperLiveOpen').mockResolvedValue({
      request: makeRequest({ status: 'queued' }),
    })

    vi.spyOn(keeperApi, 'getFuturesKeeperLiveRequest').mockResolvedValue({
      request: makeRequest({ status: 'queued' }),
    })
    renderPanel()

    const price = await screen.findByLabelText('Reference Price (USD)')
    const confirm = screen.getByLabelText(/real-money live Kraken Futures order/i)
    const submit = screen.getByTestId('futures-keeper-open-submit')

    fireEvent.change(price, { target: { value: '3000' } })
    await userEvent.click(confirm)
    expect(submit).toBeEnabled()

    const freshEditAt = enteredAt + 300_001

    clock.mockReturnValue(freshEditAt)
    await userEvent.click(submit)

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /reference price timestamp is stale/i
    )
    expect(open).not.toHaveBeenCalled()
    expect(confirm).not.toBeChecked()

    fireEvent.change(price, { target: { value: '3100' } })
    clock.mockReturnValue(freshEditAt + 20_000)
    await userEvent.click(confirm)
    await userEvent.click(submit)

    await waitFor(() =>
      expect(open).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          reference_price: '3100',
          reference_price_at: new Date(freshEditAt).toISOString(),
        })
      )
    )
  })

  it('keeps the original open through reload and owner changes, and only checks it when replay cannot enqueue', async () => {
    const stateSpy = vi
      .spyOn(keeperApi, 'getFuturesKeeperOwnerState')
      .mockResolvedValue(makeState())
    const openSpy = vi
      .spyOn(keeperApi, 'submitFuturesKeeperLiveOpen')
      .mockRejectedValueOnce(new APIError('plain', 409, 'Conflict'))
      .mockRejectedValueOnce(
        new APIError('db down', 503, 'Service Unavailable', {
          error_code: 'request_outcome_unknown',
        })
      )
      .mockResolvedValueOnce({ request: makeRequest({ public_id: OPEN_ID, status: 'queued' }) })

    vi.spyOn(keeperApi, 'getFuturesKeeperLiveRequest').mockResolvedValue({
      request: makeRequest({ public_id: OPEN_ID, status: 'claimed' }),
    })

    const { unmount } = renderPanel()

    const contractSelect = await screen.findByLabelText('Contract')
    const sideSelect = screen.getByLabelText('Direction')
    const sizeInput = screen.getByLabelText('Size')
    const priceInput = screen.getByLabelText('Reference Price (USD)')
    const validInput = screen.getByLabelText('Valid For (sec)')
    const confirmCheckbox = screen.getByLabelText(/real-money live Kraken Futures order/i)
    const submitButton = screen.getByTestId('futures-keeper-open-submit')

    await userEvent.selectOptions(contractSelect, 'ETH-USD-PERP')
    await userEvent.selectOptions(sideSelect, 'sell')
    expect(sizeInput).toHaveValue('0.001')

    await userEvent.clear(priceInput)
    await userEvent.type(priceInput, '30000')
    expect(screen.getByText(/exceeds the \$25 USD cap/i)).toBeInTheDocument()
    expect(submitButton).toBeDisabled()

    await userEvent.clear(priceInput)
    await userEvent.type(priceInput, '3000')
    expect(screen.getByText(/Estimated notional: \$3.00 USD/i)).toBeInTheDocument()

    await userEvent.clear(validInput)
    await userEvent.type(validInput, '120')

    await userEvent.click(confirmCheckbox)
    expect(confirmCheckbox).toBeChecked()
    await userEvent.click(confirmCheckbox)
    expect(confirmCheckbox).not.toBeChecked()
    fireEvent.submit(submitButton.closest('form') as HTMLFormElement)
    expect(openSpy).not.toHaveBeenCalled()

    await userEvent.click(confirmCheckbox)
    expect(submitButton).toBeEnabled()

    await userEvent.clear(sizeInput)
    await userEvent.type(sizeInput, '0')
    expect(submitButton).toBeDisabled()
    await userEvent.clear(sizeInput)
    await userEvent.type(sizeInput, '0.002')
    await userEvent.click(confirmCheckbox)
    expect(submitButton).toBeDisabled()
    await userEvent.clear(sizeInput)
    await userEvent.type(sizeInput, '0.0005')
    expect(confirmCheckbox).not.toBeChecked()
    expect(submitButton).toBeDisabled()

    await userEvent.click(confirmCheckbox)
    await userEvent.click(submitButton)

    expect(await screen.findByRole('alert')).toHaveTextContent(/Request refused \(unknown\)/i)
    const refusedKey = openSpy.mock.calls[0]?.[0].idempotency_key

    await userEvent.click(confirmCheckbox)
    await userEvent.click(submitButton)

    expect(await screen.findByRole('alert')).toHaveTextContent(/outcome is uncertain/i)
    const firstAttempt = openSpy.mock.calls[1]?.[0]

    if (firstAttempt === undefined) throw new Error('Missing open attempt')
    expect(firstAttempt.idempotency_key).not.toBe(refusedKey)
    expect(confirmCheckbox).not.toBeChecked()
    expect(sizeInput).toBeDisabled()
    fireEvent.change(sizeInput, { target: { value: '0.001' } })
    expect(sizeInput).toHaveValue('0.0005')

    unmount()
    authState.isAuthenticated = false
    authState.user = null
    const reloaded = renderPanel()

    expect(screen.queryByTestId('futures-keeper-live-panel')).not.toBeInTheDocument()

    authState.isAuthenticated = true
    authState.user = { ...OWNER_USER, public_id: OTHER_OWNER_ID }
    reloaded.rerenderPanel()

    const otherOwnerPrice = await screen.findByLabelText('Reference Price (USD)')
    const otherOwnerSubmit = screen.getByTestId('futures-keeper-open-submit')

    expect(otherOwnerPrice).toHaveValue('')
    expect(otherOwnerPrice).toBeEnabled()
    expect(otherOwnerSubmit).toBeDisabled()
    fireEvent.submit(otherOwnerSubmit.closest('form') as HTMLFormElement)
    expect(openSpy).toHaveBeenCalledTimes(2)

    authState.user = OWNER_USER
    reloaded.rerenderPanel()
    const recoveredOpen = await screen.findByTestId('futures-keeper-open-submit')

    expect(recoveredOpen).toBeDisabled()
    expect(screen.getByLabelText('Size')).toHaveValue('0.0005')
    expect(screen.getByLabelText('Size')).toBeDisabled()
    fireEvent.submit(recoveredOpen.closest('form') as HTMLFormElement)
    expect(openSpy).toHaveBeenCalledTimes(2)

    stateSpy.mockResolvedValue(
      makeState({
        server_time: new Date(Date.parse(firstAttempt.reference_price_at) + 300_000).toISOString(),
      })
    )
    await userEvent.click(screen.getByRole('button', { name: /Refresh/i }))
    await waitFor(() => expect(screen.getByRole('button', { name: /Refresh/i })).toBeEnabled())
    expect(recoveredOpen).toBeDisabled()

    stateSpy.mockResolvedValue(
      makeState({
        binding: ROTATED_BINDING,
        server_time: new Date(Date.parse(firstAttempt.reference_price_at) + 300_001).toISOString(),
      })
    )
    await userEvent.click(screen.getByRole('button', { name: /Refresh/i }))
    await waitFor(() => expect(recoveredOpen).toBeEnabled())
    await userEvent.click(recoveredOpen)

    await waitFor(() => expect(openSpy).toHaveBeenCalledTimes(3))
    expect(openSpy.mock.calls[2]?.[0]).toEqual(firstAttempt)
    expect(firstAttempt).toMatchObject({
      instrument: 'ETH-USD-PERP',
      side: 'sell',
      size: '0.0005',
      reference_price: '3000',
      valid_for_seconds: 120,
      confirmed_real_money: true,
    })
    expect(await screen.findByTestId('futures-keeper-tracked-status')).toHaveTextContent(
      `Tracked request ${OPEN_ID}: Claimed`
    )
  })

  it('pins readiness to the selected wallet and suppresses repeated and cross-wallet submits', async () => {
    appState.currentWalletPublicId = WALLET_ID
    const state = makeState()
    const binding = state.binding

    if (binding === null || binding === undefined) throw new Error('Missing fixture binding')
    const readiness = vi
      .spyOn(keeperApi, 'getFuturesKeeperOwnerState')
      .mockImplementation(async wallet =>
        wallet === OTHER_WALLET_ID
          ? {
              ...state,
              server_time: '2099-12-29T03:00:00Z',
              binding: { ...binding, wallet_public_id: OTHER_WALLET_ID },
            }
          : state
      )
    const open = vi
      .spyOn(keeperApi, 'submitFuturesKeeperLiveOpen')
      .mockRejectedValue(new APIError('uncertain', 503, 'Service Unavailable'))

    const { rerenderPanel } = renderPanel()

    await userEvent.type(await screen.findByLabelText('Reference Price (USD)'), '3000')
    await userEvent.click(screen.getByLabelText(/real-money live Kraken Futures order/i))
    const firstForm = screen
      .getByTestId('futures-keeper-open-submit')
      .closest('form') as HTMLFormElement

    fireEvent.submit(firstForm)
    fireEvent.submit(firstForm)
    expect(await screen.findByRole('alert')).toHaveTextContent(/outcome is uncertain/i)
    expect(open).toHaveBeenCalledTimes(1)
    expect(readiness).toHaveBeenCalledWith(WALLET_ID, expect.any(AbortSignal))

    readiness.mockResolvedValueOnce(state)
    appState.currentWalletPublicId = OTHER_WALLET_ID
    rerenderPanel()
    await waitFor(() => {
      expect(readiness).toHaveBeenCalledWith(OTHER_WALLET_ID, expect.any(AbortSignal))
      expect(screen.getByRole('button', { name: /Refresh/i })).toBeEnabled()
    })
    expect(screen.queryByTestId('futures-keeper-open-submit')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /Refresh/i }))
    expect(await screen.findByText(OTHER_WALLET_ID)).toBeInTheDocument()
    expect(readiness).toHaveBeenCalledWith(OTHER_WALLET_ID, expect.any(AbortSignal))
    expect(screen.getByLabelText('Reference Price (USD)')).toHaveValue('')
    const otherWalletOpen = screen.getByTestId('futures-keeper-open-submit')

    expect(otherWalletOpen).toBeDisabled()
    fireEvent.submit(otherWalletOpen.closest('form') as HTMLFormElement)
    expect(open).toHaveBeenCalledTimes(1)
  })

  it.each(['stale_reference_price', 'binding_stale'])(
    'clears an unresolved open only after a lookup-only %s response confirms no request',
    async errorCode => {
      const stateSpy = vi
        .spyOn(keeperApi, 'getFuturesKeeperOwnerState')
        .mockResolvedValue(makeState())
      const open = vi
        .spyOn(keeperApi, 'submitFuturesKeeperLiveOpen')
        .mockRejectedValueOnce(new APIError('uncertain', 503, 'Service Unavailable'))
        .mockRejectedValueOnce(new APIError('conflict', 409, 'Conflict', { error_code: errorCode }))

      renderPanel()

      const price = await screen.findByLabelText('Reference Price (USD)')
      const submit = screen.getByTestId('futures-keeper-open-submit')

      await userEvent.type(price, '3000')
      await userEvent.click(screen.getByLabelText(/real-money live Kraken Futures order/i))
      await userEvent.click(submit)
      expect(await screen.findByRole('alert')).toHaveTextContent(/outcome is uncertain/i)
      expect(price).toBeDisabled()
      const posted = open.mock.calls[0]?.[0]

      if (posted === undefined) throw new Error('Missing open attempt')

      stateSpy.mockResolvedValue(
        makeState({
          server_time: new Date(Date.parse(posted.reference_price_at) + 300_001).toISOString(),
        })
      )
      await userEvent.click(screen.getByRole('button', { name: /Refresh/i }))
      await waitFor(() => expect(submit).toBeEnabled())
      await userEvent.click(submit)
      await waitFor(() => expect(price).toBeEnabled())
      expect(open.mock.calls[1]?.[0]).toEqual(posted)
      expect(submit).toBeDisabled()
    }
  )

  it('refuses to dispatch an open when the browser cannot persist its attempt', async () => {
    vi.spyOn(keeperApi, 'getFuturesKeeperOwnerState').mockResolvedValue(makeState())
    const open = vi.spyOn(keeperApi, 'submitFuturesKeeperLiveOpen')

    renderPanel()

    await userEvent.type(await screen.findByLabelText('Reference Price (USD)'), '3000')
    await userEvent.click(screen.getByLabelText(/real-money live Kraken Futures order/i))
    vi.spyOn(localStorage, 'setItem').mockImplementationOnce(() => {
      throw new DOMException('Storage unavailable', 'QuotaExceededError')
    })
    await userEvent.click(screen.getByTestId('futures-keeper-open-submit'))

    expect(await screen.findByRole('alert')).toHaveTextContent(/outcome is uncertain/i)
    expect(screen.getByTestId('futures-keeper-open-submit')).toBeDisabled()
    expect(open).not.toHaveBeenCalled()
  })

  it('refuses to dispatch a close when the browser cannot persist its exact parent attempt', async () => {
    vi.spyOn(keeperApi, 'getFuturesKeeperOwnerState').mockResolvedValue(
      makeState({ active_requests: [makeRequest()] })
    )
    const close = vi.spyOn(keeperApi, 'submitFuturesKeeperLiveClose')

    renderPanel()

    await userEvent.click(await screen.findByLabelText(new RegExp(`closing open .* ${OPEN_ID}`)))
    vi.spyOn(localStorage, 'setItem').mockImplementationOnce(() => {
      throw new DOMException('Storage unavailable', 'QuotaExceededError')
    })
    await userEvent.click(screen.getByTestId(`futures-keeper-close-${OPEN_ID}`))

    expect(await screen.findByRole('alert')).toHaveTextContent(/outcome is uncertain/i)
    expect(close).not.toHaveBeenCalled()
  })

  it('rotates idempotency key after confirmed refusal and handles scoped reduce-only close', async () => {
    const openRow = makeRequest({ public_id: OPEN_ID, status: 'open' })
    const alreadyClosingRow = makeRequest({ public_id: LATEST_ID, status: 'open' })
    const closeChild = makeRequest({
      public_id: CLOSE_ID,
      action: 'close',
      parent_open_public_id: LATEST_ID,
      side: null,
      size: null,
      status: 'queued',
    })

    const ownerState = makeState({
      live_obstacle: 'the stop is set',
      active_requests: [openRow, alreadyClosingRow, closeChild],
      latest_request: makeRequest({
        public_id: '01950000-0000-7000-8000-000000000007',
        status: 'expired',
      }),
    })
    const stateSpy = vi.spyOn(keeperApi, 'getFuturesKeeperOwnerState').mockResolvedValue(ownerState)
    const closeSpy = vi
      .spyOn(keeperApi, 'submitFuturesKeeperLiveClose')
      .mockRejectedValueOnce(
        new APIError('conflict', 409, 'Conflict', { error_code: 'custom_refusal' })
      )
      .mockRejectedValueOnce(new APIError('uncertain', 503, 'Service Unavailable'))
      .mockResolvedValueOnce({
        request: makeRequest({
          public_id: '01950000-0000-7000-8000-000000000008',
          action: 'close',
          parent_open_public_id: OPEN_ID,
          side: null,
          size: null,
          status: 'closed',
        }),
      })
    const pollSpy = vi.spyOn(keeperApi, 'getFuturesKeeperLiveRequest').mockResolvedValue({
      request: openRow,
    })

    const { unmount } = renderPanel()

    expect(
      await screen.findByText(/reduce-only close request is already active/i)
    ).toBeInTheDocument()

    const closeCheckbox = screen.getByLabelText(
      new RegExp(`closing open BTC-USD-PERP round ${OPEN_ID}`)
    )
    const closeButton = screen.getByTestId(`futures-keeper-close-${OPEN_ID}`)

    expect(closeButton).toBeDisabled()
    await userEvent.click(closeCheckbox)
    expect(closeButton).toBeEnabled()
    await userEvent.click(closeButton)

    expect(await screen.findByText(/Request refused \(custom_refusal\)/i)).toBeInTheDocument()
    const keyAfterRefusal = closeSpy.mock.calls[0]?.[0].idempotency_key

    await userEvent.click(closeCheckbox)
    await userEvent.click(closeButton)
    expect(await screen.findByText(/outcome is uncertain/i)).toBeInTheDocument()
    const keyAfter503 = closeSpy.mock.calls[1]?.[0].idempotency_key

    expect(keyAfter503).not.toBe(keyAfterRefusal)

    unmount()
    stateSpy.mockResolvedValue({ ...ownerState, binding: ROTATED_BINDING })
    renderPanel()
    const reboundClose = await screen.findByLabelText(
      new RegExp(`closing open BTC-USD-PERP round ${OPEN_ID}`)
    )

    expect(screen.getByTestId(`futures-keeper-close-${OPEN_ID}`)).toBeDisabled()
    await userEvent.click(reboundClose)
    await userEvent.click(screen.getByTestId(`futures-keeper-close-${OPEN_ID}`))
    await waitFor(() => expect(closeSpy).toHaveBeenCalledTimes(3))
    expect(closeSpy.mock.calls[2]?.[0].idempotency_key).toBe(keyAfter503)
    expect(closeSpy.mock.calls[2]?.[0]).toMatchObject({
      parent_open_public_id: OPEN_ID,
      confirmed_close: true,
      credential_public_id: ROTATED_BINDING.credential_public_id,
      credential_timestamp: ROTATED_BINDING.credential_timestamp,
      identity_proof_public_id: ROTATED_BINDING.identity_proof_public_id,
    })

    const checkButtons = screen.getAllByRole('button', { name: 'Check status' })

    await userEvent.click(checkButtons[0] as HTMLElement)
    await waitFor(() => expect(pollSpy).toHaveBeenCalledWith(OPEN_ID, expect.any(AbortSignal)))
  })

  it('handles empty contract list, closed latest status, duplicate latest row, and checkbox toggle', async () => {
    const openRow = makeRequest({ public_id: OPEN_ID, status: 'open' })

    vi.spyOn(keeperApi, 'getFuturesKeeperOwnerState')
      .mockResolvedValueOnce(
        makeState({
          binding: null,
          binding_error: 'No verified identity proof',
          contracts: [],
          active_requests: [],
          latest_request: makeRequest({ public_id: LATEST_ID, status: 'closed' }),
        })
      )
      .mockResolvedValueOnce(
        makeState({
          contracts: [makeContract({ instrument: 'BTC-USD-PERP' })],
          active_requests: [openRow],
          latest_request: openRow,
        })
      )

    renderPanel()

    expect(await screen.findByText('No verified identity proof')).toBeInTheDocument()
    expect(screen.getByText('Closed')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: /Refresh/i }))
    const closeCheckbox = await screen.findByLabelText(
      new RegExp(`closing open BTC-USD-PERP round ${OPEN_ID}`)
    )

    await userEvent.click(closeCheckbox)
    expect(closeCheckbox).toBeChecked()
    await userEvent.click(closeCheckbox)
    expect(closeCheckbox).not.toBeChecked()
  })
})
