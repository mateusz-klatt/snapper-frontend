/**
 * Single-source-of-truth React Query key registry.
 *
 * Domain modules under `src/hooks/queries/<domain>.ts` import from
 * here for both query and invalidation keys to avoid drift like the
 * `['pending-ai-reviews']` invalidation that historically did not
 * match the `['ai-reviews', 'pending', ...]` query key.
 */

export interface PortfolioPnlQueryKeyParams {
  readonly asOf: string | null
  readonly operatorPublicId: string | null
  readonly walletPublicId: string | null
  readonly from: string
  readonly to: string | undefined
  readonly granularity: string
  readonly mode: string
  readonly valuationCcy: string
  readonly rollingWindowMs?: number | undefined
  readonly authUserPublicId?: string | null
  readonly authGeneration?: number
  readonly authIsAuthenticated?: boolean
}

export interface BacktestReadScope {
  readonly asOf: string | null
  readonly operatorPublicId: string | null
  readonly walletPublicId: string | null
}

export interface ActiveTradeQueryScope {
  readonly operatorPublicId: string | null
  readonly walletPublicId: string | null
}

const ORDERS_AS_OF_INDEX = 2
const EXECUTIONS_AS_OF_INDEX = 2
const SIGNALS_AS_OF_INDEX = 5

const matchesLiveScopeAt = (
  key: readonly unknown[],
  asOfIndex: number,
  scope: ActiveTradeQueryScope
): boolean => {
  const asOf = key[asOfIndex]

  if (asOf !== null && asOf !== undefined) {
    return false
  }

  if (key.length <= asOfIndex + 1) {
    return scope.operatorPublicId === null && scope.walletPublicId === null
  }

  const keyOperatorId = (key[asOfIndex + 1] ?? null) as string | null
  const keyWalletId = (key[asOfIndex + 2] ?? null) as string | null

  return keyOperatorId === scope.operatorPublicId && keyWalletId === scope.walletPublicId
}

export const isLiveScopedOrdersKey = (
  key: readonly unknown[],
  scope: ActiveTradeQueryScope
): boolean => key[0] === 'orders' && matchesLiveScopeAt(key, ORDERS_AS_OF_INDEX, scope)

export const isLiveScopedExecutionsKey = (
  key: readonly unknown[],
  scope: ActiveTradeQueryScope
): boolean => key[0] === 'executions' && matchesLiveScopeAt(key, EXECUTIONS_AS_OF_INDEX, scope)

export const isLiveScopedSignalsKey = (
  key: readonly unknown[],
  scope: ActiveTradeQueryScope
): boolean => key[0] === 'signals' && matchesLiveScopeAt(key, SIGNALS_AS_OF_INDEX, scope)

const withBacktestReadScope = <const Key extends readonly unknown[]>(
  key: Key,
  scope?: BacktestReadScope
) => (scope === undefined ? key : ([...key, scope] as const))

