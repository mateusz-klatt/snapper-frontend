import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { apiClient, APIError } from '../apiClient'
import {
  FUTURES_KEEPER_REQUEST_TIMEOUT_MS,
  OfflineFuturesKeeperError,
  classifyFuturesKeeperError,
  classifyFuturesKeeperObstacle,
  endsFuturesKeeperAttempt,
  getFuturesKeeperLiveRequest,
  getFuturesKeeperOwnerState,
  isTerminalFuturesKeeperStatus,
  prepareFuturesKeeperLiveOpen,
  prepareFuturesKeeperLiveClose,
  readFuturesKeeperErrorMessage,
  recoverFuturesKeeperReceipt,
  submitFuturesKeeperLiveClose,
  submitFuturesKeeperLiveOpen,
} from './futures-keeper'
import type {
  FuturesKeeperLiveCloseBody,
  FuturesKeeperLiveOpenBody,
  FuturesKeeperOwnerStateResponse,
  FuturesKeeperRequestReceiptResponse,
} from '../../types/api'

const WALLET_ID = '01950000-0000-7000-8000-000000000001'
const CREDENTIAL_ID = '01950000-0000-7000-8000-000000000002'
const PROOF_ID = '01950000-0000-7000-8000-000000000003'
const REQUEST_ID = '01950000-0000-7000-8000-000000000004'
const CLOSE_ID = '01950000-0000-7000-8000-000000000005'

const makeOwnerState = (): FuturesKeeperOwnerStateResponse => ({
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
  wallet_result_usd: '0',
  contracts: [
    {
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
      plan_max_size: '0.0001',
      stored_reference_price: '100000',
      stored_reference_price_at: '2026-12-29T03:00:00Z',
      reference_price_max_deviation_pct: '5',
      equity_floor_usd: '50',
      loss_limit_usd: '15',
      loss_limit_reached: false,
      target_error: null,
    },
  ],
  active_requests: [],
  latest_request: null,
  server_time: '2026-12-29T03:00:00Z',
})

const makeReceipt = (
  action: 'open' | 'close' = 'open',
  status: FuturesKeeperRequestReceiptResponse['request']['status'] = 'queued'
): FuturesKeeperRequestReceiptResponse => ({
  request: {
    public_id: action === 'open' ? REQUEST_ID : CLOSE_ID,
    parent_open_public_id: action === 'close' ? REQUEST_ID : null,
    wallet_public_id: WALLET_ID,
    native_account_id: 'kf-native-uid-1',
    environment: 'production',
    credential_public_id: CREDENTIAL_ID,
    credential_timestamp: '2026-12-29T01:00:00Z',
    identity_proof_public_id: PROOF_ID,
    mode: 'live',
    instrument: 'BTC-USD-PERP',
    action,
    side: action === 'open' ? 'buy' : null,
    size: action === 'open' ? '0.0001' : null,
    filled_size: null,
    reference_price: action === 'open' ? '100000' : null,
    reference_price_at: action === 'open' ? '2026-12-29T03:00:00Z' : null,
    trading_day: null,
    round_number: null,
    status,
    refusal_code: null,
    close_blocked: false,
    created_at: '2026-12-29T03:00:00Z',
    expires_at: action === 'open' ? '2026-12-29T03:05:00Z' : null,
    claimed_at: null,
    opened_at: null,
    resolved_at: null,
  },
})

const makeOpenBody = (): FuturesKeeperLiveOpenBody => ({
  wallet_public_id: WALLET_ID,
  credential_public_id: CREDENTIAL_ID,
  credential_timestamp: '2026-12-29T01:00:00Z',
  identity_proof_public_id: PROOF_ID,
  instrument: 'BTC-USD-PERP',
  side: 'buy',
  size: '0.0001',
  reference_price: '100000',
  reference_price_at: '2026-12-29T03:00:00Z',
  idempotency_key: 'open-key-1',
  confirmation_proof: 'issued-proof',
  valid_for_seconds: 300,
  confirmed_real_money: true,
})

