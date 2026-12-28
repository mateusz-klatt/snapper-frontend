import { createElement, type ReactNode } from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import {
  focusManager,
  onlineManager,
  QueryClient,
  QueryClientProvider,
} from '@tanstack/react-query'
import { usePortfolioAccounts, usePortfolioPnlSeries, usePortfolioPnlTimeline } from './portfolio'
import type { PortfolioPnlTimelineQueryParams } from './portfolio'
import {
  getPortfolioAccounts,
  getPortfolioPnlSeries,
  getPortfolioPnlTimeline,
} from '../../lib/api/portfolio'
import { queryKeys } from './keys'
import type {
  PnlSeriesResponse,
  PnlTimelineResponse,
  PortfolioAccountStateListResponse,
} from '../../types/api'

const listResponse: PortfolioAccountStateListResponse = {
  type: 'portfolio_account_state_list',
  sequence_id: 0,
  public_id: 'p-1',
  timestamp: '2026-07-13T00:00:00Z',
  session_id: 's-1',
  payload: [
    {
      type: 'portfolio_account_state',
      sequence_id: 0,
      public_id: 'acct-1',
      timestamp: '2026-07-13T00:00:00Z',
      session_id: 's-1',
      wallet_public_id: 'w-1',
      exchange: 'kraken',
      mode: 'live',
      sync_status: 'observed',
      effective_status: 'observed',
      is_authoritative: true,
      balance_status: 'observed',
      position_status: 'not_applicable',
      valuation_status: 'native_only',
      reconciliation: {
        method: null,
        evaluation_status: null,
        effective_status: 'incomplete',
        is_authoritative: false,
        evaluated_at: null,
        current_observation_id: null,
        last_full_observation_id: null,
        detail_source_observation_id: null,
        last_full_outcome: null,
        consecutive_full_mismatches: 0,
        anchor_public_id: null,
        venue_account_state_public_id: null,
        venue_account_observation_id: null,
        source_watermark_kind: null,
        source_watermark: null,
        expected: null,
        actual: null,
        difference: null,
        tolerance: null,
        reconciled_at: null,
        authoritative_until: null,
        error: null,
        open_drift_episode: null,
      },
    },
  ],
  count: 1,
}

const pnlSeriesResponse: PnlSeriesResponse = {
  type: 'pnl_series',
  sequence_id: 0,
  public_id: 'pnl-1',
  timestamp: '2026-07-13T12:00:00Z',
  session_id: 's-1',
  payload: {
    type: 'pnl_series',
    sequence_id: 0,
    public_id: 'pnl-data-1',
    timestamp: '2026-07-13T12:00:00Z',
    session_id: 's-1',
    wallet_public_id: 'w-1',
    mode: 'live',
    granularity: '5m',
    valuation_ccy: 'USD',
    from_time: '2026-07-12T12:00:00Z',
    to_time: '2026-07-13T12:00:00Z',
    as_of: '2026-07-13T12:00:00Z',
    mark_source: 'close',
    rate_sources: [
      {
        source_currency: 'EUR',
        valuation_currency: 'USD',
        base_currency: 'EUR',
        quote_currency: 'USD',
        exchange: 'kraken',
      },
      {
        source_currency: 'EUR',
        valuation_currency: 'USD',
        base_currency: 'EUR',
        quote_currency: 'USD',
        exchange: 'polygon',
      },
    ],
    calc_version: 'v1',
    equity_coverage: {
      sampled: false,
      venue_scope: null,
      external_flows_adjusted: null,
      complete_minutes: 0,
      first_minute: null,
      last_minute: null,
      sample_calc_version: null,
      valuation_basis: null,
      converted_from: null,
      conversion_rate_source: null,
      conversion_withheld_minutes: 0,
      drawdown_withheld_reason: null,
    },
    execution_history: {
      status: 'as_recorded',
      corrections: [],
    },
    points: [
      {
        point_time: '2026-07-13T12:00:00Z',
        realized_pnl: 0,
        fee_pnl: -0.25,
        accrual_pnl: 0,
        unrealized_pnl: 5,
        net_pnl: 4.75,
        equity: null,
        cash: null,
        position_value: null,
        drawdown: null,
        valuation_status: 'complete',
        incompleteness_reasons: [],
        per_instrument: [
          {
            instrument_public_id: 'instrument-1',
            native_symbol: 'BTC-USD',
            exchange: 'kraken',
            realized_pnl: 0,
            fee_pnl: -0.25,
            accrual_pnl: 0,
            unrealized_pnl: 5,
          },
        ],
        attribution: [
          {
            origin: 'system',
            strategy_name: null,
            realized_pnl: 0,
            fee_pnl: -0.25,
            accrual_pnl: 0,
            unrealized_pnl: 5,
          },
        ],
      },
    ],
  },
}

