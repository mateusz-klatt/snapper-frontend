import { describe, expect, it } from 'vitest'
import i18n from '../../i18n/config'
import { translateProcessDescription } from './processDescriptions'

describe('translateProcessDescription', () => {
  it('returns empty string for empty description', () => {
    const t = i18n.getFixedT('pl', 'processes')

    expect(translateProcessDescription('', t)).toBe('')
  })

  it('localizes known static process descriptions in Polish and keeps English canonical text', () => {
    const tPl = i18n.getFixedT('pl', 'processes')
    const tEn = i18n.getFixedT('en', 'processes')

    expect(translateProcessDescription('Trading coordinator', tPl)).toBe('Koordynator handlu')
    expect(translateProcessDescription('Trading coordinator', tEn)).toBe('Trading coordinator')
    expect(translateProcessDescription('ZeroMQ XPUB/XSUB message broker', tPl)).toBe(
      'Broker komunikatów ZeroMQ XPUB/XSUB'
    )
    expect(
      translateProcessDescription('Kraken Equities (FCM Futures) market data feed publisher', tPl)
    ).toBe('Publikator strumienia danych rynkowych Kraken Equities (FCM Futures)')
  })

  it('localizes dynamic per-wallet executor notes and leaves malformed variants untouched', () => {
    const tPl = i18n.getFixedT('pl', 'processes')

    expect(
      translateProcessDescription(
        'Per-wallet executor for exchange=kraken wallet=01975a8b-3c7d',
        tPl
      )
    ).toBe('Wykonawca portfela dla giełdy=kraken portfel=01975a8b-3c7d')

    expect(translateProcessDescription('Per-wallet executor for exchange= wallet=abc', tPl)).toBe(
      'Per-wallet executor for exchange= wallet=abc'
    )
    expect(translateProcessDescription('Per-wallet executor for exchange=kraken', tPl)).toBe(
      'Per-wallet executor for exchange=kraken'
    )
    expect(
      translateProcessDescription('Per-wallet executor for exchange=kraken wallet=', tPl)
    ).toBe('Per-wallet executor for exchange=kraken wallet=')
    expect(
      translateProcessDescription('Per-wallet executor for exchange=kra ken wallet=abc', tPl)
    ).toBe('Per-wallet executor for exchange=kra ken wallet=abc')
    expect(
      translateProcessDescription('Per-wallet executor for exchange=kraken wallet=a bc', tPl)
    ).toBe('Per-wallet executor for exchange=kraken wallet=a bc')
  })

  it('localizes dynamic strategy process descriptions and preserves custom notes', () => {
    const tPl = i18n.getFixedT('pl', 'processes')

    expect(
      translateProcessDescription('Strategy: DailyAverageTrend (daily_average_trend_btc_eur)', tPl)
    ).toBe('Strategia: DailyAverageTrend (daily_average_trend_btc_eur)')

    expect(translateProcessDescription('Strategy: MissingParens', tPl)).toBe(
      'Strategy: MissingParens'
    )
    expect(translateProcessDescription('Strategy: (no_class)', tPl)).toBe('Strategy: (no_class)')
    expect(translateProcessDescription('Strategy: MyClass ()', tPl)).toBe('Strategy: MyClass ()')
    expect(translateProcessDescription('Strategy: Bad Class (foo)', tPl)).toBe(
      'Strategy: Bad Class (foo)'
    )
    expect(translateProcessDescription('Custom operator note', tPl)).toBe('Custom operator note')
  })
})
