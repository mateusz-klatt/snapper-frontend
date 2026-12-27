import { APIError } from './error'

const REFUSAL_MESSAGE_KEYS = {
  live_strategy_exposed: 'liveGuard.exposed',
  live_strategy_exposure_unavailable: 'liveGuard.unknown',
} as const

type LiveGuardMessageKey = (typeof REFUSAL_MESSAGE_KEYS)[keyof typeof REFUSAL_MESSAGE_KEYS]

/**
 * Translation key for a refused stop of a live strategy, or `null` for any other error.
 *
 * The server refuses while the strategy holds a position, has a working order,
 * or while neither could be read. The keys live in the `common` namespace.
 */
export function liveGuardMessageKey(error: unknown): LiveGuardMessageKey | null {
  if (!(error instanceof APIError) || error.status !== 409) return null

  const code = (error.details as { error_code?: unknown } | undefined)?.error_code

  if (code === 'live_strategy_exposed' || code === 'live_strategy_exposure_unavailable') {
    return REFUSAL_MESSAGE_KEYS[code]
  }

  return null
}

/** Query suffix that carries an accepted live guard override. */
export const liveGuardQuery = (override: boolean): string =>
  override ? '?override_live_guard=true' : ''
