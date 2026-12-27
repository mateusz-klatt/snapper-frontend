import type { TFunction } from 'i18next'
import type { AlertEventInfo } from '../../types/api'

const ALERTS_NAMESPACE_PREFIX = 'alerts.'

type TokenKeys = ReadonlyMap<string, string>

const SIDE_KEYS: TokenKeys = new Map([
  ['buy', 'argument.side.buy'],
  ['sell', 'argument.side.sell'],
])
const REASON_KEYS: TokenKeys = new Map([
  ['unknown reason', 'argument.reason.unknown'],
  ['ambiguous venue response', 'argument.reason.ambiguous'],
])
const DRIFT_REASON_KEYS: TokenKeys = new Map([['matched', 'argument.reason.matched']])
const STATUS_KEYS: TokenKeys = new Map([
  ['healthy', 'argument.status.healthy'],
  ['warning', 'argument.status.warning'],
  ['error', 'argument.status.error'],
])
const HALT_KEYS: TokenKeys = new Map([
  ['none', 'argument.halt.none'],
  ['none confirmed', 'argument.halt.none_confirmed'],
  ['pending', 'argument.halt.pending'],
  ['unknown', 'argument.halt.unknown'],
])
const HALT_LIST_SLOTS: ReadonlyMap<string, ReadonlySet<number>> = new Map([
  ['body.live_halt_protection_known', new Set([0, 1])],
  ['body.live_halt_protection_known_kept', new Set([0, 1, 2])],
  ['body.live_halt_protection_incomplete', new Set([1])],
  ['body.live_halt_protection_incomplete_kept', new Set([1, 2])],
  ['body.live_halt_protection_partial', new Set([0, 2])],
  ['body.live_halt_protection_partial_kept', new Set([0, 2, 3])],
])
const HALT_REMAINDER_PATTERN = /^(?:([\s\S]*) )?\(\+(\d+) more\)$/
const UNRESOLVED_SLOT_PATTERN = /\{\{(\d+)\}\}/g
const ARGUMENT_KEYS: ReadonlyMap<string, ReadonlyMap<number, TokenKeys>> = new Map([
  ['body.order_fill_full', new Map([[0, SIDE_KEYS]])],
  ['body.order_fill_full_quoted', new Map([[0, SIDE_KEYS]])],
  [
    'body.order_rejected',
    new Map([
      [0, SIDE_KEYS],
      [3, REASON_KEYS],
    ]),
  ],
  [
    'body.margin_warning',
    new Map([
      [0, SIDE_KEYS],
      [3, REASON_KEYS],
    ]),
  ],
  [
    'body.order_unknown',
    new Map([
      [0, SIDE_KEYS],
      [3, REASON_KEYS],
    ]),
  ],
  [
    'body.order_unknown_unresolved',
    new Map([
      [0, SIDE_KEYS],
      [3, REASON_KEYS],
    ]),
  ],
  ['body.order_cancel_unknown', new Map([[2, REASON_KEYS]])],
  ['body.order_manual_check', new Map([[0, SIDE_KEYS]])],
  ['body.portfolio_drift_resolved_reason', new Map([[2, DRIFT_REASON_KEYS]])],
  [
    'body.live_halt_protection_known',
    new Map([
      [0, HALT_KEYS],
      [1, HALT_KEYS],
    ]),
  ],
  [
    'body.live_halt_protection_known_kept',
    new Map([
      [0, HALT_KEYS],
      [1, HALT_KEYS],
    ]),
  ],
  [
    'body.live_halt_protection_incomplete',
    new Map([
      [0, HALT_KEYS],
      [1, HALT_KEYS],
    ]),
  ],
  [
    'body.live_halt_protection_incomplete_kept',
    new Map([
      [0, HALT_KEYS],
      [1, HALT_KEYS],
    ]),
  ],
  [
    'body.live_halt_protection_partial',
    new Map([
      [1, HALT_KEYS],
      [2, HALT_KEYS],
    ]),
  ],
  [
    'body.live_halt_protection_partial_kept',
    new Map([
      [1, HALT_KEYS],
      [2, HALT_KEYS],
    ]),
  ],
  ['body.critical_system_error', new Map([[2, STATUS_KEYS]])],
])

/**
 * Build the `{ "0": "...", "1": "..." }` arg map i18next expects when
 * a template uses positional placeholders (`{{0}}`, `{{1}}`, …).
 *
 * Web Phase E sends raw `string[]` over the wire (matches Phase D
 * backend's `_extract_loc_pair` output), so the resolver indexes each
 * arg into its zero-based position.
 */