const pnlTimelineResponse: PnlTimelineResponse = {
  ...pnlSeriesResponse,
  type: 'pnl_timeline',
  payload: {
    ...pnlSeriesResponse.payload,
    type: 'pnl_timeline',
    marker_limit: 500,
    markers_truncated: false,
    markers: [],
  },
}

const control = vi.hoisted(() => ({
  asOf: null as string | null,
  operatorPublicId: null as string | null,
  walletPublicId: null as string | null,
  isAuthenticated: true,
  userPublicId: 'u-1' as string | null,
}))

vi.mock('../../lib/api/portfolio', () => ({
  getPortfolioAccounts: vi.fn(() => Promise.resolve(listResponse)),
  getPortfolioPnlSeries: vi.fn(() => Promise.resolve(pnlSeriesResponse)),
  getPortfolioPnlTimeline: vi.fn(() => Promise.resolve(pnlTimelineResponse)),
}))
vi.mock('../../stores/auth', () => ({
  useAuth: vi.fn(() => ({
    isAuthenticated: control.isAuthenticated,
    user: control.userPublicId === null ? null : { public_id: control.userPublicId, role: 'admin' },
  })),
}))

vi.mock('../../stores/app', () => ({
  useAppStore: vi.fn(
    (
      selector: (s: {
        asOf: string | null
        currentOperatorPublicId: string | null
        currentWalletPublicId: string | null
      }) => unknown
    ) =>
      selector({
        asOf: control.asOf,
        currentOperatorPublicId: control.operatorPublicId,
        currentWalletPublicId: control.walletPublicId,
      })
  ),
}))

const createWrapper = (
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
) => {
  return function Wrapper({ children }: { children: ReactNode }) {
    return createElement(QueryClientProvider, { client: queryClient }, children)
  }
}

const deferred = <T>() => {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(res => {
    resolve = res
  })

  return { promise, resolve }
}

