/**
 * Generated entity types with Date objects instead of ISO strings.
 * DO NOT EDIT - regenerate with: make ui-gen-entities
 *
 * These are canonical entity types for use in the application.
 * They differ from raw API/WS types by using Date instead of string
 * for datetime fields and camelCase for field names.
 */

import type { HeartbeatData } from './ws.generated'

export type { Side as TradeSide, OrderType } from './ws.generated'
export type HeartbeatStatus = HeartbeatData['status']

type Exchange = 'paper' | 'kraken' | 'kraken_futures' | 'walutomat'
type Mode = 'live' | 'paper'
type Exchange2 = 'kraken' | 'kraken_futures' | 'kraken_equities' | 'walutomat' | 'polygon'
type Origin = 'live' | 'replay'
type TradeSide = 'buy' | 'sell'
type PairedGroupPolicy = 'simultaneous' | 'sequential_handoff'
type ScopeKind = 'underlying' | 'instrument'

/**
 * Canonical AccountStateChangedEvent entity.
 * From WebSocket AccountStateChangedEventData.
 */
export interface AccountStateChangedEvent {
  sequenceId: number
  publicId: string
  timestamp: Date
  sessionId: string
  topic?: string | null
  walletPublicId: string
  exchange: Exchange
  mode: Mode
  kind: 'snapshot' | 'reconciliation'
}

/**
 * Canonical AiResearchRequestFrame entity.
 * From WebSocket AiResearchRequestFrameData.
 */
export interface AiResearchRequestFrame {
  sequenceId: number
  publicId: string
  timestamp: Date
  sessionId: string
  topic?: string | null
  roundPublicId: string
  trigger: string
}

/**
 * Canonical AiReviewCapsViolationFrame entity.
 * From WebSocket AiReviewCapsViolationFrameData.
 */
export interface AiReviewCapsViolationFrame {
  sequenceId: number
  publicId: string
  timestamp: Date
  sessionId: string
  topic?: string | null
  reviewPublicId: string
  userPublicId: string
  strategyPublicId: string
  walletPublicId: string
  instrumentPublicId: string
  capType: string
  attempted: number
  limit: number
  dispatchVersion: number
}

/**
 * Canonical AiReviewDecisionAckFrame entity.
 * From WebSocket AiReviewDecisionAckFrameData.
 */
export interface AiReviewDecisionAckFrame {
  sequenceId: number
  publicId: string
  timestamp: Date
  sessionId: string
  topic?: string | null
  reviewPublicId: string
  userPublicId: string
  strategyPublicId: string
  walletPublicId: string
  instrumentPublicId: string
  respondingDelegatePublicId: string
  decision: string
  newStatus: string
  resolutionMode: string
  rationale: string | null
  dispatchVersion: number
}

/**
 * Canonical AiReviewDecision entity.
 * From WebSocket AiReviewDecisionData.
 */
export interface AiReviewDecision {
  sequenceId: number
  publicId: string
  timestamp: Date
  sessionId: string
  topic?: string | null
  reviewPublicId: string
  respondingDelegatePublicId: string
  decision: string
  newStatus: string
  resolutionMode: string
  dispatchVersion: number
}

/**
 * Canonical AiReviewRequestFrame entity.
 * From WebSocket AiReviewRequestFrameData.
 */
export interface AiReviewRequestFrame {
  sequenceId: number
  publicId: string
  timestamp: Date
  sessionId: string
  topic?: string | null
  reviewPublicId: string
  userPublicId: string
  strategyPublicId: string
  walletPublicId: string
  instrumentPublicId: string
  selectedDelegatePublicId: string
  deadline: Date
  signalEnvelope: Record<string, unknown>
  instrumentMetadata: Record<string, unknown>
  dispatchVersion: number
}

/**
 * Canonical AlertEvent entity.
 * From WebSocket AlertEventData.
 */
export interface AlertEvent {
  sequenceId: number
  publicId: string
  timestamp: Date
  sessionId: string
  topic?: string | null
  userPublicId: string
  operatorPublicId?: string | null
  walletPublicId?: string | null
  alertType: 'order_fill_full' | 'order_rejected' | 'order_unknown' | 'position_stop_loss_fired' | 'margin_warning' | 'critical_system_error' | 'drift' | 'live_halt_latched'
  priority?: 'low' | 'medium' | 'high'
  isSafetyCritical?: boolean
  title: string
  body: string
  payload?: Record<string, unknown> | null
  dedupKey?: string | null
  threadKey?: string | null
  sourceTopic?: string | null
}

