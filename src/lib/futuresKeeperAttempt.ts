import { useRef, useState } from 'react'
import { z } from 'zod'
import {
  FuturesKeeperBindingViewSchema,
  FuturesKeeperLiveCloseBodySchema,
  FuturesKeeperLiveOpenBodySchema,
} from './schemas/api.generated.zod'
import type {
  FuturesKeeperBindingView,
  FuturesKeeperLiveCloseBody,
  FuturesKeeperLiveOpenBody,
} from '../types/api'

type KeeperBody = FuturesKeeperLiveOpenBody | FuturesKeeperLiveCloseBody
type Attempt<Body extends KeeperBody> = Readonly<{
  binding: FuturesKeeperBindingView
  body: Body
}>
type Journal<Body extends KeeperBody> =
  | { readonly available: true; readonly attempt: Attempt<Body> | null }
  | { readonly available: false; readonly attempt: null }

const STORAGE_PREFIX = 'snapper:futures-keeper:attempt:v1:'
const SERVER_REFERENCE_MAX_AGE_MS = 5 * 60 * 1000
const UNAVAILABLE = { available: false, attempt: null } as const

const matchesPin = (body: KeeperBody, binding: FuturesKeeperBindingView): boolean =>
  body.wallet_public_id === binding.wallet_public_id &&
  body.credential_public_id === binding.credential_public_id &&
  body.credential_timestamp === binding.credential_timestamp &&
  body.identity_proof_public_id === binding.identity_proof_public_id

export const matchesKeeperAccount = (
  original: FuturesKeeperBindingView,
  current: FuturesKeeperBindingView | null
): boolean =>
  original.wallet_public_id === current?.wallet_public_id &&
  original.native_account_id === current.native_account_id &&
  original.environment === current.environment

export const openLookupAvailableAt = (attempt: Attempt<FuturesKeeperLiveOpenBody>): Date =>
  new Date(Date.parse(attempt.body.reference_price_at) + SERVER_REFERENCE_MAX_AGE_MS + 1)

/** Match the server's stale-reference check, which follows its read-only replay lookup. */
export const isLookupOnlyOpenReplay = (
  attempt: Attempt<FuturesKeeperLiveOpenBody>,
  serverTime: string
): boolean => Date.parse(serverTime) >= openLookupAvailableAt(attempt).getTime()

const openSchema = z
  .strictObject({
    binding: FuturesKeeperBindingViewSchema,
    body: FuturesKeeperLiveOpenBodySchema,
  })
  .refine(
    ({ body, binding }) =>
      body.confirmed_real_money === true &&
      matchesPin(body, binding) &&
      z.iso.datetime().safeParse(body.reference_price_at).success
  )

const closeSchema = z
  .strictObject({
    binding: FuturesKeeperBindingViewSchema,
    body: FuturesKeeperLiveCloseBodySchema,
  })
  .refine(({ body, binding }) => body.confirmed_close === true && matchesPin(body, binding))

const readJournal = <Body extends KeeperBody>(
  key: string,
  schema: z.ZodType<Attempt<Body>>
): Journal<Body> => {
  try {
    const raw = localStorage.getItem(key)

    return {
      available: true,
      attempt: raw === null ? null : schema.parse(JSON.parse(raw)),
    }
  } catch {
    return UNAVAILABLE
  }
}

const useAttemptJournal = <Body extends KeeperBody>(
  key: string,
  schema: z.ZodType<Attempt<Body>>
) => {
  const [journal, setJournal] = useState(() => readJournal(key, schema))
  const submitting = useRef(false)

  const begin = (candidate: Attempt<Body>): boolean => {
    if (submitting.current) return false

    const existing = readJournal(key, schema)

    if (
      !existing.available ||
      existing.attempt?.body.idempotency_key !== journal.attempt?.body.idempotency_key
    ) {
      setJournal(existing)

      return false
    }

    try {
      const validated = schema.parse(candidate)

      if (
        existing.attempt !== null &&
        JSON.stringify(validated) !== JSON.stringify(existing.attempt)
      ) {
        setJournal(existing)

        return false
      }

      const attempt = existing.attempt ?? validated

      if (existing.attempt === null) localStorage.setItem(key, JSON.stringify(attempt))
      submitting.current = true
      setJournal({ available: true, attempt })

      return true
    } catch {
      setJournal(UNAVAILABLE)

      return false
    }
  }

  const end = (candidate: Attempt<Body>, resolved: boolean): void => {
    try {
      const existing = readJournal(key, schema)

      if (resolved && existing.attempt?.body.idempotency_key === candidate.body.idempotency_key) {
        localStorage.removeItem(key)
      }

      setJournal(readJournal(key, schema))
    } catch {
      setJournal(UNAVAILABLE)
    } finally {
      submitting.current = false
    }
  }

  return { ...journal, begin, end }
}

export const useFuturesKeeperOpenAttempt = (ownerId: string) =>
  useAttemptJournal(`${STORAGE_PREFIX}${ownerId}:open`, openSchema)

export const useFuturesKeeperCloseAttempt = (ownerId: string, parentOpenId: string) =>
  useAttemptJournal(
    `${STORAGE_PREFIX}${ownerId}:close:${parentOpenId}`,
    closeSchema.refine(({ body }) => body.parent_open_public_id === parentOpenId)
  )