describe('usePortfolioAccounts', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    control.asOf = null
    control.operatorPublicId = null
    control.walletPublicId = null
    control.isAuthenticated = true
  })

  it('returns the account payload for the current scope', async () => {
    const { result } = renderHook(() => usePortfolioAccounts(), { wrapper: createWrapper() })

    await waitFor(() => expect(result.current.isSuccess).toBe(true))

    expect(getPortfolioAccounts).toHaveBeenCalledTimes(1)
    expect(result.current.data).toHaveLength(1)
    expect(result.current.data?.[0]?.wallet_public_id).toBe('w-1')
  })

  it('runs the live safety-net poll every 60 seconds', async () => {
    vi.useFakeTimers()

    try {
      renderHook(() => usePortfolioAccounts(), { wrapper: createWrapper() })
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0)
      })
      expect(getPortfolioAccounts).toHaveBeenCalledTimes(1)
      await act(async () => {
        await vi.advanceTimersByTimeAsync(59_999)
      })
      expect(getPortfolioAccounts).toHaveBeenCalledTimes(1)
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1)
      })
      expect(getPortfolioAccounts).toHaveBeenCalledTimes(2)
    } finally {
      vi.useRealTimers()
    }
  })

  it('disables the safety-net poll while time traveling', async () => {
    vi.useFakeTimers()
    control.asOf = '2026-07-13T00:00:00Z'

    try {
      renderHook(() => usePortfolioAccounts(), { wrapper: createWrapper() })
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0)
      })
      expect(getPortfolioAccounts).toHaveBeenCalledTimes(1)
      await act(async () => {
        await vi.advanceTimersByTimeAsync(180_000)
      })
      expect(getPortfolioAccounts).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('usePortfolioPnlSeries', () => {
  const params = {
    from: '2026-07-12T12:00:00Z',
    to: '2026-07-13T12:00:00Z',
    granularity: '5m' as const,
    mode: 'live',
    valuationCcy: 'PLN',
  }

  beforeEach(() => {
    vi.clearAllMocks()
    control.asOf = '2026-07-13T12:00:00Z'
    control.operatorPublicId = 'op-1'
    control.walletPublicId = 'w-1'
    control.isAuthenticated = true
  })

  it('returns the series at the global time-travel horizon', async () => {
    const { result } = renderHook(() => usePortfolioPnlSeries(params), {
      wrapper: createWrapper(),
    })

    await waitFor(() => expect(result.current.isSuccess).toBe(true))

    expect(getPortfolioPnlSeries).toHaveBeenCalledWith({
      mode: 'live',
      granularity: '5m',
      from: '2026-07-12T12:00:00Z',
      to: '2026-07-13T12:00:00Z',
      asOf: '2026-07-13T12:00:00Z',
      valuationCcy: 'PLN',
    })
    expect(result.current.data?.valuation_ccy).toBe('USD')
    expect(result.current.data?.points[0]?.attribution[0]?.origin).toBe('system')
    expect(
      queryKeys.portfolioPnlSeries({
        asOf: control.asOf,
        operatorPublicId: control.operatorPublicId,
        walletPublicId: control.walletPublicId,
        from: params.from,
        to: params.to,
        granularity: params.granularity,
        mode: params.mode,
        valuationCcy: params.valuationCcy,
      })
    ).toEqual([
      'portfolio',
      'pnl',
      'series',
      {
        asOf: '2026-07-13T12:00:00Z',
        operatorPublicId: 'op-1',
        walletPublicId: 'w-1',
        from: '2026-07-12T12:00:00Z',
        to: '2026-07-13T12:00:00Z',
        granularity: '5m',
        mode: 'live',
        valuationCcy: 'PLN',
      },
    ])
  })

  it('stays disabled without a selected wallet', () => {
    control.walletPublicId = null

    const { result } = renderHook(() => usePortfolioPnlSeries(params), {
      wrapper: createWrapper(),
    })

    expect(result.current.fetchStatus).toBe('idle')
    expect(getPortfolioPnlSeries).not.toHaveBeenCalled()
  })

  it('stays disabled while unauthenticated', () => {
    control.isAuthenticated = false
    control.userPublicId = null

    const { result } = renderHook(() => usePortfolioPnlSeries(params), {
      wrapper: createWrapper(),
    })

    expect(result.current.fetchStatus).toBe('idle')
    expect(getPortfolioPnlSeries).not.toHaveBeenCalled()
  })
})

