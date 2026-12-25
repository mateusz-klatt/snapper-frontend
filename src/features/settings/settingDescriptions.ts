import type { TFunction } from 'i18next'

type StaticSettingDescriptionKey =
  | 'item.descriptions.uiOrigin'
  | 'item.descriptions.marketPersistTicks'
  | 'item.descriptions.marketPersistTrades'
  | 'item.descriptions.marketPersistCandles'
  | 'item.descriptions.marketPersistExtra'
  | 'item.descriptions.marketPersistExclude'
  | 'item.descriptions.marketStatsPairs'
  | 'item.descriptions.liveTradingMode'
  | 'item.descriptions.liveCapReductionExemptionEnabled'
  | 'item.descriptions.liveMaxOrderNotionalEur'
  | 'item.descriptions.liveMarketOrderNotionalBuffer'
  | 'item.descriptions.liveWalletMaxExposureEur'
  | 'item.descriptions.liveWalletSettlementDelaySeconds'
  | 'item.descriptions.liveWalletLossLimitEur'
  | 'item.descriptions.riskMaxLeverage'
  | 'item.descriptions.riskMaxDrawdown'
  | 'item.descriptions.riskRPerTrade'
  | 'item.descriptions.maxAiDelegatesPerOwner'
  | 'item.descriptions.maxAiResearchersPerOwner'
  | 'item.descriptions.geminiApiKey'
  | 'item.descriptions.kimiApiKey'
  | 'item.descriptions.polygonApiKey'
  | 'item.descriptions.apnsBundleId'
  | 'item.descriptions.apnsEnvironment'
  | 'item.descriptions.apnsIssuedAt'
  | 'item.descriptions.apnsKeyId'
  | 'item.descriptions.apnsKeyName'
  | 'item.descriptions.apnsKeyRestriction'
  | 'item.descriptions.apnsPrivateKeyP8Base64'
  | 'item.descriptions.apnsTeamId'
  | 'item.descriptions.apnsTopic'
  | 'item.descriptions.candleForwardFill'
  | 'item.descriptions.feedEgressEnabled'
  | 'item.descriptions.egressPool'
  | 'item.descriptions.publicDirectAllowed'
  | 'item.descriptions.executorEgressViaVpnPool'
  | 'item.descriptions.krakenEquitiesRealtimeWalletPublicId'
  | 'item.descriptions.krakenEquitiesRealtimeWsEnabled'
  | 'item.descriptions.spotCandleSource'
  | 'item.descriptions.spotTradeBuiltShadowEnabled'
  | 'item.descriptions.timeframes'
  | 'item.descriptions.writeBufferCandleMaxRows'
  | 'item.descriptions.writeBufferFlushMs'
  | 'item.descriptions.writeBufferTickMaxRows'
  | 'item.descriptions.futuresKeeperTargets'

