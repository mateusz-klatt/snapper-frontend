import type { TFunction } from 'i18next'

type StaticProcessDescriptionKey =
  | 'descriptions.traderCoordinator'
  | 'descriptions.zmqBroker'
  | 'descriptions.zmqMessageLogger'
  | 'descriptions.planExecutor'
  | 'descriptions.backtestRunner'
  | 'descriptions.executorKraken'
  | 'descriptions.executorKrakenFutures'
  | 'descriptions.executorPaper'
  | 'descriptions.executorWalutomat'
  | 'descriptions.krakenFeedPublisher'
  | 'descriptions.krakenFuturesFeedPublisher'
  | 'descriptions.krakenEquitiesFeedPublisher'
  | 'descriptions.paperFeedPublisher'
  | 'descriptions.walutomatFeedPublisher'
  | 'descriptions.krakenSymbolUpdater'
  | 'descriptions.krakenFuturesSymbolUpdater'
  | 'descriptions.krakenEquitiesSymbolUpdater'
  | 'descriptions.polygonSymbolUpdater'
  | 'descriptions.walutomatSymbolUpdater'
  | 'descriptions.polygonAggregatesBackfill'
  | 'descriptions.polygonCsvLoad'
  | 'descriptions.polygonGroupedCandleLoad'
  | 'descriptions.polygonGroupedDailyBackfill'
  | 'descriptions.krakenEquitiesAggregatesBackfill'
  | 'descriptions.krakenFuturesAggregatesBackfill'
  | 'descriptions.krakenFuturesFundingBackfill'
  | 'descriptions.synthesizedCandleBackfill'
  | 'descriptions.tradeCandleBackfill'

const PROCESS_DESCRIPTION_KEYS: Readonly<Record<string, StaticProcessDescriptionKey>> = {
  'Trading coordinator': 'descriptions.traderCoordinator',
  'ZeroMQ XPUB/XSUB message broker': 'descriptions.zmqBroker',
  'ZMQ message logger': 'descriptions.zmqMessageLogger',
  'ExecutionPlan evaluator runtime': 'descriptions.planExecutor',
  'One-shot backtest runner (template, never auto-started)': 'descriptions.backtestRunner',
  'Kraken order executor': 'descriptions.executorKraken',
  'Kraken Futures order executor': 'descriptions.executorKrakenFutures',
  'Paper order executor': 'descriptions.executorPaper',
  'Walutomat order executor': 'descriptions.executorWalutomat',
  'Kraken market data feed publisher': 'descriptions.krakenFeedPublisher',
  'Kraken Futures market data feed publisher': 'descriptions.krakenFuturesFeedPublisher',
  'Kraken Equities (FCM Futures) market data feed publisher':
    'descriptions.krakenEquitiesFeedPublisher',
  'Paper trading feed publisher': 'descriptions.paperFeedPublisher',
  'Walutomat market data feed publisher': 'descriptions.walutomatFeedPublisher',
  'Kraken symbol updater': 'descriptions.krakenSymbolUpdater',
  'Kraken Futures symbol updater': 'descriptions.krakenFuturesSymbolUpdater',
  'Kraken Equities (FCM Futures) symbol updater': 'descriptions.krakenEquitiesSymbolUpdater',
  'Polygon symbol updater': 'descriptions.polygonSymbolUpdater',
  'Walutomat symbol updater': 'descriptions.walutomatSymbolUpdater',
  'Polygon aggregates backfill': 'descriptions.polygonAggregatesBackfill',
  'Polygon CSV cache loader': 'descriptions.polygonCsvLoad',
  'Polygon grouped-daily 1d native candle loader': 'descriptions.polygonGroupedCandleLoad',
  'Polygon grouped daily backfill': 'descriptions.polygonGroupedDailyBackfill',
  'Kraken Equities (TradFi FCM) OHLCV backfill': 'descriptions.krakenEquitiesAggregatesBackfill',
  'Kraken Futures OHLCV backfill': 'descriptions.krakenFuturesAggregatesBackfill',
  'Kraken Futures historical funding rate backfill': 'descriptions.krakenFuturesFundingBackfill',
  'Synthesized higher-timeframe candle backfill from persisted 1m candles':
    'descriptions.synthesizedCandleBackfill',
  'Calculated 1m candle backfill from persisted trades': 'descriptions.tradeCandleBackfill',
}

const WALLET_EXECUTOR_PREFIX = 'Per-wallet executor for exchange='
const WALLET_EXECUTOR_SEPARATOR = ' wallet='
const STRATEGY_PREFIX = 'Strategy: '

export const translateProcessDescription = (raw: string, t: TFunction<'processes'>): string => {
  if (!raw) {
    return ''
  }

  const staticKey = PROCESS_DESCRIPTION_KEYS[raw]

  if (staticKey !== undefined) {
    return t(staticKey)
  }

  if (raw.startsWith(WALLET_EXECUTOR_PREFIX)) {
    const payload = raw.slice(WALLET_EXECUTOR_PREFIX.length)
    const separatorIndex = payload.indexOf(WALLET_EXECUTOR_SEPARATOR)

    if (separatorIndex > 0) {
      const exchange = payload.slice(0, separatorIndex)
      const wallet = payload.slice(separatorIndex + WALLET_EXECUTOR_SEPARATOR.length)

      if (wallet.length > 0 && !exchange.includes(' ') && !wallet.includes(' ')) {
        return t('descriptions.perWalletExecutor', { exchange, wallet })
      }
    }
  }

  if (raw.startsWith(STRATEGY_PREFIX) && raw.endsWith(')')) {
    const payload = raw.slice(STRATEGY_PREFIX.length, -1)
    const openParenIndex = payload.indexOf(' (')

    if (openParenIndex > 0) {
      const strategyClass = payload.slice(0, openParenIndex)
      const strategyName = payload.slice(openParenIndex + 2)

      if (strategyName.length > 0 && !strategyClass.includes(' ')) {
        return t('descriptions.strategyProcess', { strategyClass, strategyName })
      }
    }
  }

  return raw
}
