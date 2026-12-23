import { v7 as uuid7 } from 'uuid'
import { getCookie } from './utils'
import { storeWsTicket } from './wsTicketCache'
import { getTracker } from './sequenceTracker'
import {
  APIError,
  isTerminalRefreshAuthError,
  isTransientRefreshError,
  isTransientRefreshTransportError,
} from './api/error'

export { APIError } from './api/error'

interface RequestOptions {
  skipCSRF?: boolean
  skipRetry?: boolean
  signal?: AbortSignal
  method?: string
  headers?: Record<string, string> | Headers
  body?: string | FormData | URLSearchParams | null | undefined
}

interface GetRequestOptions extends RequestOptions {
  skipAsOf?: boolean
}

type RefreshSessionBody = { active_wallet_public_id?: string; clear_active_wallet?: true }
type RefreshSessionOptions = { claimWsTicket?: boolean }

interface RefreshFlight {
  promise: Promise<Response>
  wsClaimed: boolean
  cacheClaimed: boolean
  sessionEpoch: number
  wsToken: string | null
}

function raceWithSignal<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      reject(signal.reason)
    }

    signal.addEventListener('abort', onAbort, { once: true })
    promise.then(
      value => {
        signal.removeEventListener('abort', onAbort)
        resolve(value)
      },
      error => {
        signal.removeEventListener('abort', onAbort)
        reject(error)
      }
    )
  })
}

function makeBufferedRefreshResponse(
  source: Response,
  body: { ok: true; data: unknown } | { ok: false; error: unknown }
): Response {
  const json = () => (body.ok ? Promise.resolve(body.data) : Promise.reject(body.error))
  const makeCopy = (): Response =>
    ({
      ok: source.ok,
      status: source.status,
      statusText: source.statusText,
      headers: source.headers,
      json,
      clone: makeCopy,
    }) as unknown as Response

  return makeCopy()
}

interface ErrorPayload {
  message: string
  details?: unknown
}

const MUTATING_METHODS = new Set(['POST', 'PUT', 'DELETE', 'PATCH'])

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object'
}

function fallbackErrorMessage(response: Pick<Response, 'status' | 'statusText'>): string {
  return `HTTP ${response.status}: ${response.statusText}`
}

function stringifyErrorValue(value: unknown, fallbackMessage: string): string {
  if (typeof value === 'string') {
    return value
  }

  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
    return String(value)
  }

  if (value === null || value === undefined) {
    return fallbackMessage
  }

  if (typeof value === 'object') {
    try {
      const serialized = JSON.stringify(value)

      if (serialized !== undefined) {
        return serialized
      }
    } catch {
      return fallbackMessage
    }
  }

  return fallbackMessage
}

function extractArrayDetail(detail: unknown[], fallbackMessage: string): ErrorPayload {
  const first = detail[0]

  if (isRecord(first) && Object.hasOwn(first, 'msg')) {
    return {
      message: stringifyErrorValue(first.msg, fallbackMessage),
      details: detail,
    }
  }

  return { message: fallbackMessage, details: detail }
}

function extractObjectDetail(
  detail: Record<string, unknown>,
  fallbackMessage: string
): ErrorPayload {
  const reason = detail.reason

  if (typeof reason === 'string' && reason.length > 0) {
    return { message: reason, details: detail }
  }

  const errorCode = detail.error_code

  if (typeof errorCode === 'string' && errorCode.length > 0) {
    return { message: errorCode, details: detail }
  }

  return { message: fallbackMessage, details: detail }
}

function extractDetailPayload(detail: unknown, fallbackMessage: string): ErrorPayload {
  if (detail === null) {
    return { message: fallbackMessage }
  }

  if (Array.isArray(detail)) {
    return extractArrayDetail(detail, fallbackMessage)
  }

  if (isRecord(detail)) {
    return extractObjectDetail(detail, fallbackMessage)
  }

  return { message: stringifyErrorValue(detail, fallbackMessage) }
}