/**
 * Canonical BacktestProgress entity.
 * From WebSocket BacktestProgressData.
 */
export interface BacktestProgress {
  sequenceId: number
  publicId: string
  timestamp: Date
  sessionId: string
  topic?: string | null
  runPublicId: string
  walletPublicId: string
  event: 'started' | 'progress' | 'milestone' | 'completed' | 'failed' | 'cancelled'
  milestone?: '25pct' | '50pct' | '75pct' | null
  candlesDone: number
  totalCandles: number | null
  signalsCount: number
  tradesCount: number
  equity: number
  progressPct: number
}

/**
 * Canonical Candle entity.
 * From WebSocket CandleData.
 */
export interface Candle {
  sequenceId: number
  publicId: string
  timestamp: Date
  sessionId: string
  topic?: string | null
  instrument: string
  exchange: Exchange2
  timeframe: string
  openAt: Date
  open: number
  high: number
  low: number
  close: number
  volume: number
  vwap?: number | null
  trades?: number | null
  complete?: boolean
  origin?: Origin
  replayWindowStart?: Date | null
  replayWindowEnd?: Date | null
}

/**
 * Canonical CapsViolationAfterAiApprove entity.
 * From WebSocket CapsViolationAfterAiApproveData.
 */
export interface CapsViolationAfterAiApprove {
  sequenceId: number
  publicId: string
  timestamp: Date
  sessionId: string
  topic?: string | null
  reviewPublicId: string
  userPublicId: string
  strategyPublicId: string
  walletPublicId: string
  instrumentPublicId: string
  capType: string
  attempted: number
  limit: number
  dispatchVersion: number
}

/**
 * Canonical ContinuousCandle entity.
 * From WebSocket ContinuousCandleData.
 */
export interface ContinuousCandle {
  sequenceId: number
  publicId: string
  timestamp: Date
  sessionId: string
  topic?: string | null
  openAt: Date
  timeframe: string
  open: number
  high: number
  low: number
  close: number
  volume: number
  vwap: number | null
  trades: number | null
  sourceContract: string
  adjustmentFactor: number | null
}

/**
 * Canonical Contract entity.
 * From WebSocket ContractData.
 */
export interface Contract {
  sequenceId: number
  publicId: string
  timestamp: Date
  sessionId: string
  topic?: string | null
  instrumentPublicId: string
  nativeSymbol: string
  exchange: string
  expiryAt: Date | null
  instrumentKind: string | null
  relationshipType: string
  contractFamily: string | null
  isFrontMonth: boolean
}

/**
 * Canonical DelegateOffline entity.
 * From WebSocket DelegateOfflineData.
 */
export interface DelegateOffline {
  sequenceId: number
  publicId: string
  timestamp: Date
  sessionId: string
  topic?: string | null
  userPublicId: string
  delegatePublicId: string
  lastSeenAt: Date
}

/**
 * Canonical EgressPoolSnapshotEvent entity.
 * From WebSocket EgressPoolSnapshotEventData.
 */
export interface EgressPoolSnapshotEvent {
  sequenceId: number
  publicId: string
  timestamp: Date
  sessionId: string
  topic?: string | null
  container: string
  snapshot: Record<string, unknown>
}

/**
 * Canonical EgressTransferEvent entity.
 * From WebSocket EgressTransferEventData.
 */
export interface EgressTransferEvent {
  sequenceId: number
  publicId: string
  timestamp: Date
  sessionId: string
  topic?: string | null
  interfaces?: Record<string, unknown>[]
}

/**
 * Canonical Execution entity.
 * From WebSocket ExecutionData.
 */
export interface Execution {
  sequenceId: number
  publicId: string
  timestamp: Date
  sessionId: string
  topic?: string | null
  tradeId?: string | null
  exchangeOrderId?: string | null
  clientOrderId: string
  instrument: string
  exchange: Exchange
  side: TradeSide
  size: number
  price: number
  lastSize: number
  lastPrice: number
  fee: number
  feeAsset: string
  status: 'filled' | 'partial'
  executedAt: Date
  walletPublicId?: string
  operatorPublicId?: string | null
  userPublicId?: string | null
  liquidityRole?: string
  pairedGroupId?: string | null
  pairedGroupSize?: number | null
  pairedGroupIndex?: number | null
  pairedGroupPolicy?: PairedGroupPolicy | null
}

/**
 * Canonical ExecutionPlan entity.
 * From WebSocket ExecutionPlanData.
 */