function argsToObject(args: readonly string[] | null | undefined): Record<string, string> {
  if (!args || args.length === 0) return {}
  const out: Record<string, string> = {}

  args.forEach((value, index) => {
    out[index.toString()] = value
  })

  return out
}

function localizeHaltRemainder(value: string, t: TFunction<'alerts'>): string {
  const match = HALT_REMAINDER_PATTERN.exec(value)

  if (!match) return value
  const prefix = match[1]
  const count = match[2] as string
  const more = t('argument.halt.more_count' as never, {
    '0': count,
    defaultValue: `(+${count} more)`,
  })

  return prefix !== undefined ? `${prefix} ${more}` : more
}

function templateAcceptsArgCount(template: string, argCount: number): boolean {
  for (const match of template.matchAll(UNRESOLVED_SLOT_PATTERN)) {
    if (Number(match[1]) >= argCount) {
      return false
    }
  }

  return true
}

function argLength(args: readonly string[] | null | undefined): number {
  return args ? args.length : 0
}

/** Translate recognized semantic tokens while leaving the wire arguments intact. */
function localizedBodyArgs(
  key: string,
  args: readonly string[] | null | undefined,
  t: TFunction<'alerts'>
): Record<string, string> {
  const out = argsToObject(args)

  for (const index of HALT_LIST_SLOTS.get(key) ?? []) {
    const value = out[index.toString()]

    if (value !== undefined) {
      out[index.toString()] = localizeHaltRemainder(value, t)
    }
  }

  for (const [index, tokenKeys] of ARGUMENT_KEYS.get(key) ?? []) {
    const value = out[index.toString()]

    if (value === undefined) continue
    const argumentKey = tokenKeys.get(value.toLowerCase())

    if (argumentKey !== undefined) {
      out[index.toString()] = t(argumentKey as never, { defaultValue: value })
    }
  }

  return out
}

/**
 * Strip the iOS `alerts.` prefix from a wire `loc_key`.
 *
 * The wire keys (matching the iOS xcstrings catalog) all start with
 * `alerts.`, but the frontend catalog file IS the alerts namespace
 * (loaded via `useTranslation('alerts')`), so the runtime key has
 * the prefix removed. Keys without the prefix are returned unchanged
 * (defensive — covers a future contract where the prefix is dropped
 * upstream).
 */
function stripAlertsNamespace(locKey: string): string {
  return locKey.startsWith(ALERTS_NAMESPACE_PREFIX)
    ? locKey.slice(ALERTS_NAMESPACE_PREFIX.length)
    : locKey
}

/**
 * Resolve the alert title via the in-app i18n catalog when the row
 * carries a Phase D `title_loc_key`; otherwise return the server-
 * rendered `alert.title` (which was already localized server-side
 * against the caller's `user.default_language`).
 *
 * The `defaultValue` chain returns `alert.title` whenever i18next
 * cannot resolve the key — covers legacy rows, catalog misses, and
 * unknown languages. Mirrors iOS `AlertEventInfo.displayTitle(in:)`.
 *
 * @param alert Wire row from `/api/alerts/history`.
 * @param t i18next translator scoped to the `'alerts'` namespace.
 */
export function resolveAlertTitle(alert: AlertEventInfo, t: TFunction<'alerts'>): string {
  if (alert.title_loc_key === null || alert.title_loc_key === undefined) {
    return alert.title
  }

  const argCount = argLength(alert.title_loc_args)
  const namespacedKey = stripAlertsNamespace(alert.title_loc_key)
  const template = t(namespacedKey as never, { defaultValue: '', skipInterpolation: true })

  if (template === '' || !templateAcceptsArgCount(template, argCount)) {
    return alert.title
  }

  const argsMap = argsToObject(alert.title_loc_args)

  return t(namespacedKey as never, { ...argsMap, defaultValue: alert.title })
}

/**
 * Body counterpart to {@link resolveAlertTitle}. Same fallback chain.
 */
export function resolveAlertBody(alert: AlertEventInfo, t: TFunction<'alerts'>): string {
  if (alert.body_loc_key === null || alert.body_loc_key === undefined) {
    return alert.body
  }

  const argCount = argLength(alert.body_loc_args)
  const namespacedKey = stripAlertsNamespace(alert.body_loc_key)
  const template = t(namespacedKey as never, { defaultValue: '', skipInterpolation: true })

  if (template === '' || !templateAcceptsArgCount(template, argCount)) {
    return alert.body
  }

  const argsMap = localizedBodyArgs(namespacedKey, alert.body_loc_args, t)

  return t(namespacedKey as never, { ...argsMap, defaultValue: alert.body })
}
