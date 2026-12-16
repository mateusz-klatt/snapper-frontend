export const TOKEN_EXPIRY_WARNING_MS = 7 * 24 * 60 * 60 * 1000

export type TokenExpiryState = 'inactive' | 'none' | 'expired' | 'soon' | 'ok'

export function tokenExpiryState(
  isActive: boolean,
  expiresAt: string | null | undefined,
  nowMs: number
): TokenExpiryState {
  if (!isActive) return 'inactive'

  if (!expiresAt) return 'none'

  const expiresMs = new Date(expiresAt).getTime()

  if (!Number.isFinite(expiresMs)) return 'none'

  if (expiresMs <= nowMs) return 'expired'

  if (expiresMs - nowMs <= TOKEN_EXPIRY_WARNING_MS) return 'soon'

  return 'ok'
}
