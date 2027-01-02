import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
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
  useAuthStore: { getState: () => authState },
}))

vi.mock('../../hooks/useIsReadOnly', () => ({
  useIsReadOnly: () => isReadOnlyState,
}))

vi.mock('../../stores/app', () => ({
  useAppStore: Object.assign((select: (state: typeof appState) => unknown) => select(appState), {
    getState: () => appState,
  }),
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
  reference_price_max_deviation_pct: '5',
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
  close_blocked: false,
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

type KeeperAction = 'open' | 'close'

const RECEIPTS: Record<KeeperAction, FuturesKeeperRequestView> = {
  open: makeRequest({ public_id: LATEST_ID, status: 'queued' }),
  close: makeRequest({
    public_id: CLOSE_ID,
    action: 'close',
    parent_open_public_id: OPEN_ID,
    side: null,
    size: null,
    status: 'queued',
  }),
}

const uncertain = () => new APIError('uncertain', 503, 'Service Unavailable')
const absent = () => new APIError('absent', 404, 'Not Found')
const neverAccepted = () =>
  new APIError('final', 410, 'Gone', { error_code: 'request_never_accepted' })

const spyOnSubmit = (action: KeeperAction) =>
  vi.spyOn(
    keeperApi,
    action === 'open' ? 'submitFuturesKeeperLiveOpen' : 'submitFuturesKeeperLiveClose'
  )

const submitFresh = async (action: KeeperAction, tab: HTMLElement, price = '3000') => {
  const view = within(tab)

  if (action === 'open') {
    fireEvent.change(await view.findByLabelText('Reference Price (USD)'), {
      target: { value: price },
    })
    await userEvent.click(view.getByLabelText(/real-money live Kraken Futures order/i))
    await userEvent.click(view.getByTestId('futures-keeper-open-submit'))
  } else {
    await userEvent.click(await view.findByLabelText(new RegExp(`closing open .* ${OPEN_ID}`)))
    await userEvent.click(view.getByTestId(`futures-keeper-close-${OPEN_ID}`))
  }
}

const findStatusCheck = (action: KeeperAction, tab: HTMLElement) =>
  action === 'open'
    ? within(tab).findByRole('button', { name: 'Check status' })
    : within(tab).findByTestId(`futures-keeper-recover-close-${OPEN_ID}`)

const expectSubmittable = async (action: KeeperAction, tab: HTMLElement) => {
  await waitFor(() =>
    expect(
      action === 'open'
        ? within(tab).getByLabelText('Reference Price (USD)')
        : within(tab).getByLabelText(new RegExp(`closing open .* ${OPEN_ID}`))
    ).toBeEnabled()
  )
}

describe('FuturesKeeperLivePanel', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    let issued = 0
    const mint = async () => ({
      idempotency_key: `issued-key-${++issued}`,
      confirmation_proof: `issued-proof-${issued}`,
      expires_at: '2099-12-29T04:00:00Z',
    })

    vi.spyOn(keeperApi, 'prepareFuturesKeeperLiveOpen').mockImplementation(mint)
    vi.spyOn(keeperApi, 'prepareFuturesKeeperLiveClose').mockImplementation(mint)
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
        live_obstacle: 'Live trading halt is currently latched',
        live_obstacle_code: 'live_halt_latched',
        wallet_result_usd: null,
        active_requests: [makeRequest({ status: 'open' })],
      })
    )

    renderPanel()

    expect(await screen.findByTestId('futures-keeper-web-disabled')).toBeInTheDocument()
    expect(screen.getByTestId('futures-keeper-obstacle')).toHaveTextContent(
      /halt is currently latched/i
    )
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

    expect(
      await screen.findByText('Contract keeper settings are missing or invalid.')
    ).toBeInTheDocument()
    expect(screen.getByText(/Strategy priority window is active/i)).toBeInTheDocument()
    expect(screen.getByText(/loss limit has been reached/i)).toBeInTheDocument()
    expect(screen.getByText(/active round is already open/i)).toBeInTheDocument()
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

  it('keeps the original open through reload and owner changes, and recovers it without posting', async () => {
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

    const recover = vi.spyOn(keeperApi, 'recoverFuturesKeeperReceipt').mockResolvedValue({
      request: makeRequest({ status: 'queued' }),
    })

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
    expect(screen.getByText(/exceeds the \$10 USD cap/i)).toBeInTheDocument()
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

    expect(recoveredOpen).toBeEnabled()
    expect(screen.getByLabelText('Size')).toHaveValue('0.0005')
    expect(screen.getByLabelText('Size')).toBeDisabled()

    stateSpy.mockResolvedValue(makeState({ binding: null, web_enabled: false }))
    await userEvent.click(screen.getByRole('button', { name: /Refresh/i }))
    await waitFor(() =>
      expect(screen.getByTestId('futures-keeper-web-disabled')).toBeInTheDocument()
    )
    await userEvent.click(recoveredOpen)

    await waitFor(() =>
      expect(recover).toHaveBeenCalledWith(WALLET_ID, firstAttempt.idempotency_key)
    )
    expect(openSpy).toHaveBeenCalledTimes(2)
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

  it('keeps an unresolved attempt after a read-only lookup returns 404', async () => {
    vi.spyOn(keeperApi, 'getFuturesKeeperOwnerState').mockResolvedValue(makeState())
    const open = vi
      .spyOn(keeperApi, 'submitFuturesKeeperLiveOpen')
      .mockRejectedValueOnce(new APIError('uncertain', 503, 'Service Unavailable'))
    const recover = vi
      .spyOn(keeperApi, 'recoverFuturesKeeperReceipt')
      .mockRejectedValueOnce(new APIError('absent', 404, 'Not Found'))

    renderPanel()

    const price = await screen.findByLabelText('Reference Price (USD)')
    const submit = screen.getByTestId('futures-keeper-open-submit')

    await userEvent.type(price, '3000')
    await userEvent.click(screen.getByLabelText(/real-money live Kraken Futures order/i))
    await userEvent.click(submit)
    expect(await screen.findByRole('alert')).toHaveTextContent(/outcome is uncertain/i)
    expect(price).toBeDisabled()

    await userEvent.click(submit)
    await waitFor(() => expect(recover).toHaveBeenCalledTimes(1))
    expect(price).toBeDisabled()
    expect(open).toHaveBeenCalledTimes(1)

    localStorage.clear()
    await userEvent.click(submit)
    expect(recover).toHaveBeenCalledTimes(1)
    expect(price).toBeEnabled()
  })

  it.each([
    ['open', 'owner'],
    ['open', 'wallet'],
    ['close', 'owner'],
    ['close', 'wallet'],
  ])(
    'abandons a %s confirmation if the %s changes while it is being issued',
    async (action, change) => {
      const state = makeState({ active_requests: action === 'close' ? [makeRequest()] : [] })

      delete state.live_obstacle
      vi.spyOn(keeperApi, 'getFuturesKeeperOwnerState').mockResolvedValue(state)
      const prepare =
        action === 'open' ? 'prepareFuturesKeeperLiveOpen' : 'prepareFuturesKeeperLiveClose'
      const commit =
        action === 'open' ? 'submitFuturesKeeperLiveOpen' : 'submitFuturesKeeperLiveClose'
      const submit = vi.spyOn(keeperApi, commit)

      vi.mocked(keeperApi[prepare]).mockImplementationOnce(async () => {
        if (change === 'owner') authState.user = { ...OWNER_USER, public_id: OTHER_OWNER_ID }
        else appState.currentWalletPublicId = OTHER_WALLET_ID

        return {
          idempotency_key: 'issued-key',
          confirmation_proof: 'issued-proof',
          expires_at: '2099-12-29T04:00:00Z',
        }
      })
      renderPanel()

      if (action === 'open') {
        await userEvent.type(await screen.findByLabelText('Reference Price (USD)'), '3000')
        await userEvent.click(screen.getByLabelText(/real-money live Kraken Futures order/i))
        await userEvent.click(screen.getByTestId('futures-keeper-open-submit'))
      } else {
        await userEvent.click(
          await screen.findByLabelText(new RegExp(`closing open .* ${OPEN_ID}`))
        )
        const button = screen.getByTestId(`futures-keeper-close-${OPEN_ID}`)

        act(() => {
          button.click()
          button.click()
        })
      }

      expect(keeperApi[prepare]).toHaveBeenCalledTimes(1)
      expect(submit).not.toHaveBeenCalled()
      expect(localStorage.length).toBe(0)
    }
  )

  it('keeps blocked closes visible when verification is lost and explains how to restore it', async () => {
    const close = makeRequest({
      public_id: CLOSE_ID,
      action: 'close',
      parent_open_public_id: OPEN_ID,
      close_blocked: true,
    })

    vi.spyOn(keeperApi, 'getFuturesKeeperOwnerState').mockResolvedValue(
      makeState({
        web_enabled: false,
        switch: 'off',
        live_obstacle: 'Futures keeper live switch is not enabled',
        live_obstacle_code: 'switch_off',
        binding: null,
        active_requests: [makeRequest({ status: 'closing' }), close],
      })
    )
    renderPanel()

    expect(await screen.findByText(OPEN_ID)).toBeInTheDocument()
    expect(screen.getByText(CLOSE_ID)).toBeInTheDocument()
    expect(
      screen.getAllByText(/verified credential for the original account and environment/i)
    ).toHaveLength(2)
    expect(screen.getByTestId('futures-keeper-obstacle')).toHaveTextContent(
      /switch is not enabled/i
    )
    expect(screen.getByTestId('futures-keeper-open-submit')).toBeDisabled()
  })

  it.each([
    ['live_trading_disabled', 'Live trading is currently disabled.'],
    ['loss_limit_reached', 'Futures keeper live loss limit has been reached.'],
    ['loss_account_mismatch', "The keeper's loss limit belongs to a different Kraken account."],
    ['loss_foreign_position', 'A futures position was opened outside the keeper.'],
    ['loss_result_unknown', "The keeper's total result can't be determined right now."],
    ['instructions_unreadable', "The keeper's settings can't be read right now."],
    ['a_later_code', 'Request refused (a_later_code).'],
  ])('blocks a confirmed open and says why for the obstacle %s', async (code, text) => {
    vi.spyOn(keeperApi, 'getFuturesKeeperOwnerState').mockResolvedValue(
      makeState({ live_obstacle: 'text for operators', live_obstacle_code: code })
    )
    renderPanel()

    expect(await screen.findByTestId('futures-keeper-obstacle')).toHaveTextContent(text)
    fireEvent.change(screen.getByLabelText('Reference Price (USD)'), { target: { value: '3000' } })
    await userEvent.click(screen.getByLabelText(/real-money live Kraken Futures order/i))
    expect(screen.getByTestId('futures-keeper-open-submit')).toBeDisabled()
  })

  it('offers only the directions of the contract and never sends another one', async () => {
    vi.spyOn(keeperApi, 'getFuturesKeeperOwnerState').mockResolvedValue(
      makeState({
        contracts: [
          makeContract({ allowable_directions: ['sell'] }),
          makeContract({ instrument: 'ETH-USD-PERP', allowable_directions: ['buy'] }),
        ],
      })
    )
    const open = spyOnSubmit('open').mockResolvedValue({ request: RECEIPTS.open })

    vi.spyOn(keeperApi, 'getFuturesKeeperLiveRequest').mockResolvedValue({
      request: RECEIPTS.open,
    })
    renderPanel()

    const direction = await screen.findByLabelText('Direction')
    const offered = () =>
      within(direction)
        .getAllByRole<HTMLOptionElement>('option')
        .filter(option => !option.disabled)
        .map(option => option.value)
    const submit = screen.getByTestId('futures-keeper-open-submit')

    expect(offered()).toEqual(['sell'])
    expect(direction).toHaveValue('')
    fireEvent.change(screen.getByLabelText('Reference Price (USD)'), { target: { value: '3000' } })
    await userEvent.click(screen.getByLabelText(/real-money live Kraken Futures order/i))
    expect(submit).toBeDisabled()
    fireEvent.submit(submit.closest('form') as HTMLFormElement)
    expect(keeperApi.prepareFuturesKeeperLiveOpen).not.toHaveBeenCalled()

    await userEvent.selectOptions(direction, 'sell')
    await userEvent.selectOptions(screen.getByLabelText('Contract'), 'ETH-USD-PERP')
    expect(offered()).toEqual(['buy'])
    expect(direction).toHaveValue('')
    await userEvent.selectOptions(screen.getByLabelText('Contract'), 'BTC-USD-PERP')
    expect(direction).toHaveValue('sell')
    await userEvent.click(screen.getByLabelText(/real-money live Kraken Futures order/i))
    await userEvent.click(submit)

    await waitFor(() =>
      expect(open).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ instrument: 'BTC-USD-PERP', side: 'sell' })
      )
    )
  })

  it.each<KeeperAction>(['open', 'close'])(
    'blocks a new %s through a reload until the server says that the lost one was never accepted',
    async action => {
      vi.spyOn(keeperApi, 'getFuturesKeeperOwnerState').mockResolvedValue(
        makeState({ active_requests: action === 'close' ? [makeRequest()] : [] })
      )
      vi.spyOn(keeperApi, 'getFuturesKeeperLiveRequest').mockResolvedValue({
        request: RECEIPTS[action],
      })
      const submit = spyOnSubmit(action)
        .mockRejectedValueOnce(uncertain())
        .mockResolvedValueOnce({ request: RECEIPTS[action] })
      const recover = vi
        .spyOn(keeperApi, 'recoverFuturesKeeperReceipt')
        .mockRejectedValueOnce(absent())
        .mockRejectedValueOnce(new APIError('denied', 403, 'Forbidden'))
        .mockRejectedValueOnce(new APIError('a proxy', 410, 'Gone'))
        .mockRejectedValueOnce(neverAccepted())
      const first = renderPanel()

      await submitFresh(action, first.container)
      const lostKey = submit.mock.calls[0]?.[0].idempotency_key

      await userEvent.click(await findStatusCheck(action, first.container))
      await waitFor(() => expect(recover).toHaveBeenCalledTimes(1))
      expect(await findStatusCheck(action, first.container)).toBeEnabled()
      expect(
        screen.getByText(/The server can give its final answer after .*2099/)
      ).toBeInTheDocument()

      first.unmount()
      const reloaded = renderPanel()

      for (const lookups of [2, 3]) {
        await userEvent.click(await findStatusCheck(action, reloaded.container))
        await waitFor(() => expect(recover).toHaveBeenCalledTimes(lookups))
        expect(await findStatusCheck(action, reloaded.container)).toBeEnabled()
      }

      expect(localStorage.length).toBe(1)
      await userEvent.click(await findStatusCheck(action, reloaded.container))

      expect(await screen.findByText(/server never accepted this request/i)).toBeInTheDocument()
      expect(screen.queryByText(/final answer after/)).not.toBeInTheDocument()
      expect(localStorage.length).toBe(0)
      expect(recover.mock.calls).toEqual(Array(4).fill([WALLET_ID, lostKey]))
      expect(submit).toHaveBeenCalledTimes(1)

      await submitFresh(action, reloaded.container)
      await waitFor(() => expect(submit).toHaveBeenCalledTimes(2))
      expect(submit.mock.calls[1]?.[0].idempotency_key).not.toBe(lostKey)
    }
  )

  it.each<KeeperAction>(['open', 'close'])(
    'shares an unanswered %s with a second tab, which sends nothing of its own',
    async action => {
      vi.spyOn(keeperApi, 'getFuturesKeeperOwnerState').mockResolvedValue(
        makeState({ active_requests: action === 'close' ? [makeRequest()] : [] })
      )
      const submit = spyOnSubmit(action).mockRejectedValueOnce(uncertain())
      const recover = vi
        .spyOn(keeperApi, 'recoverFuturesKeeperReceipt')
        .mockRejectedValueOnce(neverAccepted())
      const first = renderPanel()
      const second = renderPanel()

      await expectSubmittable(action, second.container)
      await submitFresh(action, first.container, '3000')
      await findStatusCheck(action, first.container)
      await submitFresh(action, second.container, '2000')
      const check = await findStatusCheck(action, second.container)

      expect(submit).toHaveBeenCalledTimes(1)

      if (action === 'open') {
        expect(within(second.container).getByLabelText('Reference Price (USD)')).toHaveValue('3000')
      }

      await userEvent.click(check)
      await expectSubmittable(action, second.container)
      expect(recover).toHaveBeenCalledExactlyOnceWith(
        WALLET_ID,
        submit.mock.calls[0]?.[0].idempotency_key
      )

      if (action === 'open') {
        expect(within(second.container).getByLabelText('Reference Price (USD)')).toHaveValue('2000')
      }

      await userEvent.click(await findStatusCheck(action, first.container))
      await expectSubmittable(action, first.container)
      expect(recover).toHaveBeenCalledTimes(1)
      expect(submit).toHaveBeenCalledTimes(1)
    }
  )

  it('skips close recovery when another tab already cleared the attempt', async () => {
    vi.spyOn(keeperApi, 'getFuturesKeeperOwnerState').mockResolvedValue(
      makeState({ active_requests: [makeRequest()] })
    )
    vi.spyOn(keeperApi, 'submitFuturesKeeperLiveClose').mockRejectedValueOnce(
      new APIError('uncertain', 503, 'Service Unavailable')
    )
    const recover = vi.spyOn(keeperApi, 'recoverFuturesKeeperReceipt')

    renderPanel()

    await userEvent.click(await screen.findByLabelText(new RegExp(`closing open .* ${OPEN_ID}`)))
    await userEvent.click(screen.getByTestId(`futures-keeper-close-${OPEN_ID}`))
    const status = await screen.findByTestId(`futures-keeper-recover-close-${OPEN_ID}`)

    localStorage.clear()
    await userEvent.click(status)
    expect(recover).not.toHaveBeenCalled()
    expect(await screen.findByTestId(`futures-keeper-close-${OPEN_ID}`)).toBeDisabled()
  })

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

  it('still dispatches a reduce-only close when the browser cannot persist its attempt', async () => {
    vi.spyOn(keeperApi, 'getFuturesKeeperOwnerState').mockResolvedValue(
      makeState({ active_requests: [makeRequest()] })
    )
    const close = vi.spyOn(keeperApi, 'submitFuturesKeeperLiveClose').mockResolvedValue({
      request: makeRequest({
        public_id: CLOSE_ID,
        action: 'close',
        parent_open_public_id: OPEN_ID,
        side: null,
        size: null,
        status: 'queued',
      }),
    })

    renderPanel()

    await userEvent.click(await screen.findByLabelText(new RegExp(`closing open .* ${OPEN_ID}`)))
    vi.spyOn(localStorage, 'setItem').mockImplementationOnce(() => {
      throw new DOMException('Storage unavailable', 'QuotaExceededError')
    })
    await userEvent.click(screen.getByTestId(`futures-keeper-close-${OPEN_ID}`))

    await waitFor(() => expect(close).toHaveBeenCalledTimes(1))
    expect(await screen.findByRole('status')).toHaveTextContent(
      new RegExp(`Close request ${CLOSE_ID} accepted`)
    )
  })

  it('allows a reduce-only close when the saved close journal is unreadable', async () => {
    localStorage.setItem(
      `snapper:futures-keeper:attempt:v1:${OWNER_USER.public_id}:close:${OPEN_ID}`,
      '{malformed'
    )
    vi.spyOn(keeperApi, 'getFuturesKeeperOwnerState').mockResolvedValue(
      makeState({ active_requests: [makeRequest()] })
    )
    const close = vi.spyOn(keeperApi, 'submitFuturesKeeperLiveClose').mockResolvedValue({
      request: makeRequest({
        public_id: CLOSE_ID,
        action: 'close',
        parent_open_public_id: OPEN_ID,
        side: null,
        size: null,
        status: 'queued',
      }),
    })

    renderPanel()

    const checkbox = await screen.findByLabelText(new RegExp(`closing open .* ${OPEN_ID}`))

    expect(checkbox).toBeEnabled()
    expect(screen.queryByText(/outcome is uncertain/i)).not.toBeInTheDocument()
    await userEvent.click(checkbox)
    await userEvent.click(screen.getByTestId(`futures-keeper-close-${OPEN_ID}`))

    await waitFor(() => expect(close).toHaveBeenCalledTimes(1))
  })

  it('refuses a new close if another readable close attempt appears in storage before dispatch', async () => {
    vi.spyOn(keeperApi, 'getFuturesKeeperOwnerState').mockResolvedValue(
      makeState({ active_requests: [makeRequest()] })
    )
    const close = vi.spyOn(keeperApi, 'submitFuturesKeeperLiveClose')

    renderPanel()

    await userEvent.click(await screen.findByLabelText(new RegExp(`closing open .* ${OPEN_ID}`)))
    localStorage.setItem(
      `snapper:futures-keeper:attempt:v1:${OWNER_USER.public_id}:close:${OPEN_ID}`,
      JSON.stringify({
        binding: {
          wallet_public_id: WALLET_ID,
          native_account_id: 'kf-native-uid-1',
          environment: 'production',
          credential_public_id: CREDENTIAL_ID,
          credential_timestamp: '2026-12-29T01:00:00Z',
          identity_proof_public_id: PROOF_ID,
        },
        body: {
          wallet_public_id: WALLET_ID,
          parent_open_public_id: OPEN_ID,
          idempotency_key: 'existing-close-key',
          confirmed_close: true,
        },
        expires_at: '2026-12-29T04:02:00Z',
      })
    )
    await userEvent.click(screen.getByTestId(`futures-keeper-close-${OPEN_ID}`))

    await waitFor(() => expect(close).not.toHaveBeenCalled())
  })

  it('allows closing an open round under All wallets when state leaves binding null', async () => {
    appState.currentWalletPublicId = null
    vi.spyOn(keeperApi, 'getFuturesKeeperOwnerState').mockResolvedValue(
      makeState({
        binding: null,
        binding_error: 'Multiple verified live futures wallets found',
        active_requests: [makeRequest({ status: 'open', close_blocked: false })],
      })
    )
    const close = vi.spyOn(keeperApi, 'submitFuturesKeeperLiveClose').mockResolvedValue({
      request: makeRequest({
        public_id: CLOSE_ID,
        action: 'close',
        parent_open_public_id: OPEN_ID,
        side: null,
        size: null,
        status: 'queued',
      }),
    })

    renderPanel()

    const checkbox = await screen.findByLabelText(new RegExp(`closing open .* ${OPEN_ID}`))

    expect(checkbox).toBeEnabled()
    expect(
      screen.queryByText(/verified credential for the original account and environment/i)
    ).not.toBeInTheDocument()
    await userEvent.click(checkbox)
    await userEvent.click(screen.getByTestId(`futures-keeper-close-${OPEN_ID}`))

    await waitFor(() => expect(close).toHaveBeenCalledTimes(1))
    expect(close.mock.calls[0]?.[0].wallet_public_id).toBe(WALLET_ID)
  })

  it('does not flash restoreBinding under All wallets while a healthy close child is active', async () => {
    appState.currentWalletPublicId = null
    vi.spyOn(keeperApi, 'getFuturesKeeperOwnerState').mockResolvedValue(
      makeState({
        binding: null,
        binding_error: 'Multiple verified live futures wallets found',
        active_requests: [
          makeRequest({ status: 'closing', close_blocked: false }),
          makeRequest({
            public_id: CLOSE_ID,
            action: 'close',
            parent_open_public_id: OPEN_ID,
            side: null,
            size: null,
            status: 'queued',
            close_blocked: false,
          }),
        ],
      })
    )

    renderPanel()

    expect(
      await screen.findByText(/reduce-only close request is already active/i)
    ).toBeInTheDocument()
    expect(
      screen.queryByText(/verified credential for the original account and environment/i)
    ).not.toBeInTheDocument()
  })

  it('keeps close disabled when a non-null binding belongs to a different account', async () => {
    vi.spyOn(keeperApi, 'getFuturesKeeperOwnerState').mockResolvedValue(
      makeState({
        active_requests: [makeRequest({ native_account_id: 'other-native-uid' })],
      })
    )

    renderPanel()

    expect(
      await screen.findByText(/verified credential for the original account and environment/i)
    ).toBeInTheDocument()
    expect(screen.getByTestId(`futures-keeper-close-${OPEN_ID}`)).toBeDisabled()
  })

  it('does not claim outcome is uncertain when open or close fails before dispatch', async () => {
    vi.spyOn(keeperApi, 'getFuturesKeeperOwnerState').mockResolvedValue(
      makeState({ active_requests: [makeRequest()] })
    )
    vi.spyOn(keeperApi, 'prepareFuturesKeeperLiveOpen').mockRejectedValueOnce(
      new APIError('unavailable', 503, 'Service Unavailable', {
        error_code: 'request_outcome_unknown',
      })
    )
    vi.spyOn(keeperApi, 'prepareFuturesKeeperLiveClose').mockRejectedValueOnce(
      new TypeError('Failed to fetch')
    )
    const open = vi.spyOn(keeperApi, 'submitFuturesKeeperLiveOpen')
    const close = vi.spyOn(keeperApi, 'submitFuturesKeeperLiveClose')

    renderPanel()

    await userEvent.type(await screen.findByLabelText('Reference Price (USD)'), '3000')
    await userEvent.click(screen.getByLabelText(/real-money live Kraken Futures order/i))
    await userEvent.click(screen.getByTestId('futures-keeper-open-submit'))

    expect(
      await screen.findByText('Request refused (request_outcome_unknown).')
    ).toBeInTheDocument()
    expect(screen.queryByText(/outcome is uncertain/i)).not.toBeInTheDocument()
    expect(open).not.toHaveBeenCalled()

    await userEvent.click(screen.getByLabelText(new RegExp(`closing open .* ${OPEN_ID}`)))
    await userEvent.click(screen.getByTestId(`futures-keeper-close-${OPEN_ID}`))

    expect(await screen.findByText('Request refused (unknown).')).toBeInTheDocument()
    expect(screen.queryByText(/outcome is uncertain/i)).not.toBeInTheDocument()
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
      web_enabled: false,
      live_obstacle: 'Live trading halt is currently latched',
      live_obstacle_code: 'live_halt_latched',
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
    const recover = vi.spyOn(keeperApi, 'recoverFuturesKeeperReceipt').mockResolvedValue({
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
    const recoverClose = await screen.findByTestId(`futures-keeper-recover-close-${OPEN_ID}`)

    await userEvent.click(recoverClose)
    await waitFor(() => expect(recover).toHaveBeenCalledWith(WALLET_ID, keyAfter503))
    expect(closeSpy).toHaveBeenCalledTimes(2)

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

    expect(
      await screen.findByText('Verified live Kraken Futures account binding is unavailable.')
    ).toBeInTheDocument()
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

  it('revokes real-money confirmation when size or reference price is edited', async () => {
    vi.spyOn(keeperApi, 'getFuturesKeeperOwnerState').mockResolvedValue(makeState())

    renderPanel()

    const priceInput = await screen.findByLabelText('Reference Price (USD)')
    const sizeInput = screen.getByLabelText('Size')
    const confirmCheckbox = screen.getByLabelText(/real-money live Kraken Futures order/i)
    const submitButton = screen.getByTestId('futures-keeper-open-submit')

    await userEvent.type(priceInput, '3000')
    await userEvent.click(confirmCheckbox)
    expect(confirmCheckbox).toBeChecked()
    expect(submitButton).toBeEnabled()

    await userEvent.clear(sizeInput)
    await userEvent.type(sizeInput, '0.0002')
    expect(confirmCheckbox).not.toBeChecked()
    expect(submitButton).toBeDisabled()

    await userEvent.click(confirmCheckbox)
    expect(confirmCheckbox).toBeChecked()
    expect(submitButton).toBeEnabled()

    await userEvent.type(priceInput, '0')
    expect(confirmCheckbox).not.toBeChecked()
    expect(submitButton).toBeDisabled()
  })

  it('blocks a second open submission while confirmation is already in flight', async () => {
    let resolvePrepare!: (
      value: Awaited<ReturnType<typeof keeperApi.prepareFuturesKeeperLiveOpen>>
    ) => void
    const prepareSpy = vi.spyOn(keeperApi, 'prepareFuturesKeeperLiveOpen').mockReturnValue(
      new Promise(resolve => {
        resolvePrepare = resolve
      })
    )
    const openSpy = vi.spyOn(keeperApi, 'submitFuturesKeeperLiveOpen').mockResolvedValue({
      request: makeRequest({ status: 'queued' }),
    })

    vi.spyOn(keeperApi, 'getFuturesKeeperOwnerState').mockResolvedValue(makeState())
    renderPanel()

    await userEvent.type(await screen.findByLabelText('Reference Price (USD)'), '3000')
    await userEvent.click(screen.getByLabelText(/real-money live Kraken Futures order/i))

    const submitButton = screen.getByTestId('futures-keeper-open-submit')
    const form = submitButton.closest('form') as HTMLFormElement

    fireEvent.submit(form)
    fireEvent.submit(form)

    expect(prepareSpy).toHaveBeenCalledTimes(1)

    await act(async () => {
      resolvePrepare({
        idempotency_key: 'double-click-guard-key',
        confirmation_proof: 'proof-double-click',
        expires_at: '2026-12-29T04:02:00Z',
      })
    })

    await waitFor(() => expect(openSpy).toHaveBeenCalledTimes(1))
  })

  it('enforces the 25 USD notional cap and validity window bounds', async () => {
    vi.spyOn(keeperApi, 'getFuturesKeeperOwnerState').mockResolvedValue(
      makeState({
        contracts: [makeContract({ max_size: '1', max_notional_usd: '25', plan_value_usd: '25' })],
      })
    )

    renderPanel()

    const priceInput = await screen.findByLabelText('Reference Price (USD)')
    const validInput = screen.getByLabelText('Valid For (sec)')
    const confirmCheckbox = screen.getByLabelText(/real-money live Kraken Futures order/i)
    const submitButton = screen.getByTestId('futures-keeper-open-submit')

    await userEvent.type(priceInput, '260000')
    expect(screen.getByText(/exceeds the \$25 USD cap/i)).toBeInTheDocument()
    await userEvent.click(confirmCheckbox)
    expect(submitButton).toBeDisabled()

    await userEvent.clear(priceInput)
    await userEvent.type(priceInput, '100000')
    await userEvent.clear(validInput)
    await userEvent.type(validInput, '14')
    await userEvent.click(confirmCheckbox)
    expect(submitButton).toBeDisabled()

    await userEvent.clear(validInput)
    await userEvent.type(validInput, '301')
    await userEvent.click(confirmCheckbox)
    expect(submitButton).toBeDisabled()

    await userEvent.clear(validInput)
    await userEvent.type(validInput, '15')
    await userEvent.click(confirmCheckbox)
    expect(submitButton).toBeEnabled()

    await userEvent.clear(validInput)
    await userEvent.type(validInput, '300')
    await userEvent.click(confirmCheckbox)
    expect(submitButton).toBeEnabled()
  })

  it.each([
    ['unconfigured', { configured: false }],
    ['strategy window', { strategy_window_active: true }],
    ['open round', { has_open_round: true }],
    ['loss limit reached', { loss_limit_reached: true }],
  ])('keeps open submit disabled when the contract is blocked by %s', async (_, overrides) => {
    vi.spyOn(keeperApi, 'getFuturesKeeperOwnerState').mockResolvedValue(
      makeState({ contracts: [makeContract(overrides)] })
    )

    renderPanel()

    await userEvent.type(await screen.findByLabelText('Reference Price (USD)'), '3000')
    await userEvent.click(screen.getByLabelText(/real-money live Kraken Futures order/i))

    expect(screen.getByTestId('futures-keeper-open-submit')).toBeDisabled()
  })

  it('includes the server explanation alongside raw refusal codes', async () => {
    vi.spyOn(keeperApi, 'getFuturesKeeperOwnerState').mockResolvedValue(makeState())
    vi.spyOn(keeperApi, 'prepareFuturesKeeperLiveOpen').mockRejectedValueOnce(
      new APIError('Payload missing required field', 409, 'Conflict', {
        error_code: 'request_invalid_payload',
        message: 'Payload missing required field',
      })
    )

    renderPanel()

    await userEvent.type(await screen.findByLabelText('Reference Price (USD)'), '3000')
    await userEvent.click(screen.getByLabelText(/real-money live Kraken Futures order/i))
    await userEvent.click(screen.getByTestId('futures-keeper-open-submit'))

    expect(
      await screen.findByText(
        'Request refused (request_invalid_payload). Payload missing required field'
      )
    ).toBeInTheDocument()
  })

  it('shows server explanation alongside unknown obstacle codes and leaves blanks clean', async () => {
    vi.spyOn(keeperApi, 'getFuturesKeeperOwnerState').mockResolvedValue(
      makeState({ live_obstacle: '   ', live_obstacle_code: 'a_later_code' })
    )

    renderPanel()

    expect(await screen.findByTestId('futures-keeper-obstacle')).toHaveTextContent(
      /^Request refused \(a_later_code\)\.$/
    )
  })

  it('includes server explanation when confirmation fails with 503 before dispatch', async () => {
    vi.spyOn(keeperApi, 'getFuturesKeeperOwnerState').mockResolvedValue(makeState())
    vi.spyOn(keeperApi, 'prepareFuturesKeeperLiveOpen').mockRejectedValueOnce(
      new APIError('Database temporarily unavailable', 503, 'Service Unavailable', {
        error_code: 'request_outcome_unknown',
        message: 'Database temporarily unavailable',
      })
    )

    renderPanel()

    await userEvent.type(await screen.findByLabelText('Reference Price (USD)'), '3000')
    await userEvent.click(screen.getByLabelText(/real-money live Kraken Futures order/i))
    await userEvent.click(screen.getByTestId('futures-keeper-open-submit'))

    expect(
      await screen.findByText(
        'Request refused (request_outcome_unknown). Database temporarily unavailable'
      )
    ).toBeInTheDocument()
  })

  it('enforces plan max size, plan notional cap, sub-step plan cap, and renders null fallbacks', async () => {
    const stateSpy = vi
      .spyOn(keeperApi, 'getFuturesKeeperOwnerState')
      .mockResolvedValueOnce(
        makeState({
          contracts: [
            makeContract({
              instrument: 'ETH-USD-PERP',
              step_size: '0.001',
              max_size: '0.01',
              max_notional_usd: '25',
              plan_value_usd: '10',
              plan_max_size: '0.005',
              stored_reference_price: '1600',
              stored_reference_price_at: '2026-12-29T02:59:00Z',
              reference_price_max_deviation_pct: '5',
              loss_limit_usd: '15',
              equity_floor_usd: '50',
            }),
          ],
        })
      )
      .mockResolvedValueOnce(
        makeState({
          contracts: [
            makeContract({
              instrument: 'ETH-USD-PERP',
              step_size: '0.001',
              max_size: '0.01',
              max_notional_usd: '25',
              plan_value_usd: '1',
              plan_max_size: null,
              stored_reference_price: null,
              stored_reference_price_at: null,
              reference_price_max_deviation_pct: '5',
              loss_limit_usd: null,
              equity_floor_usd: null,
            }),
          ],
        })
      )

    renderPanel()

    expect(await screen.findByText('Plan Max Size')).toBeInTheDocument()
    expect(screen.getByText('0.005')).toBeInTheDocument()
    expect(screen.getByText('Plan Limit')).toBeInTheDocument()
    expect(screen.getByText('$10')).toBeInTheDocument()
    expect(screen.getByText('$1600')).toBeInTheDocument()
    expect(screen.getByText('$15')).toBeInTheDocument()
    expect(screen.getByText('$50')).toBeInTheDocument()

    const confirmLabel = screen.getByLabelText(
      /real-money live Kraken Futures order \(market order; loss limit: \$15 USD, account floor: \$50 USD\)/i
    )
    const sizeInput = screen.getByLabelText('Size')
    const priceInput = screen.getByLabelText('Reference Price (USD)')
    const submitButton = screen.getByTestId('futures-keeper-open-submit')

    await userEvent.clear(sizeInput)
    await userEvent.type(sizeInput, '0.006')
    await userEvent.type(priceInput, '1600')
    expect(screen.getByText('Requested size 0.006 exceeds the limit of 0.005.')).toBeInTheDocument()
    await userEvent.click(confirmLabel)
    expect(submitButton).toBeDisabled()

    await userEvent.clear(sizeInput)
    await userEvent.type(sizeInput, '0.005')
    await userEvent.click(confirmLabel)
    expect(submitButton).toBeEnabled()

    await userEvent.click(screen.getByRole('button', { name: /Refresh/i }))
    expect(await screen.findByTestId('futures-keeper-stored-price-unavailable')).toHaveTextContent(
      /No fresh stored market price is available/i
    )
    expect(
      screen.getByText(
        'Configured plan limit $1 USD is below one minimum step (0.001) at $1600 USD.'
      )
    ).toBeInTheDocument()
    expect(
      screen.getByLabelText(
        /real-money live Kraken Futures order \(market order; loss limit: —, account floor: —\)/i
      )
    ).toBeInTheDocument()
    expect(submitButton).toBeDisabled()
    expect(stateSpy).toHaveBeenCalledTimes(2)
  })

  it('rejects reference prices outside the stored market band and handles server market-price errors', async () => {
    vi.spyOn(keeperApi, 'getFuturesKeeperOwnerState').mockResolvedValue(
      makeState({
        contracts: [
          makeContract({
            instrument: 'ETH-USD-PERP',
            step_size: '0.001',
            max_size: '0.01',
            max_notional_usd: '25',
            plan_value_usd: '10',
            plan_max_size: '0.006',
            stored_reference_price: '1600',
            stored_reference_price_at: '2026-12-29T02:59:00Z',
            reference_price_max_deviation_pct: '5',
          }),
        ],
      })
    )
    vi.spyOn(keeperApi, 'prepareFuturesKeeperLiveOpen')
      .mockRejectedValueOnce(
        new APIError('No fresh price', 409, 'Conflict', {
          error_code: 'reference_price_unavailable',
        })
      )
      .mockRejectedValueOnce(
        new APIError('Out of range', 409, 'Conflict', {
          error_code: 'reference_price_out_of_range',
        })
      )

    renderPanel()

    const priceInput = await screen.findByLabelText('Reference Price (USD)')
    const confirmCheckbox = screen.getByLabelText(/real-money live Kraken Futures order/i)
    const submitButton = screen.getByTestId('futures-keeper-open-submit')

    await userEvent.type(priceInput, '0.01')
    expect(
      screen.getByText(
        'Reference price $0.01 USD deviates more than 5% from stored market price $1600 USD.'
      )
    ).toBeInTheDocument()
    await userEvent.click(confirmCheckbox)
    expect(submitButton).toBeDisabled()

    await userEvent.clear(priceInput)
    await userEvent.type(priceInput, '1681')
    expect(
      screen.getByText(
        'Reference price $1681 USD deviates more than 5% from stored market price $1600 USD.'
      )
    ).toBeInTheDocument()
    await userEvent.click(confirmCheckbox)
    expect(submitButton).toBeDisabled()

    await userEvent.clear(priceInput)
    await userEvent.type(priceInput, '1680')
    expect(screen.queryByText(/deviates more than/i)).not.toBeInTheDocument()
    await userEvent.click(confirmCheckbox)
    expect(submitButton).toBeEnabled()
    await userEvent.click(submitButton)

    expect(
      await screen.findByText(/no fresh stored market price is available/i)
    ).toBeInTheDocument()

    await userEvent.clear(priceInput)
    await userEvent.type(priceInput, '1520')
    await userEvent.click(confirmCheckbox)
    await userEvent.click(submitButton)

    expect(
      await screen.findByText(/reference price deviates too far from the stored market price/i)
    ).toBeInTheDocument()
  })

  it('displays filled size separately from requested size on keeper request rows', async () => {
    vi.spyOn(keeperApi, 'getFuturesKeeperOwnerState').mockResolvedValue(
      makeState({
        active_requests: [
          makeRequest({
            public_id: OPEN_ID,
            size: '0.006',
            filled_size: '0.005',
            status: 'open',
          }),
        ],
        latest_request: makeRequest({
          public_id: LATEST_ID,
          size: '0.004',
          filled_size: null,
          status: 'closed',
        }),
      })
    )

    renderPanel()

    expect(await screen.findByText('0.006')).toBeInTheDocument()
    expect(screen.getByText('Filled: 0.005')).toBeInTheDocument()
    expect(screen.getByText('0.004')).toBeInTheDocument()
  })
})