function extractErrorPayload(data: unknown, fallbackMessage: string): ErrorPayload {
  if (!isRecord(data)) {
    return { message: fallbackMessage }
  }

  if (Object.hasOwn(data, 'detail')) {
    return extractDetailPayload(data.detail, fallbackMessage)
  }

  if (Object.hasOwn(data, 'message')) {
    return { message: stringifyErrorValue(data.message, fallbackMessage) }
  }

  return { message: fallbackMessage }
}

class APIClient {
  private static readonly REFRESH_TIMEOUT_MS = 10_000
  private static instance: APIClient
  private isLoggingOut = false
  private sessionEpoch = 0
  private independentRestTicketToken: string | null = null
  private activeRefresh: RefreshFlight | null = null
  private readonly responseFlights = new WeakMap<Response, RefreshFlight>()
  private timeTravelAsOf: string | null = null
  private operatorPublicId: string | null = null
  private walletPublicId: string | null = null
  private constructor() {}
  public setTimeTravelAsOf(asOf: string | null): void {
    this.timeTravelAsOf = asOf
  }
  public getTimeTravelAsOf(): string | null {
    return this.timeTravelAsOf
  }
  public setOperatorScope(id: string | null): void {
    this.operatorPublicId = id
  }
  public setWalletScope(id: string | null): void {
    this.walletPublicId = id
  }
  public getOperatorScope(): string | null {
    return this.operatorPublicId
  }
  public getWalletScope(): string | null {
    return this.walletPublicId
  }
  public static getInstance(): APIClient {
    if (!APIClient.instance) {
      APIClient.instance = new APIClient()
    }

    return APIClient.instance
  }
  private getCSRFToken(): string {
    return getCookie('csrf_token')
  }
  private applyCSRFHeader(headers: Headers, skipCSRF: boolean, method: string | undefined): void {
    if (skipCSRF) {
      return
    }

    if (!MUTATING_METHODS.has(method?.toUpperCase() || 'GET')) {
      return
    }

    const csrfToken = this.getCSRFToken()

    if (csrfToken) {
      headers.set('X-CSRF-Token', csrfToken)
    }
  }
  /**
   * Deduplicate concurrent session refreshes while ensuring a flight's single-use
   * WebSocket ticket is delivered to at most one consumer.
   *
   * When a WebSocket caller joins or starts a zero-body flight with `claimWsTicket`,
   * that flight is marked `wsClaimed` synchronously so any REST caller sharing the
   * flight skips caching `ws_token` regardless of microtask resolution order.
   */
  public async refreshSession(
    body?: RefreshSessionBody,
    options?: RefreshSessionOptions
  ): Promise<Response> {
    const claimWsTicket = options?.claimWsTicket ?? false
    const current = this.activeRefresh
    let flight: RefreshFlight

    if (body !== undefined || current === null || (claimWsTicket && current.wsClaimed)) {
      const previous = current?.promise ?? null
      const newFlight: RefreshFlight = {
        wsClaimed: claimWsTicket,
        cacheClaimed: false,
        sessionEpoch: this.sessionEpoch,
        wsToken: null,
        promise: Promise.resolve() as unknown as Promise<Response>,
      }
      const operation =
        previous === null
          ? this.runRefreshFlight(body, newFlight)
          : previous.catch(() => undefined).then(() => this.runRefreshFlight(body, newFlight))

      newFlight.promise = operation.finally(() => {
        if (this.activeRefresh === newFlight) this.activeRefresh = null
      })
      this.activeRefresh = newFlight
      flight = newFlight
    } else {
      if (claimWsTicket) {
        current.wsClaimed = true
      }

      flight = current
    }

    let response: Response

    try {
      response = await flight.promise
    } finally {
      this.assertSessionEpoch(flight.sessionEpoch)
    }

    const cloned = typeof response.clone === 'function' ? response.clone() : response

    this.responseFlights.set(cloned, flight)

    return cloned
  }
  public claimWsTicketCache(response: Response): boolean {
    const flight = this.responseFlights.get(response)

    if (!flight) {
      return true
    }

    if (flight.wsClaimed || flight.cacheClaimed || flight.sessionEpoch !== this.sessionEpoch) {
      return false
    }

    flight.cacheClaimed = true
    this.independentRestTicketToken = flight.wsToken

    return true
  }
  public consumeIndependentRestTicket(token: string): boolean {
    if (this.independentRestTicketToken === null || this.independentRestTicketToken !== token) {
      return false
    }

    this.independentRestTicketToken = null

    return true
  }
  private async runRefreshFlight(
    body: RefreshSessionBody | undefined,
    flight: RefreshFlight
  ): Promise<Response> {
    this.assertSessionEpoch(flight.sessionEpoch)
    const controller = new AbortController()
    const timer = setTimeout(() => {
      controller.abort(new DOMException('Refresh request timed out', 'TimeoutError'))
    }, APIClient.REFRESH_TIMEOUT_MS)

    try {
      const encoded = body === undefined ? {} : { body: JSON.stringify(stampProvenance(body)) }
      const attempt = await raceWithSignal(
        fetch('/api/auth/refresh', {
          ...encoded,
          method: 'POST',
          credentials: 'include',
          headers: {
            'X-CSRF-Token': this.getCSRFToken(),
            'Content-Type': 'application/json',
          },
          signal: controller.signal,
        }),
        controller.signal
      )

      let finalResponse = attempt

      if (attempt.status === 403) {
        let errorData: { detail?: unknown } = {}

        try {
          errorData = (await raceWithSignal(attempt.clone().json(), controller.signal)) as {
            detail?: unknown
          }
        } catch (error) {
          if (controller.signal.aborted || isTransientRefreshTransportError(error)) {
            throw error
          }
        }

        if (typeof errorData?.detail === 'string' && errorData.detail.includes('CSRF')) {
          this.assertSessionEpoch(flight.sessionEpoch)
          finalResponse = await raceWithSignal(
            fetch('/api/auth/refresh', {
              ...encoded,
              method: 'POST',
              credentials: 'include',
              headers: { 'Content-Type': 'application/json' },
              signal: controller.signal,
            }),
            controller.signal
          )
        }
      }

      if (!finalResponse.ok) {
        return finalResponse
      }

      let parsedBody: { ok: true; data: unknown } | { ok: false; error: unknown }

      try {
        const data = await raceWithSignal(finalResponse.json(), controller.signal)
        const payload = (data as { payload?: { ws_token?: unknown; ws_token_exp?: unknown } })
          ?.payload

        if (typeof payload?.ws_token === 'string' && typeof payload?.ws_token_exp === 'string') {
          flight.wsToken = payload.ws_token
        }

        parsedBody = { ok: true, data }
      } catch (error) {
        if (controller.signal.aborted || isTransientRefreshTransportError(error)) {
          throw error
        }

        parsedBody = { ok: false, error }
      }

      return makeBufferedRefreshResponse(finalResponse, parsedBody)
    } finally {
      clearTimeout(timer)
    }
  }
  private async refreshAndRetry(url: string, options: RequestOptions): Promise<Response> {
    const epoch = this.sessionEpoch
    let refreshResponse: Response

    try {
      refreshResponse = await this.refreshSession()
    } catch (error) {
      this.assertSessionEpoch(epoch)

      if (isTransientRefreshError(error)) {
        throw error
      }

      this.handleAuthenticationFailure()
      throw new Error('Authentication required', { cause: error })
    }

    this.assertSessionEpoch(epoch)

    if (!refreshResponse.ok) {
      const error = new APIError(
        `Refresh failed with status ${refreshResponse.status}`,
        refreshResponse.status,
        refreshResponse.statusText ?? ''
      )

      if (isTerminalRefreshAuthError(error)) {
        this.handleAuthenticationFailure()
        throw new Error('Authentication required')
      }

      throw error
    }

    if (this.claimWsTicketCache(refreshResponse)) {
      const ticket = await readWsTicketFromResponse(refreshResponse)

      this.assertSessionEpoch(epoch)
      storeWsTicket(ticket)
    }

    return this.request(url, { ...options, skipRetry: true })
  }
  /**
   * Renew the session after a CSRF refusal and send the request once more.
   *
   * The server compares the token in the cookie with the one in the header, so
   * only a request with a new token can succeed. It refuses before it does
   * anything, which makes the repeat safe.
   */
  private async handleCSRFError(
    url: string,
    options: RequestOptions,
    response: Response,
    epoch: number
  ): Promise<Response> {
    const errorData = await response
      .clone()
      .json()
      .catch(() => ({}))

    if (typeof errorData?.detail === 'string' && errorData.detail.includes('CSRF')) {
      this.assertSessionEpoch(epoch)

      return this.refreshAndRetry(url, options)
    }

    return this.raiseHttpError(response)
  }
  public async request(url: string, options: RequestOptions = {}): Promise<Response> {
    const epoch = this.sessionEpoch
    const method = (options.method ?? 'GET').toUpperCase()

    const requestPath = url.split('?')[0] as string

    if (
      this.timeTravelAsOf &&
      MUTATING_METHODS.has(method) &&
      !APIClient.AUTH_PATHS.has(requestPath) &&
      !APIClient.EMERGENCY_SAFETY_PATHS.has(requestPath)
    ) {
      throw new Error('Write operations are disabled in time-travel mode')
    }

    const { skipCSRF = false, skipRetry = false, body, ...fetchOptions } = options
    const headers = new Headers(fetchOptions.headers)

    this.applyCSRFHeader(headers, skipCSRF, options.method)

    if (body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json')
    }

    const response = await fetch(url, {
      ...fetchOptions,
      ...(body === undefined ? {} : { body }),
      headers,
      credentials: 'include',
    })

    options.signal?.throwIfAborted()

    if (response.status === 401 && !skipRetry) {
      this.assertSessionEpoch(epoch)

      return this.refreshAndRetry(url, options)
    }

    if (response.status === 403 && !skipCSRF && !skipRetry) {
      return this.handleCSRFError(url, options, response, epoch)
    }

    return response
  }
  private handleAuthenticationFailure(): void {
    if (this.isLoggingOut) {
      return
    }

    this.isLoggingOut = true
    this.clearCSRFToken()

    const authCallback = (globalThis as { authLogoutCallback?: () => void }).authLogoutCallback

    if (authCallback) {
      authCallback()
    }

    setTimeout(() => {
      this.isLoggingOut = false
    }, 1000)
  }
  public async get(url: string, options: GetRequestOptions = {}): Promise<Response> {
    const { skipAsOf = false, ...requestOptions } = options

    if (this.timeTravelAsOf && !skipAsOf) {
      const separator = url.includes('?') ? '&' : '?'

      url = `${url}${separator}as_of=${encodeURIComponent(this.timeTravelAsOf)}`
    }

    if (this.operatorPublicId) {
      const separator = url.includes('?') ? '&' : '?'

      url = `${url}${separator}operator_public_id=${encodeURIComponent(this.operatorPublicId)}`
    }

    if (this.walletPublicId) {
      const separator = url.includes('?') ? '&' : '?'

      url = `${url}${separator}wallet_public_id=${encodeURIComponent(this.walletPublicId)}`
    }

    return this.request(url, { ...requestOptions, method: 'GET' })
  }
  private static readonly AUTH_PATHS = new Set([
    '/api/auth/login',
    '/api/auth/refresh',
    '/api/auth/logout',
  ])
  /**
   * Emergency account-wide stop paths that must remain reachable even while the
   * operator is inspecting historical data in time-travel mode.
   */
  private static readonly EMERGENCY_SAFETY_PATHS = new Set(['/api/live-halt/stop'])
  public async post(url: string, body?: unknown, options: RequestOptions = {}): Promise<Response> {
    return this.request(url, {
      ...options,
      method: 'POST',
      body: body ? JSON.stringify(stampProvenance(body)) : undefined,
    })
  }
  private async raiseHttpError(response: Response): Promise<never> {
    const { message, details } = await this.extractError(response)

    throw new APIError(message, response.status, response.statusText, details)
  }
  private async extractError(response: Response): Promise<ErrorPayload> {
    const fallbackMessage = fallbackErrorMessage(response)

    try {
      const data: unknown = await response.json()

      return extractErrorPayload(data, fallbackMessage)
    } catch {
      return { message: fallbackMessage }
    }
  }
  public async getJSON<T>(url: string, options: GetRequestOptions = {}): Promise<T> {
    const response = await this.get(url, options)

    if (!response.ok) {
      await this.raiseHttpError(response)
    }

    return response.json()
  }
  public async postJSON<T>(url: string, body?: unknown, options: RequestOptions = {}): Promise<T> {
    const response = await this.post(url, body, options)

    if (!response.ok) {
      await this.raiseHttpError(response)
    }

    return response.json()
  }
  public async patchJSON<T>(url: string, body?: unknown, options: RequestOptions = {}): Promise<T> {
    const response = await this.request(url, {
      ...options,
      method: 'PATCH',
      body: body ? JSON.stringify(stampProvenance(body)) : undefined,
    })

    if (!response.ok) {
      await this.raiseHttpError(response)
    }

    return response.json()
  }
  public async putJSON<T>(url: string, body?: unknown, options: RequestOptions = {}): Promise<T> {
    const response = await this.request(url, {
      ...options,
      method: 'PUT',
      body: body ? JSON.stringify(stampProvenance(body)) : undefined,
    })

    if (!response.ok) {
      await this.raiseHttpError(response)
    }

    return response.json()
  }
  /**
   * Bypass scope-injection for read paths that already encode their
   * own filters server-side (scope-grants, credentials, ai-reviews).
   *
   * Why: `get()` auto-appends `as_of` / `operator_public_id` /
   * `wallet_public_id` query params for the time-travel + multi-tenant
   * scope filter. A handful of endpoints intentionally take their
   * scope from the URL/body instead. This helper preserves that path
   * while still surfacing API errors as APIError.
   */
  public async requestJSON<T>(url: string, options: RequestOptions = {}): Promise<T> {
    const response = await this.request(url, options)

    if (!response.ok) {
      await this.raiseHttpError(response)
    }

    return response.json()
  }
  private assertSessionEpoch(epoch: number): void {
    if (epoch !== this.sessionEpoch) {
      throw new DOMException(
        'Authentication required: session refresh was superseded',
        'AbortError'
      )
    }
  }
  public getSessionEpoch(): number {
    return this.sessionEpoch
  }
  public advanceSessionEpoch(): void {
    this.sessionEpoch += 1
    this.activeRefresh = null
    this.independentRestTicketToken = null
  }
  public clearCSRFToken(): void {
    this.advanceSessionEpoch()
    this.setCsrfToken(null)
  }
  public setCsrfToken(token: string | null): void {
    if (typeof document === 'undefined') {
      return
    }

    const name = 'csrf_token'
    const secureFlag = globalThis.window?.location.protocol === 'https:' ? '; Secure' : ''

    if (!token) {
      document.cookie = `${name}=; Path=/; Max-Age=0; SameSite=Lax${secureFlag}`

      return
    }

    const encoded = encodeURIComponent(token)

    document.cookie = `${name}=${encoded}; Path=/; SameSite=Lax${secureFlag}`
  }
  public hasAuthCookies(): boolean {
    const cookies = document.cookie.split(';')

    for (const cookie of cookies) {
      const [name] = cookie.trim().split('=')

      if (name === 'refresh_token' || name === 'csrf_token' || name === 'access_token') {
        return true
      }
    }

    return false
  }
}

export const apiClient = APIClient.getInstance()

function stampProvenance(body: unknown): unknown {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return body

  const tracker = getTracker()

  return {
    public_id: uuid7(),
    session_id: tracker.sessionId,
    sequence_id: tracker.nextSequence('control'),
    timestamp: new Date().toISOString(),
    payload: body,
  }
}

async function readWsTicketFromResponse(
  response: Response
): Promise<{ token: string; exp: number } | null> {
  try {
    const envelope = (await response.clone().json()) as {
      payload?: {
        ws_token?: string
        ws_token_exp?: string
      }
    }
    const data = envelope?.payload

    if (typeof data?.ws_token === 'string' && typeof data?.ws_token_exp === 'string') {
      const expSeconds = Math.floor(new Date(data.ws_token_exp).getTime() / 1000)

      return { token: data.ws_token, exp: expSeconds }
    }
  } catch {
    return null
  }

  return null
}
