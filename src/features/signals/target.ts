import { formatNumber } from '../../lib/utils'
import type { Signal } from '../../types/entities'
import { quoteCurrency } from '../positions/instrumentQuote'

type TargetDirection = 'long' | 'short' | 'flat'

export function targetDirection(signal: Signal): TargetDirection {
  if (signal.strength === 0) return 'flat'

  return signal.side === 'buy' ? 'long' : 'short'
}

export function targetQuantity(signal: Signal): string {
  const quote = quoteCurrency(signal.instrument)
  const quantity = formatNumber(signal.strength, {
    maximumSignificantDigits: 17,
    useGrouping: false,
  })

  if (!quote) return quantity

  return `${quantity} ${signal.instrument.slice(0, -quote.length - 1)}`
}
