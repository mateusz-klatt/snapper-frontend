import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { AiReviewInbox } from './AiReviewInbox'
import type { AiReviewActivityFrame } from '../../stores/wsDispatcher'

const mockUseAuth = vi.fn()
const mockUsePendingAiReviews = vi.fn()
const mockUseAiReviewActivity = vi.fn()
const mockUseAiReviewDetail = vi.fn()
const mockUseAiReviews = vi.fn()
const mockUseMarketViews = vi.fn()
const mockSubmitMutate = vi.fn()

const auditAuth = () => ({
  user: { role: 'viewer', delegate_public_id: null },
  hasPermission: (permission: string) => permission === 'read:ai_reviews',
})

const pendingAuth = () => ({
  user: { role: 'ai_delegate', delegate_public_id: 'delegate-1' },
  hasPermission: (permission: string) =>
    permission === 'read:signals' || permission === 'submit:ai_review_decision',
})

interface MockSubmitState {
  mutate: typeof mockSubmitMutate
  isPending: boolean
  isError: boolean
  error: Error | null
}

const mockUseSubmitAiReviewDecision = vi.fn<() => MockSubmitState>(() => ({
  mutate: mockSubmitMutate,
  isPending: false,
  isError: false,
  error: null,
}))

vi.mock('../../stores/auth', () => ({
  useAuth: () => mockUseAuth(),
}))

vi.mock('../../hooks/queries/ai-reviews', () => ({
  usePendingAiReviews: () => mockUsePendingAiReviews(),
  useAiReviewActivity: () => mockUseAiReviewActivity(),
  useAiReviewDetail: (...args: unknown[]) => mockUseAiReviewDetail(...args),
  useAiReviews: () => mockUseAiReviews(),
  useMarketViews: () => mockUseMarketViews(),
  useSubmitAiReviewDecision: () => mockUseSubmitAiReviewDecision(),
}))

const renderWithProviders = (ui: ReactNode): ReturnType<typeof render> => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })

  return render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>)
}

const requestFrame = {
  type: 'ai_review.request',
  sequence_id: 1,
  public_id: 'pub-r1',
  timestamp: '2026-04-27T10:00:00Z',
  session_id: 'sess-1',
  review_public_id: 'rev-1',
  user_public_id: 'u-1',
  strategy_public_id: 's-1',
  wallet_public_id: 'w-1',
  instrument_public_id: 'i-1',
  selected_delegate_public_id: 'd-1',
  deadline: '2026-04-27T10:05:00Z',
  signal_envelope: {},
  instrument_metadata: {},
  dispatch_version: 0,
} as unknown as AiReviewActivityFrame