describe('usePortfolioPnlTimeline', () => {
  const params = {
    from: '2026-07-12T12:00:00Z',
    to: '2026-07-13T12:00:00Z',
    granularity: '5m' as const,
    mode: 'live',
    valuationCcy: 'EUR',
  }

  beforeEach(() => {
    vi.clearAllMocks()
    control.asOf = '2026-07-13T12:00:00Z'
    control.operatorPublicId = 'op-1'
    control.walletPublicId = 'w-1'
    control.isAuthenticated = true
    control.userPublicId = 'u-1'
  })

  it('returns the timeline at the global time-travel horizon', async () => {
    const { result } = renderHook(() => usePortfolioPnlTimeline(params), {
      wrapper: createWrapper(),
    })

    await waitFor(() => expect(result.current.isSuccess).toBe(true))

    expect(getPortfolioPnlTimeline).toHaveBeenCalledWith(
      {
        mode: 'live',
        granularity: '5m',
        from: '2026-07-12T12:00:00Z',
        to: '2026-07-13T12:00:00Z',
        asOf: '2026-07-13T12:00:00Z',
        valuationCcy: 'EUR',
      },
      expect.any(AbortSignal)
    )
    expect(result.current.data?.marker_limit).toBe(500)
    expect(result.current.data?.rate_sources).toEqual([
      {
        source_currency: 'EUR',
        valuation_currency: 'USD',
        base_currency: 'EUR',
        quote_currency: 'USD',
        exchange: 'kraken',
      },
      {
        source_currency: 'EUR',
        valuation_currency: 'USD',
        base_currency: 'EUR',
        quote_currency: 'USD',
        exchange: 'polygon',
      },
    ])
    expect(result.current.data?.points[0]?.attribution[0]?.origin).toBe('system')
    expect(
      queryKeys.portfolioPnlTimeline({
        asOf: control.asOf,
        operatorPublicId: control.operatorPublicId,
        walletPublicId: control.walletPublicId,
        from: params.from,
        to: params.to,
        granularity: params.granularity,
        mode: params.mode,
        valuationCcy: params.valuationCcy,
      })
    ).toEqual([
      'portfolio',
      'pnl',
      'timeline',
      {
        asOf: '2026-07-13T12:00:00Z',
        operatorPublicId: 'op-1',
        walletPublicId: 'w-1',
        from: '2026-07-12T12:00:00Z',
        to: '2026-07-13T12:00:00Z',
        granularity: '5m',
        mode: 'live',
        valuationCcy: 'EUR',
      },
    ])
  })

  it.each(['leaves the page', 'chooses another range'])(
    'aborts a running timeline request when the user %s',
    async action => {
      const pending = deferred<PnlTimelineResponse>()
      const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })

      vi.mocked(getPortfolioPnlTimeline).mockReturnValue(pending.promise)
      const view = renderHook(
        ({ from }: { from: string }) => usePortfolioPnlTimeline({ ...params, from }),
        {
          initialProps: { from: '2026-07-12T12:00:00Z' },
          wrapper: createWrapper(queryClient),
        }
      )

      try {
        await waitFor(() => expect(getPortfolioPnlTimeline).toHaveBeenCalledTimes(1))
        const signal = vi.mocked(getPortfolioPnlTimeline).mock.calls[0]?.[1]

        expect(signal?.aborted).toBe(false)
        if (action === 'leaves the page') view.unmount()
        else view.rerender({ from: '2026-07-06T12:00:00Z' })
        await waitFor(() => expect(signal?.aborted).toBe(true))
      } finally {
        view.unmount()
        pending.resolve(pnlTimelineResponse)
        queryClient.clear()
      }
    }
  )

  it('retains a successful Live response while the next same-scope minute is refreshing', async () => {
    const next = deferred<PnlTimelineResponse>()
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })

    control.asOf = null
    vi.mocked(getPortfolioPnlTimeline)
      .mockResolvedValueOnce(pnlTimelineResponse)
      .mockReturnValueOnce(next.promise)
    const view = renderHook(
      ({ from }: { from: string }) => usePortfolioPnlTimeline({ ...params, from, to: undefined }),
      {
        initialProps: { from: '2026-07-12T12:00:00Z' },
        wrapper: createWrapper(queryClient),
      }
    )

    try {
      await waitFor(() => expect(view.result.current.isSuccess).toBe(true))
      view.rerender({ from: '2026-07-12T12:01:00Z' })
      await waitFor(() => expect(getPortfolioPnlTimeline).toHaveBeenCalledTimes(2))
      expect(view.result.current.data).toEqual(pnlTimelineResponse.payload)
      expect(view.result.current.isLoading).toBe(false)
      expect(view.result.current.isFetching).toBe(true)
    } finally {
      view.unmount()
      next.resolve(pnlTimelineResponse)
      queryClient.clear()
    }
  })

  it.each([
    'wallet',
    'operator',
    'currency',
    'granularity',
    'mode',
    'horizon',
    'end',
    'window',
    'user',
  ])('does not borrow successful values across the %s boundary', async boundary => {
    const next = deferred<PnlTimelineResponse>()
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const initial: PortfolioPnlTimelineQueryParams = { ...params, to: undefined }

    control.asOf = null
    vi.mocked(getPortfolioPnlTimeline)
      .mockResolvedValueOnce(pnlTimelineResponse)
      .mockReturnValueOnce(next.promise)
    const view = renderHook(
      (request: PortfolioPnlTimelineQueryParams) => usePortfolioPnlTimeline(request),
      {
        initialProps: initial,
        wrapper: createWrapper(queryClient),
      }
    )

    try {
      await waitFor(() => expect(view.result.current.isSuccess).toBe(true))
      const request: PortfolioPnlTimelineQueryParams = { ...initial, from: '2026-07-12T12:01:00Z' }

      if (boundary === 'wallet') control.walletPublicId = 'w-2'
      if (boundary === 'operator') control.operatorPublicId = 'op-2'
      if (boundary === 'currency') request.valuationCcy = 'PLN'
      if (boundary === 'granularity') request.granularity = '1h'
      if (boundary === 'mode') request.mode = 'paper'
      if (boundary === 'horizon') control.asOf = '2026-07-13T12:00:00Z'
      if (boundary === 'end') request.to = '2026-07-13T12:01:00Z'
      if (boundary === 'window') request.from = '2026-07-06T12:00:00Z'
      if (boundary === 'user') control.userPublicId = 'u-2'
      view.rerender(request)
      await act(async () => {
        await Promise.resolve()
      })
      expect(view.result.current.data).toBeUndefined()
    } finally {
      view.unmount()
      next.resolve(pnlTimelineResponse)
      queryClient.clear()
    }
  })

  it('retires old successful values across logout and login even when scope IDs are unchanged', async () => {
    const next = deferred<PnlTimelineResponse>()
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })

    control.asOf = null
    vi.mocked(getPortfolioPnlTimeline)
      .mockResolvedValueOnce(pnlTimelineResponse)
      .mockReturnValueOnce(next.promise)
    const view = renderHook(() => usePortfolioPnlTimeline({ ...params, to: undefined }), {
      wrapper: createWrapper(queryClient),
    })

    try {
      await waitFor(() => expect(view.result.current.isSuccess).toBe(true))
      control.isAuthenticated = false
      view.rerender()
      expect(view.result.current.data).toBeUndefined()
      control.isAuthenticated = true
      view.rerender()
      await waitFor(() => expect(getPortfolioPnlTimeline).toHaveBeenCalledTimes(2))
      expect(view.result.current.data).toBeUndefined()
    } finally {
      view.unmount()
      next.resolve(pnlTimelineResponse)
      queryClient.clear()
    }
  })

  it.each(['same', 'forward'] as const)(
    'retires previous values when rolling duration changes with %s from',
    async advance => {
      const next = deferred<PnlTimelineResponse>()
      const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
      const initial = { ...params, to: undefined, rollingWindowMs: 86_400_000 }

      control.asOf = null
      vi.mocked(getPortfolioPnlTimeline)
        .mockResolvedValueOnce(pnlTimelineResponse)
        .mockReturnValueOnce(next.promise)
      const view = renderHook((request: typeof initial) => usePortfolioPnlTimeline(request), {
        initialProps: initial,
        wrapper: createWrapper(queryClient),
      })

      try {
        await waitFor(() => expect(view.result.current.isSuccess).toBe(true))
        view.rerender({
          ...initial,
          rollingWindowMs: 604_800_000,
          from: advance === 'forward' ? '2026-07-12T12:01:00Z' : initial.from,
        })
        await waitFor(() => expect(getPortfolioPnlTimeline).toHaveBeenCalledTimes(2))
        expect(view.result.current.data).toBeUndefined()
      } finally {
        view.unmount()
        next.resolve(pnlTimelineResponse)
        queryClient.clear()
      }
    }
  )

  it('stays disabled without a selected wallet', () => {
    control.walletPublicId = null

    const { result } = renderHook(() => usePortfolioPnlTimeline(params), {
      wrapper: createWrapper(),
    })

    expect(result.current.fetchStatus).toBe('idle')
    expect(getPortfolioPnlTimeline).not.toHaveBeenCalled()
  })

  it('stays disabled while unauthenticated', () => {
    control.isAuthenticated = false
    control.userPublicId = null

    const { result } = renderHook(() => usePortfolioPnlTimeline(params), {
      wrapper: createWrapper(),
    })

    expect(result.current.fetchStatus).toBe('idle')
    expect(getPortfolioPnlTimeline).not.toHaveBeenCalled()
  })

  it('stays disabled when its caller is waiting for wallet metadata', () => {
    const { result } = renderHook(() => usePortfolioPnlTimeline(params, false), {
      wrapper: createWrapper(),
    })

    expect(result.current.fetchStatus).toBe('idle')
    expect(getPortfolioPnlTimeline).not.toHaveBeenCalled()
  })

  it('does not add a second minute poll to the caller-owned live clock', async () => {
    vi.useFakeTimers()
    control.asOf = null
    const { unmount } = renderHook(() => usePortfolioPnlTimeline({ ...params, to: undefined }), {
      wrapper: createWrapper(),
    })

    try {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0)
      })
      expect(getPortfolioPnlTimeline).toHaveBeenCalledTimes(1)
      expect(getPortfolioPnlTimeline).toHaveBeenLastCalledWith(
        expect.objectContaining({ asOf: null, to: undefined }),
        expect.any(AbortSignal)
      )
      await act(async () => {
        await vi.advanceTimersByTimeAsync(180_000)
      })
      expect(getPortfolioPnlTimeline).toHaveBeenCalledTimes(1)
    } finally {
      unmount()
      vi.useRealTimers()
    }
  })

  it('does not duplicate live requests on focus and reconnect', async () => {
    control.asOf = null
    const { result, unmount } = renderHook(
      () => usePortfolioPnlTimeline({ ...params, to: undefined }),
      { wrapper: createWrapper() }
    )

    try {
      await waitFor(() => expect(result.current.isSuccess).toBe(true))
      await act(async () => {
        focusManager.setFocused(false)
        onlineManager.setOnline(false)
        await Promise.resolve()
        focusManager.setFocused(true)
        onlineManager.setOnline(true)
        await new Promise(resolve => setTimeout(resolve, 0))
      })

      expect(getPortfolioPnlTimeline).toHaveBeenCalledTimes(1)
    } finally {
      unmount()
      focusManager.setFocused(undefined)
      onlineManager.setOnline(true)
    }
  })

  it('refetches a cached live window once when returning from time travel', async () => {
    control.asOf = null
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: 60_000 } },
    })
    const { result, rerender } = renderHook(
      () =>
        usePortfolioPnlTimeline({ ...params, to: control.asOf === null ? undefined : params.to }),
      { wrapper: createWrapper(queryClient) }
    )

    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(getPortfolioPnlTimeline).toHaveBeenCalledTimes(1)

    control.asOf = '2026-07-13T12:00:00Z'
    rerender()
    await waitFor(() => expect(getPortfolioPnlTimeline).toHaveBeenCalledTimes(2))
    control.asOf = null
    rerender()
    await waitFor(() => expect(getPortfolioPnlTimeline).toHaveBeenCalledTimes(3))
    expect(getPortfolioPnlTimeline).toHaveBeenLastCalledWith(
      expect.objectContaining({ asOf: null, to: undefined }),
      expect.any(AbortSignal)
    )
  })
})