export interface ExecutionPlan {
  sequenceId: number
  publicId: string
  timestamp: Date
  sessionId: string
  topic?: string | null
  planType: string
  status: string
  instrumentPublicId: string
  exchange: string
  mode: string
  side: string
  totalQuantity: number
  filledQuantity: number
  createdAt: Date
  createdVia: string
  walletPublicId: string
  operatorPublicId: string | null
  params: Record<string, unknown>
  positionCyclePublicId: string | null
  parentPlanPublicId: string | null
  lastError: string | null
  idempotencyKey: string | null
}

/**
 * Canonical ExecutionPlanDecision entity.
 * From WebSocket ExecutionPlanDecisionData.
 */
export interface ExecutionPlanDecision {
  sequenceId: number
  publicId: string
  timestamp: Date
  sessionId: string
  topic?: string | null
  planPublicId: string
  decisionType: string
  decidedAt: Date
  triggerType: string
  evidence?: Record<string, unknown>
  emittedCommandPublicId?: string | null
  newStatus?: string | null
  reason: string
  decisionImportance: string
  sourceSurface: string
}

/**
 * Canonical ExecutionPlanDecisionEvent entity.
 * From WebSocket ExecutionPlanDecisionEventData.
 */
export interface ExecutionPlanDecisionEvent {
  sequenceId: number
  publicId: string
  timestamp: Date
  sessionId: string
  topic?: string | null
  decisionPublicId: string
  planPublicId: string
  decisionType: string
  triggerType: string
  reason: string
  triggeredAt: Date
}

/**
 * Canonical FrontMonth entity.
 * From WebSocket FrontMonthData.
 */
export interface FrontMonth {
  sequenceId: number
  publicId: string
  timestamp: Date
  sessionId: string
  topic?: string | null
  instrumentPublicId: string
  nativeSymbol: string
  exchange: string
  expiryAt: Date
  relationshipType: string
  contractFamily: string | null
}

/**
 * Canonical FundingAccrual entity.
 * From WebSocket FundingAccrualData.
 */
export interface FundingAccrual {
  sequenceId: number
  publicId: string
  timestamp: Date
  sessionId: string
  topic?: string | null
  instrument: string
  exchange: Exchange
  mode: Mode
  accrualType: 'funding' | 'rollover' | 'borrow'
  accruedAt: Date
  amount: number
  amountAsset: string
  rate: number
  notional: number
  positionQuantity: number
}

/**
 * Canonical Heartbeat entity.
 * From WebSocket HeartbeatData.
 */
export interface Heartbeat {
  sequenceId: number
  publicId: string
  timestamp: Date
  sessionId: string
  topic?: string | null
  component: string
  sequence: number
  status: 'healthy' | 'warning' | 'error'
  lagMs: number
  marketClosed?: boolean
  nextOpen?: Date | null
  meta?: Record<string, unknown>
}

/**
 * Canonical InstrumentCapability entity.
 * From WebSocket InstrumentCapabilityData.
 */
export interface InstrumentCapability {
  sequenceId: number
  publicId: string
  timestamp: Date
  sessionId: string
  topic?: string | null
  instrumentPublicId: string
  exchange: string
  supportedOrderTypes: string[]
  supportsPostOnly: boolean
  supportsReduceOnly: boolean
  supportsAmendInPlace: boolean
  supportsNativeStopLoss: boolean
  supportsNativeTakeProfit: boolean
  supportsTrailingStopClientSide: boolean
  supportsMarketMaking: boolean
  supportsShortSelling: boolean
  supportsLeverage: boolean
  maxLeverageLong: number
  maxLeverageShort: number
  minNotional: number | null
  maxOrderSize: number | null
  topOfBookQuality: string
}

/**
 * Canonical InstrumentDetail entity.
 * From WebSocket InstrumentDetailData.
 */
export interface InstrumentDetail {
  sequenceId: number
  publicId: string
  timestamp: Date
  sessionId: string
  topic?: string | null
  instrumentPublicId: string
  symbolPublicId: string
  symbol: string
  exchange: string
  canTrade: boolean
  canMarketData: boolean
  instrumentResolved: boolean
  instrumentKind: string | null
  expiryAt: Date | null
}

/**
 * Canonical OrderCancel entity.
 * From WebSocket OrderCancelData.
 */
export interface OrderCancel {
  sequenceId: number
  publicId: string
  timestamp: Date
  sessionId: string
  topic?: string | null
  exchange: Exchange
  instrument: string
  exchangeOrderId: string
  clientOrderId: string
  commandPublicId?: string | null
  walletPublicId?: string
  operatorPublicId?: string | null
  userPublicId?: string | null
}

/**
 * Canonical Order entity.
 * From WebSocket OrderData.
 */