const makeCloseBody = (): FuturesKeeperLiveCloseBody => ({
  wallet_public_id: WALLET_ID,
  parent_open_public_id: REQUEST_ID,
  idempotency_key: 'close-key-1',
  confirmation_proof: 'issued-proof',
  confirmed_close: true,
})

const okResponse = (body: unknown, status = 200): Response =>
  ({
    ok: true,
    status,
    statusText: status === 202 ? 'Accepted' : 'OK',
    json: async () => body,
  }) as unknown as Response

const setNavigatorOnline = (online: boolean) => {
  Object.defineProperty(navigator, 'onLine', {
    configurable: true,
    value: online,
  })
}

describe('futures-keeper API client', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
    setNavigatorOnline(true)
  })

  afterEach(() => {
    vi.useRealTimers()
    setNavigatorOnline(true)
  })

  it('recognizes terminal vs non-terminal durable statuses', () => {
    expect(isTerminalFuturesKeeperStatus('closed')).toBe(true)
    expect(isTerminalFuturesKeeperStatus('expired')).toBe(true)
    expect(isTerminalFuturesKeeperStatus('refused')).toBe(true)
    expect(isTerminalFuturesKeeperStatus('queued')).toBe(false)
    expect(isTerminalFuturesKeeperStatus('claimed')).toBe(false)
    expect(isTerminalFuturesKeeperStatus('venue_unknown')).toBe(false)
    expect(isTerminalFuturesKeeperStatus('open')).toBe(false)
    expect(isTerminalFuturesKeeperStatus('closing')).toBe(false)
  })

  it('fetches owner state with and without an explicit wallet query parameter', async () => {
    const state = makeOwnerState()
    const spy = vi
      .spyOn(apiClient, 'request')
      .mockResolvedValueOnce(okResponse(state))
      .mockResolvedValueOnce(okResponse(state))

    expect(await getFuturesKeeperOwnerState()).toEqual(state)
    expect(spy).toHaveBeenNthCalledWith(
      1,
      '/api/futures-keeper/live/state',
      expect.objectContaining({ method: 'GET', signal: expect.any(AbortSignal) })
    )

    expect(await getFuturesKeeperOwnerState(WALLET_ID)).toEqual(state)
    expect(spy).toHaveBeenNthCalledWith(
      2,
      `/api/futures-keeper/live/state?wallet_public_id=${encodeURIComponent(WALLET_ID)}`,
      expect.objectContaining({ method: 'GET', signal: expect.any(AbortSignal) })
    )
  })

  it('polls one live request by canonical UUID handle', async () => {
    const receipt = makeReceipt('open', 'open')
    const spy = vi.spyOn(apiClient, 'request').mockResolvedValueOnce(okResponse(receipt))

    expect(await getFuturesKeeperLiveRequest(REQUEST_ID)).toEqual(receipt)
    expect(spy).toHaveBeenCalledWith(
      `/api/futures-keeper/live/requests/${REQUEST_ID}`,
      expect.objectContaining({ method: 'GET', signal: expect.any(AbortSignal) })
    )
  })

  it('requests server confirmation and recovers only through the original exact receipt key', async () => {
    const { idempotency_key, confirmation_proof, confirmed_real_money, ...open } = makeOpenBody()
    const { parent_open_public_id, wallet_public_id } = makeCloseBody()
    const close = { parent_open_public_id, wallet_public_id }
    const confirmation = { idempotency_key, confirmation_proof, expires_at: '2026-12-29T03:02:00Z' }
    const receipt = makeReceipt()
    const request = vi
      .spyOn(apiClient, 'request')
      .mockResolvedValueOnce(okResponse(confirmation))
      .mockResolvedValueOnce(okResponse(confirmation))
      .mockResolvedValueOnce(okResponse(receipt))

    expect(confirmed_real_money).toBe(true)
    expect(await prepareFuturesKeeperLiveOpen(open)).toEqual(confirmation)
    expect(await prepareFuturesKeeperLiveClose(close)).toEqual(confirmation)
    expect(await recoverFuturesKeeperReceipt(WALLET_ID, idempotency_key)).toEqual(receipt)
    expect(request).toHaveBeenNthCalledWith(
      1,
      '/api/futures-keeper/live/open/confirmation',
      expect.objectContaining({ method: 'POST', skipRetry: true })
    )
    expect(request).toHaveBeenNthCalledWith(
      2,
      '/api/futures-keeper/live/close/confirmation',
      expect.objectContaining({ method: 'POST', skipRetry: true })
    )
    expect(request).toHaveBeenNthCalledWith(
      3,
      `/api/futures-keeper/live/requests/by-idempotency-key?wallet_public_id=${WALLET_ID}`,
      expect.objectContaining({
        method: 'GET',
        headers: { 'Idempotency-Key': idempotency_key },
        skipRetry: true,
      })
    )
    setNavigatorOnline(false)
    await expect(prepareFuturesKeeperLiveOpen(open)).rejects.toBeInstanceOf(
      OfflineFuturesKeeperError
    )
    expect(request).toHaveBeenCalledTimes(3)
  })

  it('submits validated open and close requests with skipRetry and rejects offline', async () => {
    const openReceipt = makeReceipt('open', 'queued')
    const closeReceipt = makeReceipt('close', 'queued')
    const spy = vi
      .spyOn(apiClient, 'request')
      .mockResolvedValueOnce(okResponse(openReceipt, 202))
      .mockResolvedValueOnce(okResponse(closeReceipt, 202))

    expect(await submitFuturesKeeperLiveOpen(makeOpenBody())).toEqual(openReceipt)
    expect(spy).toHaveBeenNthCalledWith(
      1,
      '/api/futures-keeper/live/open',
      expect.objectContaining({
        method: 'POST',
        skipRetry: true,
        body: expect.any(String),
        signal: expect.any(AbortSignal),
      })
    )

    expect(await submitFuturesKeeperLiveClose(makeCloseBody())).toEqual(closeReceipt)
    expect(spy).toHaveBeenNthCalledWith(
      2,
      '/api/futures-keeper/live/close',
      expect.objectContaining({
        method: 'POST',
        skipRetry: true,
        body: expect.any(String),
        signal: expect.any(AbortSignal),
      })
    )

    setNavigatorOnline(false)
    await expect(submitFuturesKeeperLiveOpen(makeOpenBody())).rejects.toBeInstanceOf(
      OfflineFuturesKeeperError
    )
    await expect(submitFuturesKeeperLiveClose(makeCloseBody())).rejects.toBeInstanceOf(
      OfflineFuturesKeeperError
    )
    expect(spy).toHaveBeenCalledTimes(2)
  })

  it('enforces bounded timeout and external AbortSignal cancellation', async () => {
    vi.useFakeTimers()
    vi.spyOn(apiClient, 'request').mockImplementationOnce(
      () => new Promise<Response>(() => undefined)
    )
    const hung = getFuturesKeeperOwnerState()
    const hungCheck = expect(hung).rejects.toThrow('Futures keeper request timed out')

    await vi.advanceTimersByTimeAsync(FUTURES_KEEPER_REQUEST_TIMEOUT_MS)
    await hungCheck

    vi.useRealTimers()
    const preAborted = new AbortController()

    preAborted.abort(new DOMException('Cancelled early', 'AbortError'))
    vi.spyOn(apiClient, 'request').mockImplementationOnce(
      () => new Promise<Response>(() => undefined)
    )
    await expect(getFuturesKeeperOwnerState(null, preAborted.signal)).rejects.toThrow(
      'Cancelled early'
    )

    const midFlight = new AbortController()

    vi.spyOn(apiClient, 'request').mockImplementationOnce(
      () => new Promise<Response>(() => undefined)
    )
    const pending = getFuturesKeeperOwnerState(null, midFlight.signal)

    midFlight.abort(new DOMException('Superseded', 'AbortError'))
    await expect(pending).rejects.toThrow('Superseded')
  })

  it('extracts string, structured message, fallback, and unparseable error bodies into APIError', async () => {
    vi.spyOn(apiClient, 'request')
      .mockResolvedValueOnce({
        ok: false,
        status: 401,
        statusText: 'Unauthorized',
        json: async () => ({ detail: 'Session required' }),
      } as unknown as Response)
      .mockResolvedValueOnce({
        ok: false,
        status: 409,
        statusText: 'Conflict',
        json: async () => ({
          detail: { error_code: 'binding_stale', message: 'Binding changed' },
        }),
      } as unknown as Response)
      .mockResolvedValueOnce({
        ok: false,
        status: 503,
        statusText: 'Service Unavailable',
        json: async () => ({ detail: { error_code: 'request_outcome_unknown' } }),
      } as unknown as Response)
      .mockResolvedValueOnce({
        ok: false,
        status: 502,
        statusText: 'Bad Gateway',
        json: async () => {
          throw new SyntaxError('invalid json')
        },
      } as unknown as Response)
      .mockRejectedValueOnce(new TypeError('network down'))

    await expect(getFuturesKeeperOwnerState()).rejects.toMatchObject({
      name: 'APIError',
      status: 401,
      message: 'Session required',
    })
    await expect(getFuturesKeeperOwnerState()).rejects.toMatchObject({
      name: 'APIError',
      status: 409,
      message: 'Binding changed',
      details: { error_code: 'binding_stale', message: 'Binding changed' },
    })
    await expect(getFuturesKeeperOwnerState()).rejects.toMatchObject({
      name: 'APIError',
      status: 503,
      message: 'HTTP 503: Service Unavailable',
      details: { error_code: 'request_outcome_unknown' },
    })
    await expect(getFuturesKeeperOwnerState()).rejects.toMatchObject({
      name: 'APIError',
      status: 502,
      message: 'HTTP 502: Bad Gateway',
      details: undefined,
    })
    await expect(getFuturesKeeperOwnerState()).rejects.toThrow('network down')
  })

  it('classifies confirmed refusals vs unknown outcomes fail-closed', () => {
    expect(classifyFuturesKeeperError(new OfflineFuturesKeeperError())).toEqual({
      kind: 'offline',
      errorCode: null,
    })
    expect(
      classifyFuturesKeeperError(
        new APIError('disabled', 403, 'Forbidden', { error_code: 'owner_web_disabled' })
      )
    ).toEqual({ kind: 'web_disabled', errorCode: 'owner_web_disabled' })
    expect(
      classifyFuturesKeeperError(
        new APIError('bearer', 403, 'Forbidden', { error_code: 'bearer_forbidden' })
      )
    ).toEqual({ kind: 'denied', errorCode: 'bearer_forbidden' })
    expect(classifyFuturesKeeperError(new APIError('unauth', 401, 'Unauthorized'))).toEqual({
      kind: 'denied',
      errorCode: null,
    })
    expect(classifyFuturesKeeperError(new APIError('bad', 422, 'Unprocessable'))).toEqual({
      kind: 'validation',
      errorCode: null,
    })
    expect(
      classifyFuturesKeeperError(
        new APIError('stale', 409, 'Conflict', { error_code: 'binding_stale' })
      )
    ).toEqual({ kind: 'binding_stale', errorCode: 'binding_stale' })
    expect(
      classifyFuturesKeeperError(
        new APIError('halt', 409, 'Conflict', { error_code: 'live_halt_latched' })
      )
    ).toEqual({ kind: 'live_halt_active', errorCode: 'live_halt_latched' })
    expect(
      classifyFuturesKeeperError(
        new APIError('idem', 409, 'Conflict', { error_code: 'request_idempotency_conflict' })
      )
    ).toEqual({ kind: 'idempotency_conflict', errorCode: 'request_idempotency_conflict' })
    expect(
      classifyFuturesKeeperError(
        new APIError('other', 409, 'Conflict', { error_code: 'active_request_exists' })
      )
    ).toEqual({ kind: 'refused', errorCode: 'active_request_exists' })
    expect(
      classifyFuturesKeeperError(new APIError('plain', 409, 'Conflict', { error_code: '' }))
    ).toEqual({ kind: 'refused', errorCode: null })
    expect(
      classifyFuturesKeeperError(
        new APIError('db down', 503, 'Service Unavailable', {
          error_code: 'request_outcome_unknown',
        })
      )
    ).toEqual({ kind: 'unknown_outcome', errorCode: 'request_outcome_unknown' })
    expect(classifyFuturesKeeperError(new Error('timeout'))).toEqual({
      kind: 'unknown_outcome',
      errorCode: null,
    })
  })

  it.each([
    [404, undefined, 'unknown_outcome'],
    [404, 'request_never_accepted', 'unknown_outcome'],
    [410, undefined, 'unknown_outcome'],
    [410, 'gone', 'unknown_outcome'],
    [410, 'request_never_accepted', 'never_accepted'],
  ])('reads a lookup answer of %i with the code %s as %s', (status, errorCode, kind) => {
    const answer = classifyFuturesKeeperError(
      new APIError('answer', status, 'Answer', { error_code: errorCode })
    )

    expect(answer).toEqual({ kind, errorCode: errorCode ?? null })
    expect(endsFuturesKeeperAttempt(answer, true)).toBe(kind === 'never_accepted')
  })

  it('ends a refused submission, but no lookup that is merely refused', () => {
    const refused = classifyFuturesKeeperError(new APIError('denied', 403, 'Forbidden'))
    const unknown = classifyFuturesKeeperError(new APIError('down', 503, 'Service Unavailable'))

    expect(endsFuturesKeeperAttempt(refused, false)).toBe(true)
    expect(endsFuturesKeeperAttempt(refused, true)).toBe(false)
    expect(endsFuturesKeeperAttempt(unknown, false)).toBe(false)
  })

  it.each([
    ['live_halt_latched', 'live_halt_active'],
    ['switch_off', 'switch_off'],
    ['live_trading_disabled', 'live_trading_disabled'],
    ['instructions_unreadable', 'instructions_unreadable'],
    ['bad_settings', 'bad_settings'],
    ['loss_limit_reached', 'loss_limit_reached'],
    ['loss_account_mismatch', 'loss_account_mismatch'],
    ['loss_foreign_position', 'loss_foreign_position'],
    ['loss_result_unknown', 'loss_result_unknown'],
    ['reference_price_unavailable', 'reference_price_unavailable'],
    ['reference_price_out_of_range', 'reference_price_out_of_range'],
    ['a_later_code', 'refused'],
  ])('names the obstacle %s like a refused opening', (errorCode, kind) => {
    const obstacle = { live_obstacle: 'text', live_obstacle_code: errorCode }

    expect(classifyFuturesKeeperObstacle(obstacle)).toEqual({ kind, errorCode })
    expect(
      classifyFuturesKeeperError(new APIError('no', 409, 'Conflict', { error_code: errorCode }))
    ).toEqual({ kind, errorCode })
  })

  it('reports no obstacle only when the server names neither a text nor a code', () => {
    expect(classifyFuturesKeeperObstacle({})).toBeNull()
    expect(
      classifyFuturesKeeperObstacle({ live_obstacle: null, live_obstacle_code: null })
    ).toBeNull()
    expect(classifyFuturesKeeperObstacle({ live_obstacle: 'text' })).toEqual({
      kind: 'refused',
      errorCode: null,
    })
  })

  it('extracts trimmed server explanations only from structured APIError details', () => {
    expect(readFuturesKeeperErrorMessage(new Error('network'))).toBeNull()
    expect(readFuturesKeeperErrorMessage(new APIError('plain', 409, 'Conflict', 'raw'))).toBeNull()
    expect(readFuturesKeeperErrorMessage(new APIError('empty', 409, 'Conflict', null))).toBeNull()
    expect(
      readFuturesKeeperErrorMessage(new APIError('missing', 409, 'Conflict', { error_code: 'x' }))
    ).toBeNull()
    expect(
      readFuturesKeeperErrorMessage(new APIError('non-str', 409, 'Conflict', { message: 42 }))
    ).toBeNull()
    expect(
      readFuturesKeeperErrorMessage(new APIError('blank', 409, 'Conflict', { message: '   ' }))
    ).toBeNull()
    expect(
      readFuturesKeeperErrorMessage(
        new APIError('invalid', 409, 'Conflict', {
          error_code: 'request_invalid_payload',
          message: '  Size exceeds configured limit  ',
        })
      )
    ).toBe('Size exceeds configured limit')
  })
})
