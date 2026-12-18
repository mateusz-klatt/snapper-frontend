import { parseInstrument } from '../../components/InstrumentIcon/parseInstrument'
import { formatNumber } from '../../lib/utils'
import type { Signal } from '../../types/entities'
import { formatQuoted } from '../positions/instrumentQuote'

type TargetDirection = 'long' | 'short' | 'flat'

export function targetDirection(signal: Signal): TargetDirection {
  if (signal.strength === 0) return 'flat'

  return signal.side === 'buy' ? 'long' : 'short'
}

function signalUnits(signal: Signal) {
  const { base, quote } = parseInstrument(signal.instrument.replace('/', '-'), signal.exchange)

  return quote && !quote.includes('-') ? { base, quote } : { base: '', quote: '' }
}

export function signalPrice(signal: Signal, price: number): string {
  return formatQuoted(price, signalUnits(signal).quote)
}

export function targetQuantity(signal: Signal): string {
  const { base } = signalUnits(signal)
  const quantity = formatNumber(Math.abs(signal.strength), {
    maximumSignificantDigits: 17,
    useGrouping: false,
  })

  return base ? `${quantity} ${base}` : quantity
}
