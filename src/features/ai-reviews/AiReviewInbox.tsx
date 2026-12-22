import React, { useMemo, useState } from 'react'
import { Activity, Check, Inbox as InboxIcon, Loader2, MailOpen, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { EmptyState } from '../../components/ui'
import { useAuth } from '../../stores/auth'
import { formatDateTime } from '../../lib/dateFormat'
import type { AppLocale } from '../../i18n/types'
import type { AdminAiReviewItem } from '../../types/api'
import { Permission } from '../../types/permissions.generated'
import {
  useAiReviewActivity,
  useAiReviewDetail,
  useAiReviews,
  useMarketViews,
  usePendingAiReviews,
  useSubmitAiReviewDecision,
} from '../../hooks/queries/ai-reviews'
import { AiReviewActivityRow } from './AiReviewActivityRow'

const ACTIVITY_DISPLAY_LIMIT = 50

/**
 * Delegate-facing AI Review inbox.
 *
 * Two surfaces stitched together:
 *
 *   1. **Pending list** — REST snapshot from ``GET /api/ai-reviews/pending``;
 *      WebSocket events and reconnects invalidate it when authoritative state
 *      may have changed.
 *   2. **Activity stream** — WS-driven view of the last
 *      ``ACTIVITY_DISPLAY_LIMIT`` frames maintained by
 *      :class:`WSDispatcher`. Reverses chronological order so the
 *      most recent event is at the top.
 *
 * Principals without both the delegate lifecycle identity and the
 * effective signal-read capability use the read-only audit surface instead.
 * Decision controls are independently gated by the dedicated review-decision
 * capability, mirroring the backend gate on
 * `POST /api/ai-reviews/{id}/decision`.
 */
export function AiReviewInbox(): React.ReactElement {
  const { t } = useTranslation('aiReviews')
  const { user, hasPermission } = useAuth()
  const canReadPending = user?.delegate_public_id != null && hasPermission(Permission.READ_SIGNALS)
  const canSubmitDecision = hasPermission(Permission.SUBMIT_AI_REVIEW_DECISION)
  const pendingQuery = usePendingAiReviews()
  const activity = useAiReviewActivity()
  const recent = useMemo(() => [...activity].slice(-ACTIVITY_DISPLAY_LIMIT).reverse(), [activity])

  if (!canReadPending) {
    return <AuditDecisionsView />
  }

  return (
    <div className='p-6 space-y-6'>
      <header>
        <h1 className='text-2xl font-bold'>{t('page.title')}</h1>
        <p className='text-sm text-muted-500'>{t('page.subtitle')}</p>
      </header>

      <PendingReviewsSection
        loading={pendingQuery.isLoading}
        error={pendingQuery.error}
        items={pendingQuery.data?.items ?? []}
        canSubmitDecision={canSubmitDecision}
      />

      <ActivitySection frames={recent} totalBuffered={activity.length} />
    </div>
  )
}

interface PendingReviewItem {
  review_public_id: string
  selected_delegate_public_id: string
  wallet_public_id: string
  dispatch_version: number
  status: string
  deadline: string | Date
  fanout_after: string | Date
  instrument?: string | null | undefined
  signal_envelope?: Record<string, unknown> | null | undefined
}

const truncate120 = (text: string): string => (text.length > 120 ? `${text.slice(0, 120)}…` : text)

function InstrumentCell({
  instrument,
  badge,
}: Readonly<{ instrument: string | null; badge?: React.ReactNode }>): React.ReactElement {
  return (
    <td className='px-4 py-2 font-mono text-xs text-alpine-900'>
      {instrument ?? <span className='text-muted-500'>—</span>}
      {badge}
    </td>
  )
}

function TruncatedCell({ text }: Readonly<{ text: string | null }>): React.ReactElement {
  return (
    <td className='px-4 py-2 max-w-md text-xs text-alpine-700'>
      {text === null || text.length === 0 ? (
        <span className='text-muted-500'>—</span>
      ) : (
        <span title={text}>{truncate120(text)}</span>
      )}
    </td>
  )
}

function ReviewSectionState({
  loading,
  error,
  isEmpty,
  loadingText,
  errorText,
  emptyIcon,
  emptyTitle,
  emptyMessage,
  children,
}: Readonly<{
  loading: boolean
  error: Error | null
  isEmpty: boolean
  loadingText: string
  errorText: string
  emptyIcon: React.ReactNode
  emptyTitle: string
  emptyMessage: string
  children: React.ReactNode
}>): React.ReactElement {
  if (loading) {
    return (
      <div className='flex items-center gap-2 text-muted-500 text-sm'>
        <Loader2 className='w-4 h-4 animate-spin' />
        {loadingText}
      </div>
    )
  }

  if (error !== null) {
    return (
      <div className='p-3 rounded-lg bg-loss-50 border border-loss-200 text-loss-800 text-sm'>
        {errorText}
      </div>
    )
  }

  if (isEmpty) {
    return <EmptyState icon={emptyIcon} title={emptyTitle} message={emptyMessage} />
  }

  return <>{children}</>
}

function ReviewTable({
  headers,
  children,
}: Readonly<{ headers: readonly string[]; children: React.ReactNode }>): React.ReactElement {
  return (
    <div className='overflow-x-auto border border-dark-600 rounded-lg'>
      <table className='min-w-full text-sm'>
        <thead className='bg-dark-700 text-muted-700 text-left'>
          <tr>
            {headers.map(header => (
              <th key={header} className='px-4 py-2 font-semibold'>
                {header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className='divide-y divide-dark-600'>{children}</tbody>
      </table>
    </div>
  )
}

function PendingReviewRow({
  item,
  canSubmitDecision,
}: Readonly<{
  item: PendingReviewItem
  canSubmitDecision: boolean
}>): React.ReactElement {
  const { t, i18n } = useTranslation('aiReviews')
  const { hasPermission } = useAuth()
  const [rationale, setRationale] = useState('')
  const submit = useSubmitAiReviewDecision()
  const thesis = (item.signal_envelope?.['thesis'] ?? null) as string | null
  const side = (item.signal_envelope?.['side'] ?? null) as string | null
  const isSubmitting = submit.isPending

  const submitDecision = (decision: 'approve' | 'reject'): void => {
    if (!hasPermission(Permission.SUBMIT_AI_REVIEW_DECISION)) return

    submit.mutate({
      reviewPublicId: item.review_public_id,
      decision,
      ...(rationale.length > 0 ? { rationale } : {}),
    })
  }

  return (
    <tr data-testid={`pending-review-row-${item.review_public_id}`}>
      <InstrumentCell
        instrument={item.instrument ?? null}
        badge={
          side !== null && (
            <span className='ml-2 rounded bg-brand-50 px-1.5 py-0.5 text-[10px] uppercase text-brand-700'>
              {side}
            </span>
          )
        }
      />
      <TruncatedCell text={thesis} />
      <td className='px-4 py-2'>{item.status}</td>
      <td className='px-4 py-2 text-muted-600'>
        {formatDateTime(new Date(item.deadline), i18n.language as AppLocale)}
      </td>
      <td className='px-4 py-2'>
        {canSubmitDecision ? (
          <div className='flex flex-col gap-2 min-w-[12rem]'>
            <input
              id={`ai-review-rationale-${item.review_public_id}`}
              name={`rationale-${item.review_public_id}`}
              type='text'
              placeholder={t('pending.rationalePlaceholder')}
              value={rationale}
              onChange={event => setRationale(event.target.value)}
              disabled={isSubmitting}
              aria-label={t('pending.rationaleAriaLabel', { reviewId: item.review_public_id })}
              className='rounded border border-dark-600 bg-alpine-50 px-2 py-1 text-xs text-alpine-900 placeholder-muted-500 focus:border-brand-500 focus:outline-hidden focus:ring-1 focus:ring-brand-500 disabled:opacity-50'
            />
            <div className='flex gap-2'>
              <button
                type='button'
                onClick={() => submitDecision('approve')}
                disabled={isSubmitting}
                data-testid={`approve-${item.review_public_id}`}
                className='inline-flex items-center gap-1 rounded border border-gain-500 px-2 py-1 text-xs font-medium text-gain-700 hover:bg-gain-50 disabled:cursor-not-allowed disabled:opacity-50'
              >
                <Check size={12} />
                {t('pending.approve')}
              </button>
              <button
                type='button'
                onClick={() => submitDecision('reject')}
                disabled={isSubmitting}
                data-testid={`reject-${item.review_public_id}`}
                className='inline-flex items-center gap-1 rounded border border-loss-500 px-2 py-1 text-xs font-medium text-loss-700 hover:bg-loss-50 disabled:cursor-not-allowed disabled:opacity-50'
              >
                <X size={12} />
                {t('pending.reject')}
              </button>
            </div>
            {submit.isError && (
              <span className='text-[10px] text-loss-700' role='alert'>
                {t('pending.submitError', { message: submit.error.message })}
              </span>
            )}
          </div>
        ) : (
          <span className='text-muted-500'>—</span>
        )}
      </td>
    </tr>
  )
}

function PendingReviewsSection({
  loading,
  error,
  items,
  canSubmitDecision,
}: Readonly<{
  loading: boolean
  error: Error | null
  items: ReadonlyArray<{
    review_public_id: string
    selected_delegate_public_id: string
    wallet_public_id: string
    dispatch_version: number
    status: string
    deadline: string | Date
    fanout_after: string | Date
    instrument?: string | null | undefined
    signal_envelope?: Record<string, unknown> | null | undefined
  }>
  canSubmitDecision: boolean
}>): React.ReactElement {
  const { t } = useTranslation('aiReviews')
  const errorText = error !== null ? t('pending.loadError', { message: error.message }) : ''

  return (
    <section>
      <div className='flex items-center gap-2 mb-3'>
        <InboxIcon className='w-4 h-4 text-brand-600' />
        <h2 className='text-sm font-semibold text-muted-800'>{t('pending.title')}</h2>
      </div>
      <ReviewSectionState
        loading={loading}
        error={error}
        isEmpty={items.length === 0}
        loadingText={t('pending.loading')}
        errorText={errorText}
        emptyIcon={<MailOpen className='w-5 h-5' />}
        emptyTitle={t('pending.emptyTitle')}
        emptyMessage={t('pending.emptyMessage')}
      >
        <ReviewTable
          headers={[
            t('pending.columns.instrument'),
            t('pending.columns.thesis'),
            t('pending.columns.status'),
            t('pending.columns.deadline'),
            t('pending.columns.decision'),
          ]}
        >
          {items.map(item => (
            <PendingReviewRow
              key={item.review_public_id}
              item={item}
              canSubmitDecision={canSubmitDecision}
            />
          ))}
        </ReviewTable>
      </ReviewSectionState>
    </section>
  )
}

function ActivitySection({
  frames,
  totalBuffered,
}: Readonly<{
  frames: ReadonlyArray<Parameters<typeof AiReviewActivityRow>[0]['frame']>
  totalBuffered: number
}>): React.ReactElement {
  const { t } = useTranslation('aiReviews')
  let summary = t('activity.summaryEmpty')

  if (totalBuffered > 0) {
    summary = t('activity.summaryCount', { shown: frames.length, total: totalBuffered })
  }

  let content: React.ReactNode

  if (frames.length === 0) {
    content = (
      <EmptyState
        icon={<Activity className='w-5 h-5' />}
        title={t('activity.emptyTitle')}
        message={t('activity.emptyMessage')}
      />
    )
  } else {
    content = (
      <ul
        data-testid='ai-review-activity-list'
        className='border border-dark-600 rounded-lg bg-alpine-50 dark:bg-dark-800'
      >
        {frames.map(frame => (
          <AiReviewActivityRow
            key={`${frame.type}|${frame.review_public_id}|${frame.dispatch_version}`}
            frame={frame}
          />
        ))}
      </ul>
    )
  }

  return (
    <section>
      <div className='flex items-center justify-between mb-3'>
        <div className='flex items-center gap-2'>
          <Activity className='w-4 h-4 text-brand-600' />
          <h2 className='text-sm font-semibold text-muted-800'>{t('activity.title')}</h2>
        </div>
        <span className='text-xs text-muted-500'>{summary}</span>
      </div>
      {content}
    </section>
  )
}

const TERMINAL_REVIEW_STATUSES = new Set([
  'resolved_approved',
  'resolved_rejected',
  'timeout',
  'superseded',
])

function MarketResearchSection(): React.ReactElement {
  const { t, i18n } = useTranslation('aiReviews')
  const marketViewsQuery = useMarketViews()
  const data = marketViewsQuery.data
  const latestView = data?.active_view ?? data?.views[0] ?? null
  const rounds = data?.recent_rounds ?? []
  const error = marketViewsQuery.error
  const errorText = error !== null ? t('research.loadError', { message: error.message }) : ''
  const completedCount = rounds.filter(round => round.status === 'completed').length
  const pendingCount = rounds.filter(round => round.status === 'pending').length
  const supersededCount = rounds.filter(round => round.status === 'superseded').length

  return (
    <section data-testid='market-research-section'>
      <div className='flex items-center gap-2 mb-3'>
        <Activity className='w-4 h-4 text-brand-600' />
        <h2 className='text-sm font-semibold text-muted-800'>{t('research.title')}</h2>
      </div>
      <ReviewSectionState
        loading={marketViewsQuery.isLoading}
        error={error}
        isEmpty={latestView === null && rounds.length === 0}
        loadingText={t('research.loading')}
        errorText={errorText}
        emptyIcon={<Activity className='w-5 h-5' />}
        emptyTitle={t('research.emptyTitle')}
        emptyMessage={t('research.emptyMessage')}
      >
        <div className='space-y-3 rounded-lg border border-dark-600 bg-alpine-50 p-4 text-sm'>
          {latestView !== null && (
            <div className='space-y-2' data-testid='market-view-card'>
              <div className='flex flex-wrap items-center gap-2'>
                <span
                  className={
                    latestView.is_active
                      ? 'rounded bg-gain-50 px-2 py-0.5 text-xs font-medium text-gain-700'
                      : 'rounded bg-dark-700 px-2 py-0.5 text-xs font-medium text-muted-600'
                  }
                >
                  {latestView.is_active ? t('research.activeBadge') : t('research.expiredBadge')}
                </span>
                <span className='rounded bg-info-50 px-2 py-0.5 text-xs text-info-700'>
                  {t('research.regimeLabel', { regime: latestView.regime })}
                </span>
                <span className='rounded bg-brand-50 px-2 py-0.5 text-xs text-brand-700'>
                  {t('research.biasLabel', { bias: latestView.bias })}
                </span>
                <span className='text-xs text-muted-700'>
                  {t('research.confidenceLabel', {
                    confidence: Math.round(latestView.confidence * 100),
                  })}
                </span>
                <span className='text-xs text-muted-500'>
                  {t('research.validUntilLabel', {
                    time: formatDateTime(
                      new Date(latestView.valid_until),
                      i18n.language as AppLocale
                    ),
                  })}
                </span>
              </div>
              <p className='text-xs text-alpine-800 whitespace-pre-wrap'>{latestView.rationale}</p>
              {latestView.key_risks.length > 0 && (
                <div className='space-y-1'>
                  <div className='text-[11px] font-medium text-muted-600'>
                    {t('research.keyRisksLabel')}
                  </div>
                  <div className='flex flex-wrap gap-1.5'>
                    {latestView.key_risks.map(risk => (
                      <span
                        key={risk}
                        className='rounded border border-dark-600 bg-dark-700 px-2 py-0.5 text-[11px] text-muted-700'
                      >
                        {risk}
                      </span>
                    ))}
                  </div>
                </div>
              )}
              <div className='text-[11px] text-muted-500'>
                {t('research.sourcesLabel', { count: latestView.sources.length })}
              </div>
            </div>
          )}
          {rounds.length > 0 && (
            <div className='border-t border-dark-600 pt-2 text-xs text-muted-600'>
              {t('research.roundsSummary', {
                completed: completedCount,
                pending: pendingCount,
                superseded: supersededCount,
              })}
            </div>
          )}
        </div>
      </ReviewSectionState>
    </section>
  )
}

/**
 * Permission-gated read-only AI decisions view.
 *
 * Principals without pending-decision capability use this surface to answer
 * "what did the AI decide?" by polling the permission-scoped
 * `GET /api/ai-reviews`, which returns terminal decided rows with the
 * decision and rationale.
 */
function AuditDecisionsView(): React.ReactElement {
  const { t, i18n } = useTranslation('aiReviews')
  const { hasPermission } = useAuth()
  const canReadMarketViews = hasPermission(Permission.READ_MARKET_VIEWS)
  const reviewsQuery = useAiReviews()
  const items = reviewsQuery.data?.items ?? []
  const error = reviewsQuery.error
  const errorText = error !== null ? t('decisions.loadError', { message: error.message }) : ''

  return (
    <div className='p-6 space-y-6'>
      <header>
        <h1 className='text-2xl font-bold'>{t('decisions.title')}</h1>
        <p className='text-sm text-muted-500'>{t('decisions.subtitle')}</p>
      </header>
      {canReadMarketViews && <MarketResearchSection />}
      <section>
        <div className='flex items-center gap-2 mb-3'>
          <InboxIcon className='w-4 h-4 text-brand-600' />
          <h2 className='text-sm font-semibold text-muted-800'>{t('decisions.sectionTitle')}</h2>
        </div>
        <ReviewSectionState
          loading={reviewsQuery.isLoading}
          error={error}
          isEmpty={items.length === 0}
          loadingText={t('decisions.loading')}
          errorText={errorText}
          emptyIcon={<MailOpen className='w-5 h-5' />}
          emptyTitle={t('decisions.emptyTitle')}
          emptyMessage={t('decisions.emptyMessage')}
        >
          <ReviewTable
            headers={[
              t('pending.columns.instrument'),
              t('decisions.columns.strategy'),
              t('pending.columns.status'),
              t('pending.columns.decision'),
              t('decisions.columns.rationale'),
              t('decisions.columns.decidedAt'),
              t('decisions.columns.details'),
            ]}
          >
            {items.map(item => (
              <AiDecisionRow key={item.review_public_id} item={item} locale={i18n.language} />
            ))}
          </ReviewTable>
        </ReviewSectionState>
      </section>
    </div>
  )
}

function AiDecisionDetailPanel({
  item,
}: Readonly<{ item: AdminAiReviewItem }>): React.ReactElement {
  const { t } = useTranslation('aiReviews')
  const envelope = item.signal_envelope ?? {}
  const closeValue = typeof envelope['close'] === 'number' ? envelope['close'] : null
  const strengthValue =
    typeof envelope['proposed_strength'] === 'number' ? envelope['proposed_strength'] : null
  const isTerminal = item.resolved_at !== null || TERMINAL_REVIEW_STATUSES.has(item.status)
  const detailQuery = useAiReviewDetail(item.review_public_id, isTerminal)

  let aftermathContent: React.ReactNode

  if (!isTerminal) {
    aftermathContent = <p className='text-xs text-muted-500'>{t('decisions.aftermathPending')}</p>
  } else if (detailQuery.isLoading) {
    aftermathContent = (
      <div className='flex items-center gap-2 text-xs text-muted-500'>
        <Loader2 className='w-3 h-3 animate-spin' />
        {t('decisions.aftermathLoading')}
      </div>
    )
  } else if (detailQuery.error !== null) {
    aftermathContent = (
      <p className='text-xs text-loss-700'>
        {t('decisions.aftermathError', { message: detailQuery.error.message })}
      </p>
    )
  } else if (detailQuery.data !== undefined) {
    aftermathContent = (
      <p className='text-xs text-alpine-800'>
        {t('decisions.aftermathCounts', {
          orders: detailQuery.data.orders.length,
          executions: detailQuery.data.executions.length,
          positions: detailQuery.data.current_positions.length,
        })}
      </p>
    )
  }

  return (
    <div className='space-y-3 bg-dark-700/40 p-3 rounded-lg text-xs'>
      <div>
        <div className='font-semibold text-muted-700 mb-1'>{t('decisions.fullRationale')}</div>
        <p className='whitespace-pre-wrap text-alpine-900'>
          {item.rationale === null || item.rationale.length === 0
            ? t('decisions.noRationale')
            : item.rationale}
        </p>
      </div>
      {(closeValue !== null || strengthValue !== null) && (
        <div>
          <div className='font-semibold text-muted-700 mb-1'>{t('decisions.signalContext')}</div>
          <div className='flex flex-wrap gap-2'>
            {closeValue !== null && (
              <span className='rounded border border-dark-600 bg-alpine-50 px-2 py-0.5 font-mono text-alpine-900'>
                {t('decisions.closePrice', { price: String(closeValue) })}
              </span>
            )}
            {strengthValue !== null && (
              <span className='rounded border border-dark-600 bg-alpine-50 px-2 py-0.5 font-mono text-alpine-900'>
                {t('decisions.proposedStrength', { strength: String(strengthValue) })}
              </span>
            )}
          </div>
        </div>
      )}
      <div>
        <div className='font-semibold text-muted-700 mb-1'>{t('decisions.aftermathTitle')}</div>
        {aftermathContent}
      </div>
    </div>
  )
}

function AiDecisionRow({
  item,
  locale,
}: Readonly<{ item: AdminAiReviewItem; locale: string }>): React.ReactElement {
  const { t } = useTranslation('aiReviews')
  const [expanded, setExpanded] = useState(false)
  const envelope = item.signal_envelope ?? {}
  const instrument =
    item.instrument ?? ((envelope['instrument'] ?? envelope['symbol'] ?? null) as string | null)
  const strategy =
    typeof envelope['strategy'] === 'string' ? envelope['strategy'] : item.strategy_public_id
  const proposedSide = (envelope['proposed_side'] ?? envelope['side'] ?? null) as string | null
  const rationale = item.rationale

  return (
    <>
      <tr data-testid={`ai-decision-row-${item.review_public_id}`}>
        <InstrumentCell
          instrument={instrument}
          badge={
            proposedSide !== null && (
              <span className='ml-2 rounded bg-brand-50 px-1.5 py-0.5 text-[10px] uppercase text-brand-700'>
                {proposedSide}
              </span>
            )
          }
        />
        <td className='px-4 py-2 font-mono text-xs text-muted-700'>{strategy}</td>
        <td className='px-4 py-2'>{item.status}</td>
        <td className='px-4 py-2'>
          {item.decision === null ? (
            <span className='text-muted-500'>{t('decisions.decisionPending')}</span>
          ) : (
            <span
              className={item.decision === 'approve' ? 'text-gain-700' : 'text-loss-700'}
              data-testid={`ai-decision-value-${item.review_public_id}`}
            >
              {item.decision === 'approve' ? t('pending.approve') : t('pending.reject')}
            </span>
          )}
        </td>
        <TruncatedCell text={rationale} />
        <td className='px-4 py-2 text-muted-600'>
          {item.resolved_at === null ? (
            <span className='text-muted-500'>—</span>
          ) : (
            formatDateTime(new Date(item.resolved_at), locale as AppLocale)
          )}
        </td>
        <td className='px-4 py-2'>
          <button
            type='button'
            onClick={() => setExpanded(prev => !prev)}
            aria-expanded={expanded}
            aria-label={t('decisions.detailAriaLabel', { reviewId: item.review_public_id })}
            data-testid={`toggle-ai-decision-${item.review_public_id}`}
            className='rounded border border-dark-600 px-2 py-1 text-xs font-medium text-alpine-900 hover:bg-dark-700'
          >
            {expanded ? t('decisions.hideDetails') : t('decisions.showDetails')}
          </button>
        </td>
      </tr>
      {expanded && (
        <tr data-testid={`ai-decision-detail-${item.review_public_id}`}>
          <td colSpan={7} className='px-4 py-3'>
            <AiDecisionDetailPanel item={item} />
          </td>
        </tr>
      )}
    </>
  )
}