export interface Order {
  sequenceId: number
  publicId: string
  timestamp: Date
  sessionId: string
  topic?: string | null
  exchangeOrderId?: string | null
  clientOrderId: string
  instrument: string
  exchange: Exchange
  mode?: Mode
  side: TradeSide
  status: string
  orderType: 'market' | 'limit' | 'stop' | 'stop_limit'
  size: number
  filledSize: number
  price?: number | null
  averagePrice?: number | null
  reason?: string | null
  timeInForce?: string | null
  error?: string | null
  createdAt: Date
  updatedAt?: Date | null
  leverage?: number | null
  reduceOnly?: boolean
  walletPublicId?: string
  operatorPublicId?: string | null
  userPublicId?: string | null
  planPublicId?: string | null
  pairedGroupId?: string | null
  pairedGroupSize?: number | null
  pairedGroupIndex?: number | null
  pairedGroupPolicy?: PairedGroupPolicy | null
  idempotencyKey?: string | null
  postOnly?: boolean
  inertFlags?: string[]
}

/**
 * Canonical OrderEvent entity.
 * From WebSocket OrderEventData.
 */
export interface OrderEvent {
  sequenceId: number
  publicId: string
  timestamp: Date
  sessionId: string
  topic?: string | null
  exchangeOrderId: string
  clientOrderId: string
  exchange: Exchange
  instrument: string
  event: 'submitted' | 'accepted' | 'rejected' | 'cancelled' | 'expired' | 'replaced' | 'unknown'
  reason?: string | null
  cumulativeFilledQuantity?: number | null
  walletPublicId?: string
  operatorPublicId?: string | null
  userPublicId?: string | null
  pairedGroupId?: string | null
  pairedGroupSize?: number | null
  pairedGroupIndex?: number | null
  pairedGroupPolicy?: PairedGroupPolicy | null
}

/**
 * Canonical OrderReplace entity.
 * From WebSocket OrderReplaceData.
 */
export interface OrderReplace {
  sequenceId: number
  publicId: string
  timestamp: Date
  sessionId: string
  topic?: string | null
  exchange: Exchange
  instrument: string
  exchangeOrderId: string
  clientOrderId: string
  newQuantity?: number | null
  newPrice?: number | null
  walletPublicId?: string
  operatorPublicId?: string | null
  userPublicId?: string | null
}

/**
 * Canonical OrderRequest entity.
 * From WebSocket OrderRequestData.
 */
export interface OrderRequest {
  sequenceId: number
  publicId: string
  timestamp: Date
  sessionId: string
  topic?: string | null
  strategyId: string
  exchange: Exchange
  instrument: string
  mode: Mode
  side: TradeSide
  orderType: 'market' | 'limit' | 'stop' | 'stop_limit'
  quantity: number
  price?: number | null
  stopPrice?: number | null
  clientOrderId: string
  signaledAt?: Date | null
  strategyTag?: string | null
  leverage?: number | null
  reduceOnly?: boolean
  postOnly?: boolean
  walletPublicId?: string
  operatorPublicId?: string | null
  userPublicId?: string | null
  pairedGroupId?: string | null
  pairedGroupSize?: number | null
  pairedGroupIndex?: number | null
  pairedGroupPolicy?: PairedGroupPolicy | null
  origin?: Origin
  replayWindowStart?: Date | null
  replayWindowEnd?: Date | null
}

/**
 * Canonical PortfolioDriftEpisodeEvent entity.
 * From WebSocket PortfolioDriftEpisodeEventData.
 */
export interface PortfolioDriftEpisodeEvent {
  sequenceId: number
  publicId: string
  timestamp: Date
  sessionId: string
  topic?: string | null
  walletPublicId: string
  exchange: string
  mode: string
  episodePublicId: string
  lifecycle: 'opened' | 'resolved'
  openedAt: Date
  closedAt?: Date | null
  mismatchCount: number
  resolutionReason?: string | null
}

/**
 * Canonical Position entity.
 * From WebSocket PositionData.
 */
export interface Position {
  sequenceId: number
  publicId: string
  timestamp: Date
  sessionId: string
  topic?: string | null
  instrument: string
  instrumentPublicId?: string
  exchange: Exchange
  mode?: Mode
  quantity: number
  averagePrice?: number | null
  unrealizedPnl?: number | null
  realizedPnl: number
  markPrice?: number | null
  markedAt?: Date | null
  markAsOf?: Date | null
  markStale?: boolean
  sourceVenueEventId?: number | null
  positionCyclePublicId?: string | null
  walletPublicId?: string
  canProtect?: boolean | null
  financing?: 'cash' | 'leverage' | 'unknown'
  isDust?: boolean
  quantityDecimals?: number | null
  priceDecimals?: number | null
}

