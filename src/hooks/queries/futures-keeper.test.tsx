import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, waitFor, act } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  FUTURES_KEEPER_ACTIVE_POLL_MS,
  FUTURES_KEEPER_IDLE_POLL_MS,
  useFuturesKeeperLiveRequest,
  useFuturesKeeperOwnerState,
  useSubmitFuturesKeeperLiveClose,
  useSubmitFuturesKeeperLiveOpen,
} from './futures-keeper'
import * as keeperApi from '../../lib/api/futures-keeper'
import type {
  FuturesKeeperLiveCloseBody,
  FuturesKeeperLiveOpenBody,
  FuturesKeeperOwnerStateResponse,
  FuturesKeeperRequestReceiptResponse,
  UserProfile,
} from '../../types/api'
import { Permission } from '../../types/permissions.generated'
import { queryKeys } from './keys'

const authState: { isAuthenticated: boolean; user: UserProfile | null } = {
  isAuthenticated: true,
  user: null,
}
let isReadOnlyState = false

vi.mock('../../stores/auth', () => ({
  useAuth: () => authState,
}))

vi.mock('../useIsReadOnly', () => ({
  useIsReadOnly: () => isReadOnlyState,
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

const REQUEST_ID = '01950000-0000-7000-8000-000000000004'

const makeState = (activeCount: number): FuturesKeeperOwnerStateResponse => ({
  web_enabled: true,
  switch: 'on',
  live_obstacle: null,
  binding: null,
  binding_error: null,
  wallet_result_usd: null,
  contracts: [],
  active_requests:
    activeCount > 0
      ? [
          {
            public_id: REQUEST_ID,
            parent_open_public_id: null,
            wallet_public_id: '01950000-0000-7000-8000-000000000001',
            native_account_id: 'kf-1',
            environment: 'production',
            credential_public_id: '01950000-0000-7000-8000-000000000002',
            credential_timestamp: '2026-12-29T01:00:00Z',
            identity_proof_public_id: '01950000-0000-7000-8000-000000000003',
            mode: 'live',
            instrument: 'BTC-USD-PERP',
            action: 'open',
            side: 'buy',
            size: '0.0001',
            reference_price: '100000',
            reference_price_at: '2026-12-29T03:00:00Z',
            trading_day: null,
            round_number: null,
            status: 'queued',
            refusal_code: null,
            created_at: '2026-12-29T03:00:00Z',
            expires_at: '2026-12-29T03:05:00Z',
            claimed_at: null,
            opened_at: null,
            resolved_at: null,
          },
        ]
      : [],
  latest_request: null,
  server_time: '2026-12-29T03:00:00Z',
})

const makeReceipt = (
  status: FuturesKeeperRequestReceiptResponse['request']['status']
): FuturesKeeperRequestReceiptResponse => ({
  request: {
    public_id: REQUEST_ID,
    parent_open_public_id: null,
    wallet_public_id: '01950000-0000-7000-8000-000000000001',
    native_account_id: 'kf-1',
    environment: 'production',
    credential_public_id: '01950000-0000-7000-8000-000000000002',
    credential_timestamp: '2026-12-29T01:00:00Z',
    identity_proof_public_id: '01950000-0000-7000-8000-000000000003',
    mode: 'live',
    instrument: 'BTC-USD-PERP',
    action: 'open',
    side: 'buy',
    size: '0.0001',
    reference_price: '100000',
    reference_price_at: '2026-12-29T03:00:00Z',
    trading_day: null,
    round_number: null,
    status,
    refusal_code: null,
    created_at: '2026-12-29T03:00:00Z',
    expires_at: '2026-12-29T03:05:00Z',
    claimed_at: null,
    opened_at: null,
    resolved_at: null,
  },
})

const createWrapper = () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  const wrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  )

  return { queryClient, wrapper }
}

const readRefetchInterval = (
  queryClient: QueryClient,
  queryKey: readonly unknown[]
): ((q: unknown) => number | false) => {
  const query = queryClient.getQueryCache().find({ queryKey })

  return (
    query?.observers[0]?.options as { refetchInterval?: (q: unknown) => number | false } | undefined
  )?.refetchInterval as (q: unknown) => number | false
}

describe('futures-keeper query hooks', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    authState.isAuthenticated = true
    authState.user = OWNER_USER
    isReadOnlyState = false
  })

  it('stays disabled for unauthorized, delegate, or read-only time-travel principals', () => {
    const stateSpy = vi.spyOn(keeperApi, 'getFuturesKeeperOwnerState')
    const reqSpy = vi.spyOn(keeperApi, 'getFuturesKeeperLiveRequest')

    isReadOnlyState = true
    const { wrapper } = createWrapper()
    const { result: stateResult } = renderHook(() => useFuturesKeeperOwnerState(), { wrapper })
    const { result: reqResult } = renderHook(() => useFuturesKeeperLiveRequest(REQUEST_ID), {
      wrapper,
    })

    expect(stateResult.current.authorized).toBe(false)
    expect(reqResult.current.authorized).toBe(false)
    expect(stateSpy).not.toHaveBeenCalled()
    expect(reqSpy).not.toHaveBeenCalled()

    isReadOnlyState = false
    authState.user = { ...OWNER_USER, delegate_public_id: 'delegate-1' }
    const { result: delegateResult } = renderHook(() => useFuturesKeeperOwnerState(), { wrapper })

    expect(delegateResult.current.authorized).toBe(false)
    expect(stateSpy).not.toHaveBeenCalled()

    authState.user = null
    const requestSpy = vi.spyOn(keeperApi, 'getFuturesKeeperLiveRequest')
    const { result: signedOut } = renderHook(
      () => ({
        state: useFuturesKeeperOwnerState(),
        request: useFuturesKeeperLiveRequest(REQUEST_ID),
      }),
      { wrapper }
    )

    expect(signedOut.current.state.authorized).toBe(false)
    expect(signedOut.current.request.authorized).toBe(false)
    expect(stateSpy).not.toHaveBeenCalled()
    expect(requestSpy).not.toHaveBeenCalled()
  })

  it('loads owner state and adapts polling cadence to active requests', async () => {
    const spy = vi
      .spyOn(keeperApi, 'getFuturesKeeperOwnerState')
      .mockResolvedValueOnce(makeState(0))
      .mockResolvedValueOnce(makeState(1))
    const { queryClient, wrapper } = createWrapper()
    const { result, unmount } = renderHook(() => useFuturesKeeperOwnerState(), { wrapper })

    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(spy).toHaveBeenCalledTimes(1)

    const idleInterval = readRefetchInterval(queryClient, [
      ...queryKeys.futuresKeeperOwnerState(undefined),
      OWNER_USER.public_id,
    ])

    expect(idleInterval({ state: { data: makeState(0) } })).toBe(FUTURES_KEEPER_IDLE_POLL_MS)
    expect(idleInterval({ state: { data: makeState(1) } })).toBe(FUTURES_KEEPER_ACTIVE_POLL_MS)
    unmount()

    isReadOnlyState = true
    const { queryClient: disabledClient, wrapper: disabledWrapper } = createWrapper()

    renderHook(() => useFuturesKeeperOwnerState(), { wrapper: disabledWrapper })
    const disabledInterval = readRefetchInterval(disabledClient, [
      ...queryKeys.futuresKeeperOwnerState(undefined),
      OWNER_USER.public_id,
    ])

    expect(disabledInterval({ state: { data: makeState(1) } })).toBe(false)
  })

  it('polls one live request until terminal status and stops when terminal or unauthorized', async () => {
    vi.spyOn(keeperApi, 'getFuturesKeeperLiveRequest').mockResolvedValueOnce(makeReceipt('open'))
    const { queryClient, wrapper } = createWrapper()
    const { result } = renderHook(() => useFuturesKeeperLiveRequest(REQUEST_ID), { wrapper })

    await waitFor(() => expect(result.current.data?.request.status).toBe('open'))
    const reqInterval = readRefetchInterval(queryClient, [
      ...queryKeys.futuresKeeperRequest(REQUEST_ID),
      OWNER_USER.public_id,
    ])

    expect(reqInterval({ state: { data: makeReceipt('open') } })).toBe(
      FUTURES_KEEPER_ACTIVE_POLL_MS
    )
    expect(reqInterval({ state: { data: makeReceipt('closed') } })).toBe(false)

    const { queryClient: nullClient, wrapper: nullWrapper } = createWrapper()

    renderHook(() => useFuturesKeeperLiveRequest(null), { wrapper: nullWrapper })
    const nullInterval = readRefetchInterval(nullClient, [
      ...queryKeys.futuresKeeperRequest(null),
      OWNER_USER.public_id,
    ])

    expect(nullInterval({ state: { data: makeReceipt('open') } })).toBe(false)
  })

  it('submits open and close mutations and invalidates owner state on settlement', async () => {
    const openSpy = vi
      .spyOn(keeperApi, 'submitFuturesKeeperLiveOpen')
      .mockResolvedValueOnce(makeReceipt('queued'))
    const closeSpy = vi
      .spyOn(keeperApi, 'submitFuturesKeeperLiveClose')
      .mockResolvedValueOnce(makeReceipt('queued'))
    const { queryClient, wrapper } = createWrapper()
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries')

    const { result: openHook } = renderHook(() => useSubmitFuturesKeeperLiveOpen(), { wrapper })
    const { result: closeHook } = renderHook(() => useSubmitFuturesKeeperLiveClose(), { wrapper })

    const openBody: FuturesKeeperLiveOpenBody = {
      wallet_public_id: '01950000-0000-7000-8000-000000000001',
      credential_public_id: '01950000-0000-7000-8000-000000000002',
      credential_timestamp: '2026-12-29T01:00:00Z',
      identity_proof_public_id: '01950000-0000-7000-8000-000000000003',
      instrument: 'BTC-USD-PERP',
      side: 'buy',
      size: '0.0001',
      reference_price: '100000',
      reference_price_at: '2026-12-29T03:00:00Z',
      idempotency_key: 'k1',
      valid_for_seconds: 300,
      confirmed_real_money: true,
    }
    const closeBody: FuturesKeeperLiveCloseBody = {
      wallet_public_id: '01950000-0000-7000-8000-000000000001',
      credential_public_id: '01950000-0000-7000-8000-000000000002',
      credential_timestamp: '2026-12-29T01:00:00Z',
      identity_proof_public_id: '01950000-0000-7000-8000-000000000003',
      parent_open_public_id: REQUEST_ID,
      idempotency_key: 'k2',
      confirmed_close: true,
    }

    await act(async () => {
      await openHook.current.mutateAsync(openBody)
      await closeHook.current.mutateAsync(closeBody)
    })

    expect(openSpy).toHaveBeenCalledWith(openBody)
    expect(closeSpy).toHaveBeenCalledWith(closeBody)
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.futuresKeeperOwnerStateAll })
    expect(invalidateSpy).toHaveBeenCalledTimes(2)
  })
})
