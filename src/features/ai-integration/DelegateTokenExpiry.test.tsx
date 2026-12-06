import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { DelegateTokenExpiry } from './DelegateTokenExpiry'
import { TOKEN_EXPIRY_WARNING_MS, tokenExpiryState } from './tokenExpiry'

const NOW = Date.parse('2026-12-06T12:00:00Z')
const iso = (ms: number): string => new Date(ms).toISOString()
const ROTATE_HINT =
  'To replace the token, create a new delegate, move your MCP client to its token, then revoke this delegate.'

describe('tokenExpiryState', () => {
  it('classifies every state at the window boundaries', () => {
    expect(tokenExpiryState(false, iso(NOW - 1000), NOW)).toBe('inactive')
    expect(tokenExpiryState(true, null, NOW)).toBe('none')
    expect(tokenExpiryState(true, undefined, NOW)).toBe('none')
    expect(tokenExpiryState(true, 'not-a-date', NOW)).toBe('none')
    expect(tokenExpiryState(true, iso(NOW), NOW)).toBe('expired')
    expect(tokenExpiryState(true, iso(NOW + 1000), NOW)).toBe('soon')
    expect(tokenExpiryState(true, iso(NOW + TOKEN_EXPIRY_WARNING_MS), NOW)).toBe('soon')
    expect(tokenExpiryState(true, iso(NOW + TOKEN_EXPIRY_WARNING_MS + 1000), NOW)).toBe('ok')
  })
})

describe('DelegateTokenExpiry', () => {
  it('shows a dash for a revoked delegate', () => {
    render(<DelegateTokenExpiry isActive={false} expiresAt={iso(NOW - 1000)} nowMs={NOW} />)
    expect(screen.getByText('—')).toBeInTheDocument()
    expect(screen.queryByText('Expired')).not.toBeInTheDocument()
  })

  it('explains a missing token without claiming it expired', () => {
    render(<DelegateTokenExpiry isActive expiresAt={null} nowMs={NOW} />)
    const hint = 'No unrevoked access token is recorded, for example for an OAuth-only delegate.'
    const cell = screen.getByText('No token')

    expect(cell).toHaveAttribute('title', hint)
    expect(screen.getByText(hint)).toHaveClass('sr-only')
    expect(screen.queryByText('Expired')).not.toBeInTheDocument()
  })

  it('shows only the date for a token far from expiry', () => {
    render(<DelegateTokenExpiry isActive expiresAt={iso(NOW + 30 * 86400000)} nowMs={NOW} />)
    expect(screen.queryByText('Expires soon')).not.toBeInTheDocument()
    expect(screen.queryByText(ROTATE_HINT)).not.toBeInTheDocument()
    expect(screen.getByText(/2027/)).toBeInTheDocument()
  })

  it('warns with the rotate path inside the 7-day window', () => {
    render(<DelegateTokenExpiry isActive expiresAt={iso(NOW + 2 * 86400000)} nowMs={NOW} />)
    const badge = screen.getByText('Expires soon')

    expect(badge.className).toContain('bg-warning-50')
    expect(badge.closest('[title]')).toHaveAttribute('title', ROTATE_HINT)
    expect(screen.getByText(ROTATE_HINT)).toHaveClass('sr-only')
  })

  it('marks an expired token with a destructive badge and the rotate path', () => {
    render(<DelegateTokenExpiry isActive expiresAt={iso(NOW - 86400000)} nowMs={NOW} />)
    const badge = screen.getByText('Expired')

    expect(badge.className).toContain('bg-loss-50')
    expect(screen.getByText(ROTATE_HINT)).toHaveClass('sr-only')
    expect(badge.closest('[title]')).toHaveAttribute('title', ROTATE_HINT)
  })

  it('defaults the clock to the current time', () => {
    render(<DelegateTokenExpiry isActive expiresAt={iso(Date.now() - 60000)} />)
    expect(screen.getByText('Expired')).toBeInTheDocument()
  })
})