export const queryKeys = {
  systemStatus: ['system', 'status'] as const,
  systemMetrics: ['system', 'metrics'] as const,
  systemDbStats: ['system', 'db-stats'] as const,
  systemNotificationMetrics: ['system', 'notification-metrics'] as const,
  systemRetention: ['system', 'retention'] as const,
  systemEgressHealth: ['system', 'egress-health'] as const,
  processStatus: ['process', 'status'] as const,
  availableProcesses: ['processes', 'available'] as const,
  configuredProcesses: (asOf: string | null) => ['processes', 'configured', asOf] as const,
  processSummary: (asOf: string | null) => ['processes', 'summary', asOf] as const,
  strategies: (asOf: string | null) => ['strategies', asOf] as const,
  strategyVisibility: ['strategies', 'visibility'] as const,
  processSchema: (name: string) => ['processes', 'schema', name] as const,
  processRuns: (name?: string, limit?: number, asOf?: string | null) =>
    ['processes', 'runs', name ?? 'all', limit ?? 50, asOf] as const,
  candles: (
    instrument: string,
    exchange: string,
    timeframe: string,
    limit: number,
    asOf: string | null
  ) => ['candles', instrument, exchange, timeframe, limit, asOf] as const,
  exchanges: (asOf: string | null) => ['exchanges', asOf] as const,
  underlyings: (asOf: string | null) => ['underlyings', asOf] as const,
  exchangeInstruments: (exchange: string, asOf: string | null) =>
    ['exchanges', exchange, 'instruments', asOf] as const,
  exchangeInstrumentsDetail: (exchange: string, asOf: string | null) =>
    ['exchanges', exchange, 'instruments', 'detail', asOf] as const,
  relatedInstruments: (exchange: string, nativeSymbol: string, asOf: string | null) =>
    ['market', 'related', exchange, nativeSymbol, asOf] as const,
  relatedInstrumentsAll: ['market', 'related'] as const,
  cachedCandles: (
    exchange: string,
    nativeSymbol: string,
    timeframe: string,
    limit: number,
    asOf: string | null
  ) => ['market', 'cache', 'candles', exchange, nativeSymbol, timeframe, limit, asOf] as const,
  marketStats: (
    exchange: string,
    nativeSymbol: string,
    anchorMs: number | null,
    asOf: string | null
  ) => ['market', 'stats24h', exchange, nativeSymbol, anchorMs, asOf] as const,
  cachedPairStats: (
    exchangeA: string,
    symbolA: string,
    exchangeB: string,
    symbolB: string,
    asOf: string | null
  ) => ['market', 'cache', 'stats', exchangeA, symbolA, exchangeB, symbolB, asOf] as const,
  allConfiguredPairStats: (asOf: string | null) =>
    ['market', 'cache', 'stats', 'configured', asOf] as const,
  cacheHealth: (asOf: string | null) => ['market', 'cache', 'health', asOf] as const,
  orders: (
    filters?: { symbol?: string; limit?: number; offset?: number },
    asOf?: string | null,
    opId?: string | null,
    walletId?: string | null
  ) => ['orders', filters, asOf, opId, walletId] as const,
  orderProposals: ['order-proposals'] as const,
  unplacedOrders: (opId?: string | null, walletId?: string | null) =>
    ['unplaced-orders', opId, walletId] as const,
  futuresKeeperRounds: (opId?: string | null, walletId?: string | null) =>
    ['futures-keeper-rounds', opId, walletId] as const,
  executions: (
    filters?: { limit?: number },
    asOf?: string | null,
    opId?: string | null,
    walletId?: string | null
  ) => ['executions', filters, asOf, opId, walletId] as const,
  positions: (asOf: string | null, opId?: string | null, walletId?: string | null) =>
    ['positions', asOf, opId, walletId] as const,
  portfolioAccounts: (asOf: string | null, opId?: string | null, walletId?: string | null) =>
    ['portfolio', 'accounts', asOf, opId, walletId] as const,
  portfolioPnlSeries: (params: Readonly<PortfolioPnlQueryKeyParams>) =>
    ['portfolio', 'pnl', 'series', params] as const,
  portfolioPnlTimeline: (params: Readonly<PortfolioPnlQueryKeyParams>) =>
    ['portfolio', 'pnl', 'timeline', params] as const,
  signals: (
    strategyId?: string,
    limit?: number,
    instrument?: string,
    hours?: number,
    asOf?: string | null,
    opId?: string | null,
    walletId?: string | null
  ) => ['signals', strategyId, limit, instrument, hours, asOf, opId, walletId] as const,
  operators: (asOf: string | null) => ['operators', asOf] as const,
  wallets: (asOf: string | null, opId?: string | null) => ['wallets', asOf, opId] as const,
  scopeGrants: (walletPublicId: string, asOf: string | null) =>
    ['scope-grants', walletPublicId, asOf] as const,
  credentials: (walletPublicId: string, asOf: string | null) =>
    ['credentials', walletPublicId, asOf] as const,
  settings: (category?: string, asOf?: string | null) => ['settings', category, asOf] as const,
  liveTradingMode: ['live-trading-mode'] as const,
  liveTradingModeForEpoch: (epoch: number) => ['live-trading-mode', epoch] as const,
  liveHaltStatus: ['live-halt', 'status'] as const,
  liveHaltStatusForEpoch: (epoch: number) => ['live-halt', 'status', epoch] as const,
  futuresKeeperOwnerState: (walletPublicId?: string | null) =>
    ['futures-keeper', 'owner-state', walletPublicId ?? null] as const,
  futuresKeeperOwnerStateAll: ['futures-keeper', 'owner-state'] as const,
  futuresKeeperRequest: (requestPublicId: string | null) =>
    ['futures-keeper', 'request', requestPublicId] as const,
  settingCategories: (asOf: string | null) => ['settings', 'categories', asOf] as const,
  users: (includeInactive: boolean, asOf: string | null) =>
    ['users', includeInactive, asOf] as const,
  deskMembersForDesk: (operatorPublicId: string) => ['desk-memberships', operatorPublicId] as const,
  deskMembers: (operatorPublicId: string, asOf: string | null) =>
    ['desk-memberships', operatorPublicId, asOf] as const,
  deskMembersAll: ['desk-memberships'] as const,
  featureFlags: () => ['feature-flags'] as const,
  aiDelegates: () => ['ai-delegates'] as const,
  aiDelegate: (publicId: string) => ['ai-delegates', publicId] as const,
  aiResearchers: () => ['ai-researchers'] as const,
  aiResearcher: (publicId: string) => ['ai-researchers', publicId] as const,
  pendingAiReviews: (
    userPublicId: string | null,
    walletPublicId: string | null,
    limit: number | null
  ) => ['ai-reviews', 'pending', userPublicId, walletPublicId, limit] as const,
  /**
   * Prefix-only key used by mutations to invalidate every variant of
   * the pendingAiReviews query (any user/wallet/limit combination).
   *
   * The previous invalidation literal `['pending-ai-reviews']` never
   * matched because the actual query key starts with `['ai-reviews',
   * 'pending', ...]`. Fixing the prefix means `useSubmitAiReviewDecision`
   * now actually drops the resolved row from the inbox before the
   * 5-second refetch.
   */
  pendingAiReviewsAll: ['ai-reviews', 'pending'] as const,
  aiReviews: (limit: number | null) => ['ai-reviews', 'all', limit] as const,
  aiReviewDetail: (reviewPublicId: string | null) =>
    ['ai-reviews', 'detail', reviewPublicId] as const,
  marketViews: (limit: number | null) => ['market-views', limit] as const,

  ordersAll: ['orders'] as const,
  positionsAll: ['positions'] as const,
  portfolioAccountsAll: ['portfolio', 'accounts'] as const,
  usersAll: ['users'] as const,
  settingsAll: ['settings'] as const,
  scopeGrantsAll: ['scope-grants'] as const,
  scopeGrantsForWallet: (walletPublicId: string) => ['scope-grants', walletPublicId] as const,
  credentialsForWallet: (walletPublicId: string) => ['credentials', walletPublicId] as const,
  trailingStopAll: ['trailingStopState'] as const,
  trailingStopForCycle: (cyclePublicId: string | undefined) =>
    ['trailingStopState', cyclePublicId] as const,
  backtestsAll: ['backtests'] as const,
  backtestStrategyClasses: ['backtests', 'strategy-classes'] as const,
  backtestsAllTerminal: (walletId: string | null, scope?: BacktestReadScope) =>
    withBacktestReadScope(['backtests', 'all-terminal', walletId] as const, scope),
  backtestsByStrategyStatus: (strategy?: string, status?: string, scope?: BacktestReadScope) =>
    withBacktestReadScope(['backtests', strategy, status] as const, scope),
  backtestsByConfigHash: (configHash: string | null, limit: number, scope?: BacktestReadScope) =>
    withBacktestReadScope(['backtests', 'by-hash', configHash, limit] as const, scope),
  backtest: (runId: string | undefined, scope?: BacktestReadScope) =>
    withBacktestReadScope(['backtests', runId] as const, scope),
  backtestTrades: (runId: string | undefined, scope?: BacktestReadScope) =>
    withBacktestReadScope(['backtests', runId, 'trades'] as const, scope),
  backtestSignals: (runId: string | undefined, scope?: BacktestReadScope) =>
    withBacktestReadScope(['backtests', runId, 'signals'] as const, scope),
  backtestCompare: (
    walletId: string | null,
    comparisonId: string | undefined,
    scope?: BacktestReadScope
  ) => withBacktestReadScope(['backtest-compare', walletId, comparisonId] as const, scope),
  backtestCompareList: (
    walletId: string | null,
    limit: number,
    offset: number,
    scope?: BacktestReadScope
  ) => withBacktestReadScope(['backtest-compare', 'list', walletId, limit, offset] as const, scope),
  backtestCompareListForWallet: (walletId: string | null) =>
    ['backtest-compare', 'list', walletId] as const,
  processStatusAll: ['process', 'status'] as const,
  processRuntimeForName: (name: string) => ['process', 'runtime', name] as const,
  configuredProcessesAll: ['processes', 'configured'] as const,
  processSummaryAll: ['processes', 'summary'] as const,
  strategiesAll: ['strategies'] as const,
  processRunsAll: ['processes', 'runs'] as const,
  alertHistory: (
    asOf: string | null,
    operatorPublicId: string | null,
    walletPublicId: string | null
  ) => ['alerts', 'history', asOf, operatorPublicId, walletPublicId] as const,
  alertHistoryAll: ['alerts', 'history'] as const,
  alert: (publicId: string | undefined) => ['alerts', 'detail', publicId] as const,
}