/**
 * Canonical ProcessCommandAck entity.
 * From WebSocket ProcessCommandAckData.
 */
export interface ProcessCommandAck {
  sequenceId: number
  publicId: string
  timestamp: Date
  sessionId: string
  topic?: string | null
  commandId: string
  coordinator: string
  processName: string
  status: string
  detail?: string | null
  signature: string
}

/**
 * Canonical ProcessCommand entity.
 * From WebSocket ProcessCommandData.
 */
export interface ProcessCommand {
  sequenceId: number
  publicId: string
  timestamp: Date
  sessionId: string
  topic?: string | null
  commandId: string
  coordinator: string
  processName: string
  action: string
  issuedBy: string
  issuedAt: Date
  signature: string
}

/**
 * Canonical ProcessConfiguredEvent entity.
 * From WebSocket ProcessConfiguredEventData.
 */
export interface ProcessConfiguredEvent {
  sequenceId: number
  publicId: string
  timestamp: Date
  sessionId: string
  topic?: string | null
  processNames: string[]
  snapshotAt: Date
}

/**
 * Canonical ProcessRunEvent entity.
 * From WebSocket ProcessRunEventData.
 */
export interface ProcessRunEvent {
  sequenceId: number
  publicId: string
  timestamp: Date
  sessionId: string
  topic?: string | null
  processName: string
  runId: string
  status: string
  startedAt: Date
  completedAt?: Date | null
  exitCode?: number | null
}

/**
 * Canonical ProcessSummaryEvent entity.
 * From WebSocket ProcessSummaryEventData.
 */
export interface ProcessSummaryEvent {
  sequenceId: number
  publicId: string
  timestamp: Date
  sessionId: string
  topic?: string | null
  coordinator?: string
  coordinatorLabel?: string | null
  processes: Record<string, unknown>[]
  snapshotAt: Date
}

/**
 * Canonical RelatedInstrument entity.
 * From WebSocket RelatedInstrumentData.
 */
export interface RelatedInstrument {
  sequenceId: number
  publicId: string
  timestamp: Date
  sessionId: string
  topic?: string | null
  instrumentPublicId: string
  nativeSymbol: string
  exchange: string
  assetType: string
  relationshipType: string
  contractFamily: string | null
  isSelected: boolean
}

/**
 * Canonical ReplayEnd entity.
 * From WebSocket ReplayEndData.
 */
export interface ReplayEnd {
  sequenceId: number
  publicId: string
  timestamp: Date
  sessionId: string
  topic?: string | null
}

/**
 * Canonical ReplayStart entity.
 * From WebSocket ReplayStartData.
 */
export interface ReplayStart {
  sequenceId: number
  publicId: string
  timestamp: Date
  sessionId: string
  topic?: string | null
  startedAt?: Date | null
}

/**
 * Canonical ScopeGranted entity.
 * From WebSocket ScopeGrantedData.
 */
export interface ScopeGranted {
  sequenceId: number
  publicId: string
  timestamp: Date
  sessionId: string
  topic?: string | null
  grantPublicId: string
  operatorPublicId: string
  walletPublicId: string
  scopeKind: ScopeKind
  underlyingPublicId?: string | null
  instrumentPublicId?: string | null
  grantedAt: Date
  grantedByUserPublicId: string
  reason?: string | null
}

/**
 * Canonical ScopeHandedOver entity.
 * From WebSocket ScopeHandedOverData.
 */
export interface ScopeHandedOver {
  sequenceId: number
  publicId: string
  timestamp: Date
  sessionId: string
  topic?: string | null
  grantPublicId: string
  fromOperatorPublicId: string
  toOperatorPublicId: string
  walletPublicId: string
  scopeKind: ScopeKind
  underlyingPublicId?: string | null
  instrumentPublicId?: string | null
  handoverAt: Date
  handoverByUserPublicId: string
  reason?: string | null
}

/**
 * Canonical ScopeRevoked entity.
 * From WebSocket ScopeRevokedData.
 */
export interface ScopeRevoked {
  sequenceId: number
  publicId: string
  timestamp: Date
  sessionId: string
  topic?: string | null
  grantPublicId: string
  operatorPublicId: string
  walletPublicId: string
  scopeKind: ScopeKind
  underlyingPublicId?: string | null
  instrumentPublicId?: string | null
  revokedAt: Date
  revokedByUserPublicId?: string | null
  reason?: string | null
}