describe('AiReviewInbox', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockUseAuth.mockReturnValue(auditAuth())
    mockUsePendingAiReviews.mockReturnValue({
      isLoading: false,
      error: null,
      data: { items: [], count: 0 },
    })
    mockUseAiReviewActivity.mockReturnValue([])
    mockUseAiReviewDetail.mockReturnValue({
      isLoading: false,
      error: null,
      data: undefined,
    })
    mockUseAiReviews.mockReturnValue({
      isLoading: false,
      error: null,
      data: { items: [], count: 0 },
    })
    mockUseMarketViews.mockReturnValue({
      isLoading: false,
      error: null,
      data: { active_view: null, views: [], recent_rounds: [] },
    })
  })

  const _decidedItem = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
    review_public_id: 'rev-dec-1',
    strategy_public_id: 'strat-1',
    user_public_id: 'user-1',
    operator_public_id: 'op-1',
    wallet_public_id: 'wal-1',
    instrument_public_id: 'inst-1',
    selected_delegate_public_id: 'del-1',
    responding_delegate_public_id: 'del-1',
    status: 'resolved_approved',
    decision: 'approve',
    rationale: 'looks tight',
    resolution_mode: 'pick_one_primary',
    dispatch_version: 0,
    created_at: '2026-07-08T10:00:00Z',
    resolved_at: '2026-07-08T10:00:30Z',
    deadline: '2026-07-08T10:05:00Z',
    signal_envelope: { instrument: 'BTC-USD', side: 'buy' },
    ...overrides,
  })

  it('shows the audit decisions loading state', () => {
    mockUseAiReviews.mockReturnValue({ isLoading: true, error: null, data: undefined })
    renderWithProviders(<AiReviewInbox />)
    expect(screen.getByText(/Loading AI decisions/)).toBeTruthy()
  })

  it('shows the audit decisions error state', () => {
    mockUseAiReviews.mockReturnValue({
      isLoading: false,
      error: new Error('reviews 503'),
      data: undefined,
    })
    renderWithProviders(<AiReviewInbox />)
    expect(screen.getByText(/reviews 503/)).toBeTruthy()
  })

  it('shows the audit decisions empty state', () => {
    renderWithProviders(<AiReviewInbox />)
    expect(screen.getByText('No AI decisions yet')).toBeTruthy()
  })

  it('renders a decision row with instrument, decision, and rationale in the audit view', () => {
    mockUseAiReviews.mockReturnValue({
      isLoading: false,
      error: null,
      data: { items: [_decidedItem()], count: 1 },
    })
    renderWithProviders(<AiReviewInbox />)
    expect(screen.getByTestId('ai-decision-row-rev-dec-1')).toBeTruthy()
    expect(screen.getByText('BTC-USD')).toBeTruthy()
    expect(screen.getByTestId('ai-decision-value-rev-dec-1')).toHaveTextContent('Approve')
    expect(screen.getByText('looks tight')).toBeTruthy()
  })

  it('renders a pending decision with em-dashes for missing rationale and resolved_at', () => {
    mockUseAiReviews.mockReturnValue({
      isLoading: false,
      error: null,
      data: {
        items: [
          _decidedItem({
            review_public_id: 'rev-pending-dec',
            status: 'pending',
            decision: null,
            rationale: null,
            resolved_at: null,
            signal_envelope: {},
          }),
        ],
        count: 1,
      },
    })
    renderWithProviders(<AiReviewInbox />)
    expect(screen.getByText('Pending')).toBeTruthy()
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(3)
  })

  it('truncates a long rationale to 120 chars with an ellipsis', () => {
    const longRationale = 'B'.repeat(150)

    mockUseAiReviews.mockReturnValue({
      isLoading: false,
      error: null,
      data: { items: [_decidedItem({ rationale: longRationale })], count: 1 },
    })
    renderWithProviders(<AiReviewInbox />)
    expect(screen.getByText(`${'B'.repeat(120)}…`)).toBeTruthy()
  })

  it('renders a rejected decision in the loss style', () => {
    mockUseAiReviews.mockReturnValue({
      isLoading: false,
      error: null,
      data: {
        items: [
          _decidedItem({
            review_public_id: 'rev-rej',
            status: 'resolved_rejected',
            decision: 'reject',
            rationale: 'too risky',
          }),
        ],
        count: 1,
      },
    })
    renderWithProviders(<AiReviewInbox />)
    const cell = screen.getByTestId('ai-decision-value-rev-rej')

    expect(cell).toHaveTextContent('Reject')
    expect(cell.className).toContain('text-loss-700')
  })

  it('handles a null signal_envelope without an instrument', () => {
    mockUseAiReviews.mockReturnValue({
      isLoading: false,
      error: null,
      data: {
        items: [_decidedItem({ review_public_id: 'rev-null-env', signal_envelope: null })],
        count: 1,
      },
    })
    renderWithProviders(<AiReviewInbox />)
    expect(screen.getByTestId('ai-decision-row-rev-null-env')).toBeTruthy()
  })

  it('selects the pending surface from capability and delegate state, not role', () => {
    mockUseAuth.mockReturnValue({
      user: { role: 'viewer', delegate_public_id: 'future-delegate' },
      hasPermission: (permission: string) => permission === 'read:signals',
    })

    renderWithProviders(<AiReviewInbox />)

    expect(screen.getByText('No pending reviews')).toBeTruthy()
    expect(screen.queryByText('No AI decisions yet')).toBeNull()
  })

  it('uses the audit surface when delegate state is absent despite signal-read capability', () => {
    mockUseAuth.mockReturnValue({
      user: { role: 'ai_delegate', delegate_public_id: null },
      hasPermission: (permission: string) => permission === 'read:signals',
    })

    renderWithProviders(<AiReviewInbox />)

    expect(screen.getByText('No AI decisions yet')).toBeTruthy()
    expect(screen.queryByText('No pending reviews')).toBeNull()
  })

  it('shows pending reviews without decision controls for READ_SIGNALS without the decision permission', () => {
    mockUseAuth.mockReturnValue({
      user: { role: 'ai_delegate', delegate_public_id: 'delegate-without-orders' },
      hasPermission: (permission: string) => permission === 'read:signals',
    })
    mockUsePendingAiReviews.mockReturnValue({
      isLoading: false,
      error: null,
      data: {
        items: [
          {
            review_public_id: 'rev-read-only',
            selected_delegate_public_id: 'delegate-without-orders',
            wallet_public_id: 'wal-1',
            dispatch_version: 0,
            status: 'pending',
            deadline: '2026-04-27T10:05:00Z',
            fanout_after: '2026-04-27T10:00:00Z',
          },
        ],
        count: 1,
      },
    })

    renderWithProviders(<AiReviewInbox />)

    expect(screen.getByTestId('pending-review-row-rev-read-only')).toBeTruthy()
    expect(screen.queryByTestId('approve-rev-read-only')).toBeNull()
    expect(screen.queryByTestId('reject-rev-read-only')).toBeNull()
    expect(screen.queryByLabelText(/Rationale for review rev-read-only/i)).toBeNull()
    expect(mockSubmitMutate).not.toHaveBeenCalled()
  })

  it('uses the audit surface when delegate state lacks READ_SIGNALS', () => {
    mockUseAuth.mockReturnValue({
      user: { role: 'ai_delegate', delegate_public_id: 'delegate-without-signals' },
      hasPermission: (permission: string) => permission === 'read:ai_reviews',
    })

    renderWithProviders(<AiReviewInbox />)

    expect(screen.getByText('No AI decisions yet')).toBeTruthy()
    expect(screen.queryByText('No pending reviews')).toBeNull()
  })

  it('uses the audit surface when no user profile is available', () => {
    mockUseAuth.mockReturnValue({ user: null, hasPermission: () => true })

    renderWithProviders(<AiReviewInbox />)

    expect(screen.getByText('No AI decisions yet')).toBeTruthy()
  })

  it('renders loading state while pending reviews query is in flight', () => {
    mockUseAuth.mockReturnValue(pendingAuth())
    mockUsePendingAiReviews.mockReturnValue({
      isLoading: true,
      error: null,
      data: undefined,
    })
    renderWithProviders(<AiReviewInbox />)
    expect(screen.getByText(/Loading pending reviews/)).toBeTruthy()
  })

  it('renders error banner when the pending reviews query fails', () => {
    mockUseAuth.mockReturnValue(pendingAuth())
    mockUsePendingAiReviews.mockReturnValue({
      isLoading: false,
      error: new Error('upstream 503'),
      data: undefined,
    })
    renderWithProviders(<AiReviewInbox />)
    expect(screen.getByText(/upstream 503/)).toBeTruthy()
  })

  it('renders empty states when there are no pending reviews and no activity', () => {
    mockUseAuth.mockReturnValue(pendingAuth())
    renderWithProviders(<AiReviewInbox />)
    expect(screen.getByText('No pending reviews')).toBeTruthy()
    expect(screen.getByText('No activity yet')).toBeTruthy()
  })

  it('renders a row per pending review when the snapshot is non-empty', () => {
    mockUseAuth.mockReturnValue(pendingAuth())
    mockUsePendingAiReviews.mockReturnValue({
      isLoading: false,
      error: null,
      data: {
        items: [
          {
            review_public_id: 'rev-pending-1',
            selected_delegate_public_id: 'del-1',
            wallet_public_id: 'wal-1',
            dispatch_version: 0,
            status: 'pending',
            deadline: '2026-04-27T10:05:00Z',
            fanout_after: '2026-04-27T10:00:00Z',
          },
          {
            review_public_id: 'rev-pending-2',
            selected_delegate_public_id: 'del-1',
            wallet_public_id: 'wal-2',
            dispatch_version: 1,
            status: 'pending',
            deadline: '2026-04-27T10:06:00Z',
            fanout_after: '2026-04-27T10:00:30Z',
          },
        ],
        count: 2,
      },
    })
    renderWithProviders(<AiReviewInbox />)
    expect(screen.getByTestId('pending-review-row-rev-pending-1')).toBeTruthy()
    expect(screen.getByTestId('pending-review-row-rev-pending-2')).toBeTruthy()
  })

  it('renders the activity stream and reports buffered count', () => {
    mockUseAuth.mockReturnValue(pendingAuth())
    const frames: AiReviewActivityFrame[] = Array.from({ length: 3 }, (_, i) => ({
      ...(requestFrame as unknown as Record<string, unknown>),
      review_public_id: `rev-${i}`,
      dispatch_version: i,
    })) as unknown as AiReviewActivityFrame[]

    mockUseAiReviewActivity.mockReturnValue(frames)
    renderWithProviders(<AiReviewInbox />)
    expect(screen.getByText('Showing 3 of 3 buffered')).toBeTruthy()
    expect(screen.getByTestId('ai-review-activity-list')).toBeTruthy()
    expect(screen.getByTestId('ai-review-activity-row-rev-0')).toBeTruthy()
    expect(screen.getByTestId('ai-review-activity-row-rev-2')).toBeTruthy()
  })

  it('renders instrument ticker, side badge, and full thesis when supplied', () => {
    mockUseAuth.mockReturnValue(pendingAuth())
    const shortThesis = 'Breakout continuation above $104 after Hormuz tape.'

    mockUsePendingAiReviews.mockReturnValue({
      isLoading: false,
      error: null,
      data: {
        items: [
          {
            review_public_id: 'rev-thesis-short',
            selected_delegate_public_id: 'del-1',
            wallet_public_id: 'wal-1',
            dispatch_version: 0,
            status: 'pending',
            deadline: '2026-04-27T10:05:00Z',
            fanout_after: '2026-04-27T10:00:00Z',
            instrument: 'CLM6-NYMEX',
            signal_envelope: { thesis: shortThesis, side: 'buy' },
          },
        ],
        count: 1,
      },
    })
    renderWithProviders(<AiReviewInbox />)
    expect(screen.getByText('CLM6-NYMEX')).toBeTruthy()
    expect(screen.getByText('buy')).toBeTruthy()
    expect(screen.getByText(shortThesis)).toBeTruthy()
  })

  it('truncates thesis to 120 chars with ellipsis when longer', () => {
    mockUseAuth.mockReturnValue(pendingAuth())
    const longThesis = 'A'.repeat(150)

    mockUsePendingAiReviews.mockReturnValue({
      isLoading: false,
      error: null,
      data: {
        items: [
          {
            review_public_id: 'rev-thesis-long',
            selected_delegate_public_id: 'del-1',
            wallet_public_id: 'wal-1',
            dispatch_version: 0,
            status: 'pending',
            deadline: '2026-04-27T10:05:00Z',
            fanout_after: '2026-04-27T10:00:00Z',
            instrument: 'BTC-USD-PERP',
            signal_envelope: { thesis: longThesis },
          },
        ],
        count: 1,
      },
    })
    renderWithProviders(<AiReviewInbox />)
    expect(screen.getByText(`${'A'.repeat(120)}…`)).toBeTruthy()
  })

  it('renders em-dash placeholders when instrument and signal_envelope are absent', () => {
    mockUseAuth.mockReturnValue(pendingAuth())
    mockUsePendingAiReviews.mockReturnValue({
      isLoading: false,
      error: null,
      data: {
        items: [
          {
            review_public_id: 'rev-empty',
            selected_delegate_public_id: 'del-1',
            wallet_public_id: 'wal-1',
            dispatch_version: 0,
            status: 'pending',
            deadline: '2026-04-27T10:05:00Z',
            fanout_after: '2026-04-27T10:00:00Z',
          },
        ],
        count: 1,
      },
    })
    renderWithProviders(<AiReviewInbox />)
    const dashes = screen.getAllByText('—')

    expect(dashes.length).toBeGreaterThanOrEqual(2)
  })

  it('approve button submits decision with rationale via the mutation hook', () => {
    mockUseAuth.mockReturnValue(pendingAuth())
    mockUsePendingAiReviews.mockReturnValue({
      isLoading: false,
      error: null,
      data: {
        items: [
          {
            review_public_id: 'rev-approve',
            selected_delegate_public_id: 'del-1',
            wallet_public_id: 'wal-1',
            dispatch_version: 0,
            status: 'pending',
            deadline: '2026-04-27T10:05:00Z',
            fanout_after: '2026-04-27T10:00:00Z',
            instrument: 'CLM6-NYMEX',
            signal_envelope: { thesis: 'breakout', side: 'buy' },
          },
        ],
        count: 1,
      },
    })
    renderWithProviders(<AiReviewInbox />)
    const rationaleInput = screen.getByLabelText(/Rationale for review rev-approve/i)

    fireEvent.change(rationaleInput, { target: { value: 'looks tight' } })
    fireEvent.click(screen.getByTestId('approve-rev-approve'))
    expect(mockSubmitMutate).toHaveBeenCalledWith({
      reviewPublicId: 'rev-approve',
      decision: 'approve',
      rationale: 'looks tight',
    })
  })

  it('rechecks submit:ai_review_decision before an already-rendered decision control submits', () => {
    const granted = new Set(['read:signals', 'submit:ai_review_decision'])

    mockUseAuth.mockReturnValue({
      user: { role: 'ai_delegate', delegate_public_id: 'delegate-1' },
      hasPermission: (permission: string) => granted.has(permission),
    })
    mockUsePendingAiReviews.mockReturnValue({
      isLoading: false,
      error: null,
      data: {
        items: [
          {
            review_public_id: 'rev-revoked',
            selected_delegate_public_id: 'delegate-1',
            wallet_public_id: 'wal-1',
            dispatch_version: 0,
            status: 'pending',
            deadline: '2026-04-27T10:05:00Z',
            fanout_after: '2026-04-27T10:00:00Z',
          },
        ],
        count: 1,
      },
    })
    renderWithProviders(<AiReviewInbox />)

    granted.delete('submit:ai_review_decision')
    fireEvent.click(screen.getByTestId('approve-rev-revoked'))

    expect(mockSubmitMutate).not.toHaveBeenCalled()
  })

  it('reject button submits decision without rationale when input left empty', () => {
    mockUseAuth.mockReturnValue(pendingAuth())
    mockUsePendingAiReviews.mockReturnValue({
      isLoading: false,
      error: null,
      data: {
        items: [
          {
            review_public_id: 'rev-reject',
            selected_delegate_public_id: 'del-1',
            wallet_public_id: 'wal-1',
            dispatch_version: 0,
            status: 'pending',
            deadline: '2026-04-27T10:05:00Z',
            fanout_after: '2026-04-27T10:00:00Z',
            instrument: 'BTC-USD-PERP',
            signal_envelope: { thesis: 'continuation' },
          },
        ],
        count: 1,
      },
    })
    renderWithProviders(<AiReviewInbox />)
    fireEvent.click(screen.getByTestId('reject-rev-reject'))
    expect(mockSubmitMutate).toHaveBeenCalledWith({
      reviewPublicId: 'rev-reject',
      decision: 'reject',
      rationale: undefined,
    })
  })

  it('disables decision controls while the mutation is in flight', () => {
    mockUseAuth.mockReturnValue(pendingAuth())
    mockUseSubmitAiReviewDecision.mockReturnValueOnce({
      mutate: mockSubmitMutate,
      isPending: true,
      isError: false,
      error: null,
    })
    mockUsePendingAiReviews.mockReturnValue({
      isLoading: false,
      error: null,
      data: {
        items: [
          {
            review_public_id: 'rev-pending-mut',
            selected_delegate_public_id: 'del-1',
            wallet_public_id: 'wal-1',
            dispatch_version: 0,
            status: 'pending',
            deadline: '2026-04-27T10:05:00Z',
            fanout_after: '2026-04-27T10:00:00Z',
          },
        ],
        count: 1,
      },
    })
    renderWithProviders(<AiReviewInbox />)
    expect(screen.getByTestId('approve-rev-pending-mut')).toBeDisabled()
    expect(screen.getByTestId('reject-rev-pending-mut')).toBeDisabled()
    expect(screen.getByLabelText(/Rationale for review rev-pending-mut/i)).toBeDisabled()
  })

  it('renders mutation error inline with role=alert', () => {
    mockUseAuth.mockReturnValue(pendingAuth())
    mockUseSubmitAiReviewDecision.mockReturnValueOnce({
      mutate: mockSubmitMutate,
      isPending: false,
      isError: true,
      error: new Error('upstream 500'),
    })
    mockUsePendingAiReviews.mockReturnValue({
      isLoading: false,
      error: null,
      data: {
        items: [
          {
            review_public_id: 'rev-err',
            selected_delegate_public_id: 'del-1',
            wallet_public_id: 'wal-1',
            dispatch_version: 0,
            status: 'pending',
            deadline: '2026-04-27T10:05:00Z',
            fanout_after: '2026-04-27T10:00:00Z',
          },
        ],
        count: 1,
      },
    })
    renderWithProviders(<AiReviewInbox />)
    expect(screen.getByRole('alert')).toHaveTextContent(/upstream 500/)
  })

  it('caps the activity stream rendering at 50 frames even if buffer holds more', () => {
    mockUseAuth.mockReturnValue(pendingAuth())
    const frames: AiReviewActivityFrame[] = Array.from({ length: 60 }, (_, i) => ({
      ...(requestFrame as unknown as Record<string, unknown>),
      review_public_id: `rev-${i}`,
      dispatch_version: i,
    })) as unknown as AiReviewActivityFrame[]

    mockUseAiReviewActivity.mockReturnValue(frames)
    renderWithProviders(<AiReviewInbox />)
    expect(screen.getByText('Showing 50 of 60 buffered')).toBeTruthy()
    expect(screen.queryByTestId('ai-review-activity-row-rev-0')).toBeNull()
    expect(screen.getByTestId('ai-review-activity-row-rev-59')).toBeTruthy()
  })

  it('hides the market research section without READ_MARKET_VIEWS', () => {
    renderWithProviders(<AiReviewInbox />)
    expect(screen.queryByTestId('market-research-section')).toBeNull()
  })

  it('renders market research loading, error, and empty states when permitted', () => {
    mockUseAuth.mockReturnValue({
      user: { role: 'operator', delegate_public_id: null },
      hasPermission: (permission: string) =>
        permission === 'read:ai_reviews' || permission === 'read:market_views',
    })
    mockUseMarketViews.mockReturnValueOnce({ isLoading: true, error: null, data: undefined })
    const { rerender } = renderWithProviders(<AiReviewInbox />)

    expect(screen.getByText(/Loading market research/)).toBeTruthy()

    mockUseMarketViews.mockReturnValueOnce({
      isLoading: false,
      error: new Error('research 503'),
      data: undefined,
    })
    rerender(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <AiReviewInbox />
      </QueryClientProvider>
    )
    expect(screen.getByText(/research 503/)).toBeTruthy()

    mockUseMarketViews.mockReturnValueOnce({
      isLoading: false,
      error: null,
      data: { active_view: null, views: [], recent_rounds: [] },
    })
    rerender(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <AiReviewInbox />
      </QueryClientProvider>
    )
    expect(screen.getByText('No market views yet')).toBeTruthy()
  })

  it('renders active market view details with risks, sources, and round counts', () => {
    mockUseAuth.mockReturnValue({
      user: { role: 'operator', delegate_public_id: null },
      hasPermission: (permission: string) =>
        permission === 'read:ai_reviews' || permission === 'read:market_views',
    })
    mockUseMarketViews.mockReturnValue({
      isLoading: false,
      error: null,
      data: {
        active_view: {
          public_id: 'mv-1',
          research_round_public_id: 'round-1',
          trigger: 'periodic',
          status: 'completed',
          as_of: '2026-12-22T10:00:00Z',
          submitted_at: '2026-12-22T10:01:00Z',
          valid_until: '2026-12-22T14:00:00Z',
          is_active: true,
          regime: 'risk_on',
          bias: 'longs_ok',
          confidence: 0.82,
          horizon_hours: 4,
          key_risks: ['CPI surprise', 'Liquidity drop'],
          next_events: [],
          rationale: 'Macro tape favors controlled longs.',
          sources: [
            {
              public_id: 'src-1',
              market_view_public_id: 'mv-1',
              ordinal: 0,
              url: 'https://example.com/1',
              title: 'Brief',
              retrieved_at: '2026-12-22T10:00:00Z',
            },
          ],
        },
        views: [],
        recent_rounds: [
          {
            public_id: 'r-1',
            trigger: 'periodic',
            status: 'completed',
            created_at: '2026-12-22T10:00:00Z',
            updated_at: '2026-12-22T10:01:00Z',
            resolved_at: '2026-12-22T10:01:00Z',
          },
          {
            public_id: 'r-2',
            trigger: 'periodic',
            status: 'pending',
            created_at: '2026-12-22T11:00:00Z',
            updated_at: '2026-12-22T11:00:00Z',
            resolved_at: null,
          },
          {
            public_id: 'r-3',
            trigger: 'periodic',
            status: 'superseded',
            created_at: '2026-12-22T09:00:00Z',
            updated_at: '2026-12-22T09:30:00Z',
            resolved_at: '2026-12-22T09:30:00Z',
          },
        ],
      },
    })
    renderWithProviders(<AiReviewInbox />)
    expect(screen.getByText('Active view')).toBeTruthy()
    expect(screen.getByText('Regime: risk_on')).toBeTruthy()
    expect(screen.getByText('Bias: longs_ok')).toBeTruthy()
    expect(screen.getByText('Confidence: 82%')).toBeTruthy()
    expect(screen.getByText('CPI surprise')).toBeTruthy()
    expect(screen.getByText('Sources (1)')).toBeTruthy()
    expect(screen.getByText(/1 completed · 1 pending · 1 superseded/)).toBeTruthy()
  })

  it('renders expired market view fallback without risks and rounds-only overview', () => {
    mockUseAuth.mockReturnValue({
      user: { role: 'operator', delegate_public_id: null },
      hasPermission: (permission: string) =>
        permission === 'read:ai_reviews' || permission === 'read:market_views',
    })
    mockUseMarketViews.mockReturnValueOnce({
      isLoading: false,
      error: null,
      data: {
        active_view: null,
        views: [
          {
            public_id: 'mv-expired',
            research_round_public_id: 'round-exp',
            trigger: 'periodic',
            status: 'completed',
            as_of: '2026-12-22T05:00:00Z',
            submitted_at: '2026-12-22T05:01:00Z',
            valid_until: '2026-12-22T07:00:00Z',
            is_active: false,
            regime: 'neutral',
            bias: 'neutral',
            confidence: 0.5,
            horizon_hours: 2,
            key_risks: [],
            next_events: [],
            rationale: 'Expired summary.',
            sources: [],
          },
        ],
        recent_rounds: [],
      },
    })
    const { rerender } = renderWithProviders(<AiReviewInbox />)

    expect(screen.getByText('Expired')).toBeTruthy()
    expect(screen.queryByText('Key risks')).toBeNull()

    mockUseMarketViews.mockReturnValueOnce({
      isLoading: false,
      error: null,
      data: {
        active_view: null,
        views: [],
        recent_rounds: [
          {
            public_id: 'r-only',
            trigger: 'periodic',
            status: 'pending',
            created_at: '2026-12-22T11:00:00Z',
            updated_at: '2026-12-22T11:00:00Z',
            resolved_at: null,
          },
        ],
      },
    })
    rerender(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <AiReviewInbox />
      </QueryClientProvider>
    )
    expect(screen.queryByTestId('market-view-card')).toBeNull()
    expect(screen.getByText(/0 completed · 1 pending · 0 superseded/)).toBeTruthy()
  })

  it('expands decision details with resolved instrument, strategy, signal snapshot, and aftermath', () => {
    mockUseAiReviews.mockReturnValue({
      isLoading: false,
      error: null,
      data: {
        items: [
          _decidedItem({
            review_public_id: 'rev-expand',
            instrument: 'ETH-USD',
            signal_envelope: {
              strategy: 'heartbeat_consult',
              proposed_side: 'buy',
              close: 3400.5,
              proposed_strength: 0.25,
            },
            rationale: 'Full untruncated explanation.',
          }),
        ],
        count: 1,
      },
    })
    mockUseAiReviewDetail.mockReturnValue({
      isLoading: false,
      error: null,
      data: {
        orders: [{}],
        executions: [{}, {}],
        current_positions: [{}],
      },
    })
    renderWithProviders(<AiReviewInbox />)
    expect(screen.getByText('ETH-USD')).toBeTruthy()
    expect(screen.getByText('heartbeat_consult')).toBeTruthy()
    expect(screen.getByText('buy')).toBeTruthy()

    const toggle = screen.getByTestId('toggle-ai-decision-rev-expand')

    fireEvent.click(toggle)
    expect(screen.getByTestId('ai-decision-detail-rev-expand')).toBeTruthy()
    expect(screen.getByText('Close: 3400.5')).toBeTruthy()
    expect(screen.getByText('Strength: 0.25')).toBeTruthy()
    expect(screen.getByText('Orders: 1 · Fills: 2 · Current positions: 1')).toBeTruthy()
    expect(mockUseAiReviewDetail).toHaveBeenCalledWith('rev-expand', true)

    fireEvent.click(toggle)
    expect(screen.queryByTestId('ai-decision-detail-rev-expand')).toBeNull()
  })

  it('covers decision detail pending, loading, error, empty rationale, and symbol fallback states', () => {
    mockUseAiReviews.mockReturnValue({
      isLoading: false,
      error: null,
      data: {
        items: [
          _decidedItem({
            review_public_id: 'rev-pend-det',
            status: 'pending',
            decision: null,
            rationale: '',
            resolved_at: null,
            instrument: null,
            signal_envelope: { symbol: 'SOL-USD' },
          }),
          _decidedItem({
            review_public_id: 'rev-term-load',
            status: 'timeout',
            decision: null,
            rationale: null,
            resolved_at: null,
            instrument: null,
            signal_envelope: null,
          }),
        ],
        count: 2,
      },
    })
    mockUseAiReviewDetail.mockImplementation((id: string | null) => {
      if (id === 'rev-term-load') {
        return { isLoading: true, error: null, data: undefined }
      }

      return { isLoading: false, error: null, data: undefined }
    })
    renderWithProviders(<AiReviewInbox />)
    expect(screen.getByText('SOL-USD')).toBeTruthy()
    expect(screen.getAllByText('strat-1')).toHaveLength(2)

    fireEvent.click(screen.getByTestId('toggle-ai-decision-rev-pend-det'))
    expect(screen.getByText('No rationale recorded')).toBeTruthy()
    expect(screen.getByText('Aftermath becomes available once the review resolves.')).toBeTruthy()

    fireEvent.click(screen.getByTestId('toggle-ai-decision-rev-term-load'))
    expect(screen.getByText(/Loading aftermath/)).toBeTruthy()

    mockUseAiReviewDetail.mockReturnValue({
      isLoading: false,
      error: new Error('detail 500'),
      data: undefined,
    })
    fireEvent.click(screen.getByTestId('toggle-ai-decision-rev-term-load'))
    fireEvent.click(screen.getByTestId('toggle-ai-decision-rev-term-load'))
    expect(screen.getByText(/detail 500/)).toBeTruthy()

    mockUseAiReviewDetail.mockReturnValue({
      isLoading: false,
      error: null,
      data: undefined,
    })
    fireEvent.click(screen.getByTestId('toggle-ai-decision-rev-term-load'))
    fireEvent.click(screen.getByTestId('toggle-ai-decision-rev-term-load'))
    expect(screen.queryByText(/detail 500/)).toBeNull()
  })
})
