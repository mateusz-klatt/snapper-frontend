import { describe, it, expect, vi, beforeEach } from 'vitest'
import { APIError } from '../../lib/api/error'
import {
  accessMinutes,
  approveConsent,
  classifyConsentError,
  denyConsent,
  fetchConsent,
  safeRedirectTarget,
  consentApprovable,
} from './consentApi'

const requestJSON = vi.fn()
const postJSON = vi.fn()

vi.mock('../../lib/apiClient', async () => {
  const errorModule = await import('../../lib/api/error')

  return {
    APIError: errorModule.APIError,
    apiClient: {
      requestJSON: (...args: unknown[]) => requestJSON(...args),
      postJSON: (...args: unknown[]) => postJSON(...args),
    },
  }
})

const apiError = (status: number, details?: unknown): APIError =>
  new APIError('failed', status, 'Status', details)

describe('consentApi', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('approves only read access that includes snapper.read', () => {
    expect(consentApprovable({ scopes: ['snapper.read'], read_only: true })).toBe(true)
    expect(consentApprovable({ scopes: ['snapper.read', 'offline_access'], read_only: true })).toBe(
      true
    )
    expect(
      consentApprovable({ scopes: ['snapper.read', 'snapper.account.read'], read_only: true })
    ).toBe(true)
    expect(consentApprovable({ scopes: ['snapper.account.read'], read_only: true })).toBe(false)
    expect(consentApprovable({ scopes: [], read_only: true })).toBe(false)
    expect(consentApprovable({ scopes: ['offline_access'], read_only: true })).toBe(false)
    expect(
      consentApprovable({ scopes: ['snapper.read', 'snapper.unknown'], read_only: true })
    ).toBe(false)
    expect(consentApprovable({ scopes: ['snapper.read', 'snapper.trade'], read_only: true })).toBe(
      false
    )
    expect(
      consentApprovable({ scopes: ['snapper.read', 'snapper.review.write'], read_only: true })
    ).toBe(false)
    expect(
      consentApprovable({ scopes: ['snapper.read', 'snapper.research.write'], read_only: true })
    ).toBe(false)

    const proposing = ['snapper.read', 'snapper.propose']

    expect(consentApprovable({ scopes: proposing, read_only: false })).toBe(true)
    expect(consentApprovable({ scopes: proposing, read_only: true })).toBe(false)
    expect(consentApprovable({ scopes: ['snapper.read', 'snapper.trade'], read_only: false })).toBe(
      true
    )
    expect(
      consentApprovable({ scopes: ['snapper.read', 'snapper.review.write'], read_only: false })
    ).toBe(true)
    expect(
      consentApprovable({ scopes: ['snapper.read', 'snapper.research.write'], read_only: false })
    ).toBe(true)
    expect(
      consentApprovable({ scopes: ['snapper.read', 'snapper.futures'], read_only: false })
    ).toBe(true)
    expect(
      consentApprovable({ scopes: ['snapper.read', 'snapper.futures'], read_only: true })
    ).toBe(false)
    expect(
      consentApprovable({
        scopes: [
          'snapper.read',
          'snapper.account.read',
          'snapper.propose',
          'snapper.trade',
          'snapper.review.write',
          'snapper.research.write',
          'offline_access',
        ],
        read_only: false,
      })
    ).toBe(true)
    expect(consentApprovable({ scopes: ['snapper.read'], read_only: false })).toBe(false)
  })

  it('names whole minutes and never more than there are, except for the last one', () => {
    expect(accessMinutes({ access_expires_in: 900 })).toBe(15)
    expect(accessMinutes({ access_expires_in: 119 })).toBe(1)
    expect(accessMinutes({ access_expires_in: 30 })).toBe(1)
  })

  it('accepts only the redirect forms the backend can register', () => {
    expect(safeRedirectTarget('https://client.example/cb?code=x&state=y')).toBe(
      'https://client.example/cb?code=x&state=y'
    )
    expect(safeRedirectTarget('http://127.0.0.1:8080/cb')).toBe('http://127.0.0.1:8080/cb')
    expect(safeRedirectTarget('http://localhost/cb')).toBe('http://localhost/cb')
    expect(safeRedirectTarget('http://LOCALHOST:3000/cb')).toBe('http://localhost:3000/cb')
    expect(safeRedirectTarget('http://[::1]:9000/cb')).toBe('http://[::1]:9000/cb')
    expect(safeRedirectTarget('http://client.example/cb')).toBeNull()
    expect(safeRedirectTarget('http://127.0.0.2/cb')).toBeNull()
    expect(safeRedirectTarget('http://0.0.0.0/cb')).toBeNull()
    expect(safeRedirectTarget('https://client.example/cb#fragment')).toBeNull()
    expect(safeRedirectTarget('https://user@client.example/cb')).toBeNull()
    expect(safeRedirectTarget('https://:pass@client.example/cb')).toBeNull()
    expect(safeRedirectTarget('ftp://client.example/cb')).toBeNull()
    expect(safeRedirectTarget('javascript:alert(1)')).toBeNull()
    expect(safeRedirectTarget('/relative')).toBeNull()
    expect(safeRedirectTarget(42)).toBeNull()
  })

  it('classifies structured consent errors and falls back safely', () => {
    expect(classifyConsentError(apiError(400, { error_code: 'consent_request_invalid' }))).toBe(
      'invalid_request'
    )
    expect(classifyConsentError(apiError(400, { error_code: 'consent_scope_invalid' }))).toBe(
      'invalid_request'
    )
    expect(classifyConsentError(apiError(403, { error_code: 'consent_access_denied' }))).toBe(
      'access_denied'
    )
    expect(classifyConsentError(apiError(409, { error_code: 'grant_replacement_required' }))).toBe(
      'replacement_required'
    )
    expect(classifyConsentError(apiError(503))).toBe('disabled')
    expect(classifyConsentError(apiError(403, 'Forbidden'))).toBe('access_denied')
    expect(classifyConsentError(apiError(400, { error_code: 'something_else' }))).toBe('unknown')
    expect(classifyConsentError(apiError(500, { error_code: 7 }))).toBe('unknown')
    expect(classifyConsentError(apiError(500, null))).toBe('unknown')
    expect(classifyConsentError(new Error('network'))).toBe('unknown')
  })

  it('loads the consent payload with the capability only in a request header', async () => {
    const details = {
      client_name: 'Claude',
      scopes: ['snapper.read'],
      resource: 'https://snapper.ch/api/mcp',
      operators: [],
      read_only: true,
      expires_in: 600,
      can_stay_connected: true,
      access_expires_in: 900,
    }

    requestJSON.mockResolvedValue({ type: 'mcp_oauth_consent_request', payload: details })

    await expect(fetchConsent('opaque-1')).resolves.toEqual(details)
    expect(requestJSON).toHaveBeenCalledWith('/api/mcp-oauth/consent', {
      method: 'GET',
      headers: { 'X-MCP-OAuth-Request': 'opaque-1' },
    })
  })

  it('posts approve and deny commands and returns the validated redirect', async () => {
    postJSON.mockResolvedValue({ payload: { redirect_to: 'https://client.example/cb' } })

    await expect(
      approveConsent({
        request: 'r',
        operatorPublicId: 'op-1',
        replaceExistingGrant: true,
        stayConnected: true,
      })
    ).resolves.toBe('https://client.example/cb')
    expect(postJSON).toHaveBeenCalledWith('/api/mcp-oauth/consent/approve', {
      oauth_request: 'r',
      operator_public_id: 'op-1',
      replace_existing_grant: true,
      stay_connected: true,
    })

    await approveConsent({
      request: 'r',
      operatorPublicId: 'op-1',
      replaceExistingGrant: false,
      stayConnected: false,
    })
    expect(postJSON).toHaveBeenLastCalledWith('/api/mcp-oauth/consent/approve', {
      oauth_request: 'r',
      operator_public_id: 'op-1',
      replace_existing_grant: false,
    })

    await expect(denyConsent('r', null)).resolves.toBe('https://client.example/cb')
    expect(postJSON).toHaveBeenLastCalledWith('/api/mcp-oauth/consent/deny', {
      oauth_request: 'r',
      operator_public_id: null,
    })
  })

  it('refuses to return an unsafe redirect from the backend', async () => {
    postJSON.mockResolvedValue({ payload: { redirect_to: 'javascript:alert(1)' } })

    await expect(denyConsent('r', null)).rejects.toThrow('consent_redirect_invalid')
  })
})