/**
 * Canonical SettingChanged entity.
 * From WebSocket SettingChangedData.
 */
export interface SettingChanged {
  sequenceId: number
  publicId: string
  timestamp: Date
  sessionId: string
  topic?: string | null
  key: string
  value: string
  category: string
  updatedBy?: string | null
}

/**
 * Canonical Signal entity.
 * From WebSocket SignalData.
 */
export interface Signal {
  sequenceId: number
  publicId: string
  timestamp: Date
  sessionId: string
  topic?: string | null
  instrument: string
  exchange: Exchange
  side: TradeSide
  strength: number
  maxCloseBaseQty?: string | null
  reason: string
  price?: number | null
  strategyName?: string | null
  firedAt: Date
  walletPublicId?: string
  operatorPublicId?: string | null
  userPublicId?: string | null
  aiReviewPublicId?: string | null
  aiReviewDispatchVersion?: number | null
  pairedGroupId?: string | null
  pairedGroupSize?: number | null
  pairedGroupIndex?: number | null
  pairedGroupPolicy?: PairedGroupPolicy | null
  pairedGroupKey?: string | null
  origin?: Origin
  replayWindowStart?: Date | null
  replayWindowEnd?: Date | null
}

/**
 * Canonical StrategyListEvent entity.
 * From WebSocket StrategyListEventData.
 */
export interface StrategyListEvent {
  sequenceId: number
  publicId: string
  timestamp: Date
  sessionId: string
  topic?: string | null
  strategyClasses: string[]
  snapshotAt: Date
}

/**
 * Canonical SymbolAliasUpdate entity.
 * From WebSocket SymbolAliasUpdateData.
 */
export interface SymbolAliasUpdate {
  sequenceId: number
  publicId: string
  timestamp: Date
  sessionId: string
  topic?: string | null
  event: string
  action: string
}

/**
 * Canonical Tick entity.
 * From WebSocket TickData.
 */
export interface Tick {
  sequenceId: number
  publicId: string
  timestamp: Date
  sessionId: string
  topic?: string | null
  instrument: string
  exchange: Exchange2
  volume: number
  bid?: number | null
  ask?: number | null
  last?: number | null
  isDelayed?: boolean
  isExtendedHours?: boolean | null
  origin?: Origin
  replayWindowStart?: Date | null
  replayWindowEnd?: Date | null
  sourceAt?: Date | null
}

/**
 * Canonical Trade entity.
 * From WebSocket TradeData.
 */
export interface Trade {
  sequenceId: number
  publicId: string
  timestamp: Date
  sessionId: string
  topic?: string | null
  instrument: string
  exchange: Exchange2
  executedAt?: Date | null
  price: number
  volume: number
  side?: string | null
  tradeId?: string | null
  origin?: Origin
  replayWindowStart?: Date | null
  replayWindowEnd?: Date | null
}

/**
 * Canonical UnderlyingAsset entity.
 * From WebSocket UnderlyingAssetData.
 */
export interface UnderlyingAsset {
  sequenceId: number
  publicId: string
  timestamp: Date
  sessionId: string
  topic?: string | null
  ticker: string
  name: string
  assetClass: string
  sector: string | null
  description: string | null
  instrumentCount: number
}

/**
 * Canonical UnderlyingInstrument entity.
 * From WebSocket UnderlyingInstrumentData.
 */
export interface UnderlyingInstrument {
  sequenceId: number
  publicId: string
  timestamp: Date
  sessionId: string
  topic?: string | null
  instrumentPublicId: string
  nativeSymbol: string
  exchange: string
  assetType: string
  relationshipType: string
  contractFamily: string | null
}

/**
 * Canonical UserDeactivated entity.
 * From WebSocket UserDeactivatedData.
 */
export interface UserDeactivated {
  sequenceId: number
  publicId: string
  timestamp: Date
  sessionId: string
  topic?: string | null
  userPublicId: string
  deactivatedAt: Date
  reason?: string | null
}

/**
 * Canonical VenueFeeSchedule entity.
 * From WebSocket VenueFeeScheduleData.
 */
export interface VenueFeeSchedule {
  sequenceId: number
  publicId: string
  timestamp: Date
  sessionId: string
  topic?: string | null
  exchange: string
  instrumentPublicId: string | null
  feeTier: string
  makerBps: number
  takerBps: number
  minVolume30d: number | null
  currency: string
}

/**
 * Canonical EgressActiveReservation entity.
 * From REST API EgressActiveReservationSnapshot.
 */
