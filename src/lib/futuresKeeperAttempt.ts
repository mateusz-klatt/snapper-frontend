import { useRef, useState } from 'react'
import { z } from 'zod'
import { FuturesKeeperBindingViewSchema } from './schemas/api.generated.zod'
import type {
  FuturesKeeperBindingView,
  FuturesKeeperLiveCloseBody,
  FuturesKeeperLiveOpenBody,
} from '../types/api'

type OpenAttemptBody = Omit<FuturesKeeperLiveOpenBody, 'confirmation_proof'>
type CloseAttemptBody = Omit<FuturesKeeperLiveCloseBody, 'confirmation_proof'>
type KeeperBody = OpenAttemptBody | CloseAttemptBody
type Attempt<Body extends KeeperBody> = Readonly<{
  binding: FuturesKeeperBindingView
  body: Body
  expires_at: string
}>

export type FuturesKeeperOpenAttempt = Attempt<OpenAttemptBody>
type Journal<Body extends KeeperBody> =
  | { readonly available: true; readonly attempt: Attempt<Body> | null }
  | { readonly available: false; readonly attempt: null }

const STORAGE_PREFIX = 'snapper:futures-keeper:attempt:v1:'
const UNAVAILABLE = { available: false, attempt: null } as const

const matchesPin = (body: OpenAttemptBody, binding: FuturesKeeperBindingView): boolean =>
  body.wallet_public_id === binding.wallet_public_id &&
  body.credential_public_id === binding.credential_public_id &&
  body.credential_timestamp === binding.credential_timestamp &&
  body.identity_proof_public_id === binding.identity_proof_public_id

export const matchesKeeperAccount = (
  original: Pick<
    FuturesKeeperBindingView,
    'wallet_public_id' | 'native_account_id' | 'environment'
  >,
  current: FuturesKeeperBindingView | null
): boolean =>
  original.wallet_public_id === current?.wallet_public_id &&
  original.native_account_id === current.native_account_id &&
  original.environment === current.environment

const openSchema = z
  .strictObject({
    binding: FuturesKeeperBindingViewSchema,
    body: z.strictObject({
      wallet_public_id: z.string(),
      credential_public_id: z.string(),
      credential_timestamp: z.string(),
      identity_proof_public_id: z.string(),
      instrument: z.enum(['BTC-USD-PERP', 'ETH-USD-PERP']),
      side: z.enum(['buy', 'sell']),
      size: z.string(),
      reference_price: z.string(),
      reference_price_at: z.iso.datetime(),
      valid_for_seconds: z.number().int(),
      idempotency_key: z.string().min(1),
      confirmed_real_money: z.literal(true),
    }),
    expires_at: z.iso.datetime(),
  })
  .refine(({ body, binding }) => matchesPin(body, binding))

const closeSchema = z
  .strictObject({
    binding: FuturesKeeperBindingViewSchema,
    body: z.object({
      wallet_public_id: z.string(),
      parent_open_public_id: z.string(),
      idempotency_key: z.string().min(1),
      confirmed_close: z.literal(true),
    }),
    expires_at: z.iso.datetime(),
  })
  .refine(({ body, binding }) => body.wallet_public_id === binding.wallet_public_id)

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

  const attemptWrite = (candidate: Attempt<Body>): 'started' | 'unavailable' | 'conflict' => {
    if (submitting.current) return 'conflict'

    const existing = readJournal(key, schema)

    if (!existing.available) {
      setJournal(existing)

      return 'unavailable'
    }

    if (existing.attempt?.body.idempotency_key !== journal.attempt?.body.idempotency_key) {
      setJournal(existing)

      return 'conflict'
    }

    try {
      const validated = schema.parse(candidate)

      if (
        existing.attempt !== null &&
        JSON.stringify(validated) !== JSON.stringify(existing.attempt)
      ) {
        setJournal(existing)

        return 'conflict'
      }

      const attempt = existing.attempt ?? validated

      if (existing.attempt === null) localStorage.setItem(key, JSON.stringify(attempt))
      submitting.current = true
      setJournal({ available: true, attempt })

      return 'started'
    } catch {
      setJournal(UNAVAILABLE)

      return 'unavailable'
    }
  }

  const begin = (candidate: Attempt<Body>): boolean => attemptWrite(candidate) === 'started'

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

  return { ...journal, begin, attemptWrite, end }
}

export const useFuturesKeeperOpenAttempt = (ownerId: string) =>
  useAttemptJournal(`${STORAGE_PREFIX}${ownerId}:open`, openSchema)

export const useFuturesKeeperCloseAttempt = (ownerId: string, parentOpenId: string) =>
  useAttemptJournal(
    `${STORAGE_PREFIX}${ownerId}:close:${parentOpenId}`,
    closeSchema.refine(({ body }) => body.parent_open_public_id === parentOpenId)
  )
