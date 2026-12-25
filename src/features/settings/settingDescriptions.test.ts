import { describe, expect, it } from 'vitest'
import i18n from '../../i18n/config'
import { resolveSettingDescription } from './settingDescriptions'

describe('resolveSettingDescription', () => {
  it('localizes known static setting keys in Polish and English', () => {
    const tPl = i18n.getFixedT('pl', 'settings')
    const tEn = i18n.getFixedT('en', 'settings')

    expect(
      resolveSettingDescription(
        'live_wallet_settlement_delay_seconds',
        'Seconds after a Kraken order report before an account snapshot can confirm it.',
        tPl
      )
    ).toBe(
      'Liczba sekund po raporcie zlecenia Kraken, zanim migawka konta będzie mogła je potwierdzić.'
    )

    expect(resolveSettingDescription('live_max_order_notional_eur', null, tEn)).toBe(
      'Maximum EUR notional value per live order.'
    )
  })

  it('localizes dynamic egress tunnel and process configuration setting keys', () => {
    const tPl = i18n.getFixedT('pl', 'settings')

    expect(resolveSettingDescription('egress_tunnel_eu1', 'raw', tPl)).toBe(
      'Deskryptor konfiguracji wyjściowego tunelu WireGuard eu1.'
    )
    expect(resolveSettingDescription('egress_tunnel_eu1_private_key', 'raw', tPl)).toBe(
      'Zaszyfrowany klucz prywatny WireGuard dla tunelu wyjściowego eu1.'
    )
    expect(resolveSettingDescription('egress_tunnel_eu1_preshared_key', 'raw', tPl)).toBe(
      'Zaszyfrowany klucz współdzielony WireGuard dla tunelu wyjściowego eu1.'
    )
    expect(resolveSettingDescription('egress_tunnel__private_key', 'raw', tPl)).toBe(
      'Deskryptor konfiguracji wyjściowego tunelu WireGuard _private_key.'
    )
    expect(resolveSettingDescription('egress_tunnel__preshared_key', 'raw', tPl)).toBe(
      'Deskryptor konfiguracji wyjściowego tunelu WireGuard _preshared_key.'
    )
    expect(resolveSettingDescription('process_trader_coordinator', 'raw', tPl)).toBe(
      'Konfiguracja uruchomieniowa i parametry startowe procesu trader_coordinator.'
    )
  })

  it('falls back to operator description or null for custom or bare-prefix keys', () => {
    const tPl = i18n.getFixedT('pl', 'settings')

    expect(resolveSettingDescription('egress_tunnel_', 'Custom tunnel prefix', tPl)).toBe(
      'Custom tunnel prefix'
    )
    expect(resolveSettingDescription('process_', 'Custom process prefix', tPl)).toBe(
      'Custom process prefix'
    )
    expect(resolveSettingDescription('custom.key', 'Custom note', tPl)).toBe('Custom note')
    expect(resolveSettingDescription('custom.empty', '', tPl)).toBeNull()
    expect(resolveSettingDescription('custom.null', null, tPl)).toBeNull()
    expect(resolveSettingDescription('custom.undef', undefined, tPl)).toBeNull()
  })
})