export interface EgressActiveReservation {
  exchange: string
  trafficClass: 'public' | 'private'
  container?: string
}

/**
 * Canonical EgressConnection entity.
 * From REST API EgressConnectionSnapshot.
 */
export interface EgressConnection {
  host: string
  kind: 'ws' | 'rest'
  exchange: string
  trafficClass: 'public' | 'private'
  container?: string
  count: number
  lastSeenAt?: Date | null
}

/**
 * Canonical EgressRouteStatus entity.
 * From REST API EgressRouteStatusSnapshot.
 */
export interface EgressRouteStatus {
  id: string | number
  kind: 'direct' | 'socks5'
  proxyUrl?: string | null
  region?: string | null
  exitIp?: string | null
  provider?: string | null
  priority: number
  allowedExchanges?: string[]
  enabled: boolean
  quarantined: boolean
  quarantineSecondsRemaining: number | null
  inUseCount: number
  activeReservations?: Record<string, unknown>[]
  connections?: Record<string, unknown>[]
  transfer?: Record<string, unknown> | null
}

/**
 * Canonical EgressTransfer entity.
 * From REST API EgressTransferSnapshot.
 */
export interface EgressTransfer {
  interface: string
  socks5ListenPort: number
  rxBytes: number
  txBytes: number
  rxRateBytesPerSecond?: number | null
  txRateBytesPerSecond?: number | null
  latestHandshakeAt?: Date | null
  counterReset: boolean
  sampledAt: Date
  sampleAgeSeconds: number
  stale: boolean
}

/**
 * Canonical TopicMetric entity.
 * From REST API TopicMetricSnapshot.
 */
export interface TopicMetric {
  activeSubscribers?: number
  received?: number
  forwarded?: number
  throttled?: number
  dropped?: number
  timeout?: number
  errors?: number
  invalidMessages?: number
  lastMessageTs?: number
  throttleMs?: number | null
  pattern?: string | null
}


/**
 * LiveHaltReset request entity.
 * Use with liveHaltResetToAPI() transform.
 */
export interface LiveHaltReset {
  reason: string
  overrideUnresolved?: boolean
  episodeId: string
  releaseAnchorIds?: string[]
}

/**
 * LiveHaltStop request entity.
 * Use with liveHaltStopToAPI() transform.
 */
export interface LiveHaltStop {
  reason: string
}

/**
 * LiveLossFunding request entity.
 * Use with liveLossFundingToAPI() transform.
 */
export interface LiveLossFunding {
  walletPublicId: string
  reason: string
  anchorId: string
  ledgerIds: string[]
}

/**
 * LiveLossReanchor request entity.
 * Use with liveLossReanchorToAPI() transform.
 */
export interface LiveLossReanchor {
  walletPublicId: string
  reason: string
  confirmNoPendingWithdrawals: boolean
  anchorId: string
  confirmNewBudget: boolean
}

/**
 * LiveLossSeal request entity.
 * Use with liveLossSealToAPI() transform.
 */
export interface LiveLossSeal {
  walletPublicId: string
  reason: string
  confirmNoPendingWithdrawals: boolean
}

/**
 * Login request entity.
 * Use with loginToAPI() transform.
 */
export interface Login {
  sequenceId: number
  publicId: string
  timestamp: Date
  sessionId: string
  topic?: string | null
  payload: Record<string, unknown>
}

/**
 * RefreshToken request entity.
 * Use with refreshTokenToAPI() transform.
 */
export interface RefreshToken {
  sequenceId: number
  publicId: string
  timestamp: Date
  sessionId: string
  topic?: string | null
  payload: Record<string, unknown>
}

/**
 * UpdateAuthMe request entity.
 * Use with updateAuthMeToAPI() transform.
 */
export interface UpdateAuthMe {
  sequenceId: number
  publicId: string
  timestamp: Date
  sessionId: string
  topic?: string | null
  payload: Record<string, unknown>
}

/**
 * CreateUser request entity.
 * Use with createUserToAPI() transform.
 */
export interface CreateUser {
  sequenceId: number
  publicId: string
  timestamp: Date
  sessionId: string
  topic?: string | null
  payload: Record<string, unknown>
}

/**
 * UpdateUser request entity.
 * Use with updateUserToAPI() transform.
 */
export interface UpdateUser {
  sequenceId: number
  publicId: string
  timestamp: Date
  sessionId: string
  topic?: string | null
  payload: Record<string, unknown>
}

/**
 * DeactivateUser request entity.
 * Use with deactivateUserToAPI() transform.
 */