const SETTING_DESCRIPTION_KEYS: Readonly<Record<string, StaticSettingDescriptionKey>> = {
  ui_origin: 'item.descriptions.uiOrigin',
  market_persist_ticks: 'item.descriptions.marketPersistTicks',
  market_persist_trades: 'item.descriptions.marketPersistTrades',
  market_persist_candles: 'item.descriptions.marketPersistCandles',
  market_persist_extra: 'item.descriptions.marketPersistExtra',
  market_persist_exclude: 'item.descriptions.marketPersistExclude',
  market_stats_pairs: 'item.descriptions.marketStatsPairs',
  live_trading_mode: 'item.descriptions.liveTradingMode',
  live_cap_reduction_exemption_enabled: 'item.descriptions.liveCapReductionExemptionEnabled',
  live_max_order_notional_eur: 'item.descriptions.liveMaxOrderNotionalEur',
  live_market_order_notional_buffer: 'item.descriptions.liveMarketOrderNotionalBuffer',
  live_wallet_max_exposure_eur: 'item.descriptions.liveWalletMaxExposureEur',
  live_wallet_settlement_delay_seconds: 'item.descriptions.liveWalletSettlementDelaySeconds',
  live_wallet_loss_limit_eur: 'item.descriptions.liveWalletLossLimitEur',
  risk_max_leverage: 'item.descriptions.riskMaxLeverage',
  risk_max_drawdown: 'item.descriptions.riskMaxDrawdown',
  risk_r_per_trade: 'item.descriptions.riskRPerTrade',
  max_ai_delegates_per_owner: 'item.descriptions.maxAiDelegatesPerOwner',
  max_ai_researchers_per_owner: 'item.descriptions.maxAiResearchersPerOwner',
  gemini_api_key: 'item.descriptions.geminiApiKey',
  kimi_api_key: 'item.descriptions.kimiApiKey',
  polygon_api_key: 'item.descriptions.polygonApiKey',
  apns_bundle_id: 'item.descriptions.apnsBundleId',
  apns_environment: 'item.descriptions.apnsEnvironment',
  apns_issued_at: 'item.descriptions.apnsIssuedAt',
  apns_key_id: 'item.descriptions.apnsKeyId',
  apns_key_name: 'item.descriptions.apnsKeyName',
  apns_key_restriction: 'item.descriptions.apnsKeyRestriction',
  apns_private_key_p8_base64: 'item.descriptions.apnsPrivateKeyP8Base64',
  apns_team_id: 'item.descriptions.apnsTeamId',
  apns_topic: 'item.descriptions.apnsTopic',
  candle_forward_fill: 'item.descriptions.candleForwardFill',
  feed_egress_enabled: 'item.descriptions.feedEgressEnabled',
  egress_pool: 'item.descriptions.egressPool',
  public_direct_allowed: 'item.descriptions.publicDirectAllowed',
  executor_egress_via_vpn_pool: 'item.descriptions.executorEgressViaVpnPool',
  kraken_equities_realtime_wallet_public_id:
    'item.descriptions.krakenEquitiesRealtimeWalletPublicId',
  kraken_equities_realtime_ws_enabled: 'item.descriptions.krakenEquitiesRealtimeWsEnabled',
  spot_candle_source: 'item.descriptions.spotCandleSource',
  spot_trade_built_shadow_enabled: 'item.descriptions.spotTradeBuiltShadowEnabled',
  timeframes: 'item.descriptions.timeframes',
  write_buffer_candle_max_rows: 'item.descriptions.writeBufferCandleMaxRows',
  write_buffer_flush_ms: 'item.descriptions.writeBufferFlushMs',
  write_buffer_tick_max_rows: 'item.descriptions.writeBufferTickMaxRows',
  futures_keeper_targets: 'item.descriptions.futuresKeeperTargets',
}

const EGRESS_TUNNEL_PREFIX = 'egress_tunnel_'
const PRIVATE_KEY_SUFFIX = '_private_key'
const PRESHARED_KEY_SUFFIX = '_preshared_key'
const PROCESS_PREFIX = 'process_'

export const resolveSettingDescription = (
  key: string,
  fallbackDescription: string | null | undefined,
  t: TFunction<'settings'>
): string | null => {
  const staticKey = SETTING_DESCRIPTION_KEYS[key]

  if (staticKey !== undefined) {
    return t(staticKey)
  }

  if (key.startsWith(EGRESS_TUNNEL_PREFIX) && key.length > EGRESS_TUNNEL_PREFIX.length) {
    const rest = key.slice(EGRESS_TUNNEL_PREFIX.length)

    if (rest.endsWith(PRIVATE_KEY_SUFFIX) && rest.length > PRIVATE_KEY_SUFFIX.length) {
      return t('item.descriptions.egressTunnelPrivateKey', {
        tunnel: rest.slice(0, -PRIVATE_KEY_SUFFIX.length),
      })
    }

    if (rest.endsWith(PRESHARED_KEY_SUFFIX) && rest.length > PRESHARED_KEY_SUFFIX.length) {
      return t('item.descriptions.egressTunnelPresharedKey', {
        tunnel: rest.slice(0, -PRESHARED_KEY_SUFFIX.length),
      })
    }

    return t('item.descriptions.egressTunnelDescriptor', { tunnel: rest })
  }

  if (key.startsWith(PROCESS_PREFIX) && key.length > PROCESS_PREFIX.length) {
    return t('item.descriptions.processConfig', { process: key.slice(PROCESS_PREFIX.length) })
  }

  if (!fallbackDescription) {
    return null
  }

  return fallbackDescription
}
