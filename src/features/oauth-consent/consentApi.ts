import { apiClient, APIError } from '../../lib/apiClient'

export const OAUTH_CONSENT_PATH = '/oauth/authorize'

const CONSENT_URL = '/api/mcp-oauth/consent'

const READ_ONLY_SCOPES: ReadonlySet<string> = new Set([
  'snapper.read',
  'snapper.account.read',
  'offline_access',
])

const PROPOSE_SCOPE = 'snapper.propose'
const TRADE_SCOPE = 'snapper.trade'
const FUTURES_SCOPE = 'snapper.futures'
const REVIEW_WRITE_SCOPE = 'snapper.review.write'
const RESEARCH_WRITE_SCOPE = 'snapper.research.write'

const ALLOWED_SCOPES = [
  'snapper.read',
  'snapper.account.read',
  PROPOSE_SCOPE,
  TRADE_SCOPE,
  FUTURES_SCOPE,
  REVIEW_WRITE_SCOPE,
  RESEARCH_WRITE_SCOPE,
  'offline_access',
] as const

export type AllowedScope = (typeof ALLOWED_SCOPES)[number]

export interface ConsentOperator {
  public_id: string
  name: string
}

export interface ConsentDetails {
  client_name: string
  scopes: string[]
  resource: string
  operators: ConsentOperator[]
  read_only: boolean
  expires_in: number
  can_stay_connected: boolean
  access_expires_in: number
}

interface PayloadEnvelope<T> {
  payload: T
}

interface ConsentRedirect {
  redirect_to: string
}

export type ConsentErrorKind =
  'invalid_request' | 'access_denied' | 'replacement_required' | 'disabled' | 'unknown'

const ERROR_CODE_KINDS: Readonly<Record<string, ConsentErrorKind>> = {
  consent_request_invalid: 'invalid_request',
  consent_scope_invalid: 'invalid_request',
  consent_access_denied: 'access_denied',
  grant_replacement_required: 'replacement_required',
  feature_disabled: 'disabled',
}

const errorCodeOf = (details: unknown): string | null => {
  if (typeof details !== 'object' || details === null) return null
  const code = (details as { error_code?: unknown }).error_code

  return typeof code === 'string' ? code : null
}

export const classifyConsentError = (error: unknown): ConsentErrorKind => {
  if (!(error instanceof APIError)) return 'unknown'
  const code = errorCodeOf(error.details)

  if (code !== null && Object.hasOwn(ERROR_CODE_KINDS, code)) {
    return ERROR_CODE_KINDS[code] as ConsentErrorKind
  }

  if (error.status === 503) return 'disabled'

  if (error.status === 403) return 'access_denied'

  return 'unknown'
}

export const isAllowedScope = (scope: string): scope is AllowedScope =>
  (ALLOWED_SCOPES as readonly string[]).includes(scope)

export const mayPropose = (scopes: readonly string[]): boolean => scopes.includes(PROPOSE_SCOPE)

export const mayTrade = (scopes: readonly string[]): boolean => scopes.includes(TRADE_SCOPE)

/** Changes something in Snapper, but neither places nor cancels an order. */
export const mayWriteWithoutTrading = (scopes: readonly string[]): boolean =>
  [FUTURES_SCOPE, REVIEW_WRITE_SCOPE, RESEARCH_WRITE_SCOPE].some(scope => scopes.includes(scope))

const hasWriteScope = (scopes: readonly string[]): boolean =>
  scopes.some(scope => isAllowedScope(scope) && !READ_ONLY_SCOPES.has(scope))

/**
 * The backend's own word has to match the scopes: read-only exactly when the client
 * holds only reading and refresh scopes. Anything else is not approvable.
 */
export const consentApprovable = ({
  scopes,
  read_only,
}: Pick<ConsentDetails, 'scopes' | 'read_only'>): boolean =>
  scopes.includes('snapper.read') &&
  scopes.every(isAllowedScope) &&
  read_only === !hasWriteScope(scopes)

/** Whole minutes until a connection without `offline_access` ends, never more than there are. */
export const accessMinutes = ({
  access_expires_in,
}: Pick<ConsentDetails, 'access_expires_in'>): number =>
  Math.max(1, Math.floor(access_expires_in / 60))

const LOOPBACK_REDIRECT_HOSTS: ReadonlySet<string> = new Set(['localhost', '127.0.0.1', '[::1]'])

export const safeRedirectTarget = (value: unknown): string | null => {
  if (typeof value !== 'string') return null

  try {
    const url = new URL(value)
    const loopbackHttp =
      url.protocol === 'http:' && LOOPBACK_REDIRECT_HOSTS.has(url.hostname.toLowerCase())
    const allowedScheme = url.protocol === 'https:' || loopbackHttp

    return allowedScheme && url.hash === '' && url.username === '' && url.password === ''
      ? url.href
      : null
  } catch {
    return null
  }
}

const redirectOf = (response: PayloadEnvelope<ConsentRedirect>): string => {
  const target = safeRedirectTarget(response.payload.redirect_to)

  if (target === null) throw new Error('consent_redirect_invalid')

  return target
}

const CONSENT_REQUEST_HEADER = 'X-MCP-OAuth-Request'

export const fetchConsent = async (request: string): Promise<ConsentDetails> => {
  const response = await apiClient.requestJSON<PayloadEnvelope<ConsentDetails>>(CONSENT_URL, {
    method: 'GET',
    headers: { [CONSENT_REQUEST_HEADER]: request },
  })

  return response.payload
}

export interface ApproveInput {
  request: string
  operatorPublicId: string | null
  replaceExistingGrant: boolean
  stayConnected: boolean
}

/**
 * `stay_connected` is sent only when the owner chose it: a server that doesn't offer the
 * choice refuses a body with an unknown field.
 */
export const approveConsent = async (input: ApproveInput): Promise<string> =>
  redirectOf(
    await apiClient.postJSON<PayloadEnvelope<ConsentRedirect>>(`${CONSENT_URL}/approve`, {
      oauth_request: input.request,
      operator_public_id: input.operatorPublicId,
      replace_existing_grant: input.replaceExistingGrant,
      ...(input.stayConnected && { stay_connected: true }),
    })
  )

export const denyConsent = async (
  request: string,
  operatorPublicId: string | null
): Promise<string> =>
  redirectOf(
    await apiClient.postJSON<PayloadEnvelope<ConsentRedirect>>(`${CONSENT_URL}/deny`, {
      oauth_request: request,
      operator_public_id: operatorPublicId,
    })
  )