export interface DeactivateUser {
  sequenceId: number
  publicId: string
  timestamp: Date
  sessionId: string
  topic?: string | null
  payload: Record<string, unknown>
}

/**
 * ChangePassword request entity.
 * Use with changePasswordToAPI() transform.
 */
export interface ChangePassword {
  sequenceId: number
  publicId: string
  timestamp: Date
  sessionId: string
  topic?: string | null
  payload: Record<string, unknown>
}

/**
 * AdminResetPassword request entity.
 * Use with adminResetPasswordToAPI() transform.
 */
export interface AdminResetPassword {
  sequenceId: number
  publicId: string
  timestamp: Date
  sessionId: string
  topic?: string | null
  payload: Record<string, unknown>
}

/**
 * RemoveSetting request entity.
 * Use with removeSettingToAPI() transform.
 */
export interface RemoveSetting {
  sequenceId: number
  publicId: string
  timestamp: Date
  sessionId: string
  topic?: string | null
  payload: Record<string, unknown>
}

/**
 * DelegateCreate request entity.
 * Use with delegateCreateToAPI() transform.
 */
export interface DelegateCreate {
  sequenceId: number
  publicId: string
  timestamp: Date
  sessionId: string
  topic?: string | null
  payload: Record<string, unknown>
}

/**
 * DelegateCapsUpdate request entity.
 * Use with delegateCapsUpdateToAPI() transform.
 */
export interface DelegateCapsUpdate {
  sequenceId: number
  publicId: string
  timestamp: Date
  sessionId: string
  topic?: string | null
  payload: Record<string, unknown>
}

/**
 * DelegateDeactivate request entity.
 * Use with delegateDeactivateToAPI() transform.
 */
export interface DelegateDeactivate {
  sequenceId: number
  publicId: string
  timestamp: Date
  sessionId: string
  topic?: string | null
  payload: Record<string, unknown>
}

/**
 * ResearcherCreate request entity.
 * Use with researcherCreateToAPI() transform.
 */
export interface ResearcherCreate {
  sequenceId: number
  publicId: string
  timestamp: Date
  sessionId: string
  topic?: string | null
  payload: Record<string, unknown>
}

/**
 * ResearcherDeactivate request entity.
 * Use with researcherDeactivateToAPI() transform.
 */
export interface ResearcherDeactivate {
  sequenceId: number
  publicId: string
  timestamp: Date
  sessionId: string
  topic?: string | null
  payload: Record<string, unknown>
}

/**
 * AiReviewDecision request entity.
 * Use with aiReviewDecisionToAPI() transform.
 */
export interface AiReviewDecision {
  decision: string
  rationale?: string | null
}

/**
 * BacktestCompare request entity.
 * Use with backtestCompareToAPI() transform.
 */
export interface BacktestCompare {
  sequenceId: number
  publicId: string
  timestamp: Date
  sessionId: string
  topic?: string | null
  payload: Record<string, unknown>
}

/**
 * ConsentApprove request entity.
 * Use with consentApproveToAPI() transform.
 */
export interface ConsentApprove {
  sequenceId: number
  publicId: string
  timestamp: Date
  sessionId: string
  topic?: string | null
  payload: Record<string, unknown>
}

/**
 * ConsentDeny request entity.
 * Use with consentDenyToAPI() transform.
 */
export interface ConsentDeny {
  sequenceId: number
  publicId: string
  timestamp: Date
  sessionId: string
  topic?: string | null
  payload: Record<string, unknown>
}

/**
 * ProcessCreate request entity.
 * Use with processCreateToAPI() transform.
 */
export interface ProcessCreate {
  sequenceId: number
  publicId: string
  timestamp: Date
  sessionId: string
  topic?: string | null
  payload: Record<string, unknown>
}

/**
 * ProcessStart request entity.
 * Use with processStartToAPI() transform.
 */
export interface ProcessStart {
  sequenceId: number
  publicId: string
  timestamp: Date
  sessionId: string
  topic?: string | null
  payload: Record<string, unknown>
}

/**
 * ProcessDesiredState request entity.
 * Use with processDesiredStateToAPI() transform.
 */
export interface ProcessDesiredState {
  sequenceId: number
  publicId: string
  timestamp: Date
  sessionId: string
  topic?: string | null
  payload: Record<string, unknown>
}

/**
 * ProcessConfigScope request entity.
 * Use with processConfigScopeToAPI() transform.
 */
export interface ProcessConfigScope {
  sequenceId: number
  publicId: string
  timestamp: Date
  sessionId: string
  topic?: string | null
  payload: Record<string, unknown>
}
