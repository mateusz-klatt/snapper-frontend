import { createElement, type ReactNode } from 'react'
import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getLiveTradingMode, type LiveTradingModeReadResult } from '../../lib/api/live-safety'
import {
  getSettingCategories,
  getSettings,
  removeSetting,
  updateSetting,
} from '../../lib/api/settings'
import { useLiveTradingModeFenceStore } from '../../lib/liveSafetyFence'
import { deriveTradingModeDisplay } from '../../lib/liveSafetyTruth'
import { useAppStore } from '../../stores/app'
import { useAuth } from '../../stores/auth'
import { Permission, ROLE_PERMISSIONS } from '../../types/permissions.generated'
import { useLiveTradingMode } from './live-safety'
import { useDeleteSetting, useSettingCategories, useSettings, useUpdateSetting } from './settings'

vi.mock('../../lib/api/live-safety', async importOriginal => {
  const actual = await importOriginal<typeof import('../../lib/api/live-safety')>()

  return {
    ...actual,
    getLiveTradingMode: vi.fn(),
  }
})

vi.mock('../../lib/api/settings', () => ({
  getSettings: vi.fn(),
  getSettingCategories: vi.fn(),
  updateSetting: vi.fn(),
  removeSetting: vi.fn(),
}))

vi.mock('../../stores/auth', () => ({
  useAuth: vi.fn(),
}))

const createHarness = () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client: queryClient }, children)

  return { queryClient, wrapper }
}

describe('settings query and mutation hooks', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useLiveTradingModeFenceStore.getState().reset()
    useAppStore.setState({ asOf: null, isTimeTraveling: false })
    vi.mocked(useAuth).mockReturnValue({
      isAuthenticated: true,
      user: {
        effective_permissions: [
          ...ROLE_PERMISSIONS.admin,
          Permission.READ_SYSTEM_SETTINGS,
          Permission.CONFIGURE_SYSTEM,
        ],
      },
    } as unknown as ReturnType<typeof useAuth>)
  })

  it('fetches settings list and categories when authenticated', async () => {
    vi.mocked(getSettings).mockResolvedValueOnce({
      payload: [{ key: 'live_trading_mode', value: 'halted' }],
    } as never)
    vi.mocked(getSettingCategories).mockResolvedValueOnce(['risk'])

    const { wrapper } = createHarness()
    const { result } = renderHook(
      () => ({
        settings: useSettings('risk'),
        categories: useSettingCategories(),
      }),
      { wrapper }
    )

    await waitFor(() => expect(result.current.settings.isSuccess).toBe(true))
    await waitFor(() => expect(result.current.categories.isSuccess).toBe(true))
    expect(result.current.settings.data).toEqual([{ key: 'live_trading_mode', value: 'halted' }])
    expect(result.current.categories.data).toEqual(['risk'])
  })

  it('fences a pending bootstrap live_trading_mode GET on save so a late pre-save enabled response cannot overwrite halted', async () => {
    let resolveBootstrap!: (value: LiveTradingModeReadResult) => void
    let resolvePostSave!: (value: LiveTradingModeReadResult) => void
    const signals: Array<AbortSignal | undefined> = []

    vi.mocked(getLiveTradingMode)
      .mockImplementationOnce(signal => {
        signals.push(signal)

        return new Promise<LiveTradingModeReadResult>(resolve => {
          resolveBootstrap = resolve
        })
      })
      .mockImplementationOnce(signal => {
        signals.push(signal)

        return new Promise<LiveTradingModeReadResult>(resolve => {
          resolvePostSave = resolve
        })
      })
    vi.mocked(updateSetting).mockResolvedValueOnce({} as never)

    const { wrapper } = createHarness()
    const { result } = renderHook(
      () => ({
        mode: useLiveTradingMode(),
        update: useUpdateSetting(),
      }),
      { wrapper }
    )

    await waitFor(() => expect(getLiveTradingMode).toHaveBeenCalledTimes(1))

    await act(async () => {
      await result.current.update.mutateAsync({
        key: 'live_trading_mode',
        data: { value: 'halted', category: 'risk', description: null },
      })
    })

    expect(signals[0]?.aborted).toBe(true)
    expect(useLiveTradingModeFenceStore.getState().epoch).toBe(1)
    await waitFor(() => expect(getLiveTradingMode).toHaveBeenCalledTimes(2))

    await act(async () => {
      resolveBootstrap({
        mode: 'enabled',
        updatedAt: '2026-12-20T15:00:00Z',
        readStartedAt: Date.now(),
        epoch: 0,
      })
      await Promise.resolve()
    })

    const beforeFreshResolves = deriveTradingModeDisplay(
      {
        authorized: result.current.mode.authorized,
        isPending: result.current.mode.isPending,
        isFetching: result.current.mode.isFetching,
        data: result.current.mode.data,
        error: result.current.mode.error,
      },
      Date.now(),
      useLiveTradingModeFenceStore.getState().epoch
    )

    expect(beforeFreshResolves.status).toBe('unknown')

    await act(async () => {
      resolvePostSave({
        mode: 'halted',
        updatedAt: '2026-12-20T15:01:00Z',
        readStartedAt: Date.now(),
        epoch: 1,
      })
      await Promise.resolve()
    })

    await waitFor(() => expect(result.current.mode.data?.mode).toBe('halted'))
  })

  it('demotes cached pre-save enabled mode on live_trading_mode delete and leaves fence untouched for unrelated settings', async () => {
    vi.mocked(getLiveTradingMode)
      .mockResolvedValueOnce({
        mode: 'enabled',
        updatedAt: '2026-12-20T15:00:00Z',
        readStartedAt: Date.now(),
        epoch: 0,
      })
      .mockImplementationOnce(() => new Promise<LiveTradingModeReadResult>(() => undefined))
    vi.mocked(updateSetting).mockResolvedValueOnce({} as never)
    vi.mocked(removeSetting)
      .mockResolvedValueOnce({ payload: 'ok' })
      .mockResolvedValueOnce({ payload: 'ok' })

    const { wrapper } = createHarness()
    const { result } = renderHook(
      () => ({
        mode: useLiveTradingMode(),
        update: useUpdateSetting(),
        remove: useDeleteSetting(),
      }),
      { wrapper }
    )

    await waitFor(() => expect(result.current.mode.data?.mode).toBe('enabled'))

    await act(async () => {
      await result.current.update.mutateAsync({
        key: 'default_slippage_bps',
        data: { value: '10', category: 'execution', description: null },
      })
      await result.current.remove.mutateAsync('default_slippage_bps')
    })
    expect(useLiveTradingModeFenceStore.getState().epoch).toBe(0)

    await act(async () => {
      await result.current.remove.mutateAsync('live_trading_mode')
    })

    expect(useLiveTradingModeFenceStore.getState().epoch).toBe(1)
    await waitFor(() => expect(getLiveTradingMode).toHaveBeenCalledTimes(2))

    const afterDeletePending = deriveTradingModeDisplay(
      {
        authorized: result.current.mode.authorized,
        isPending: result.current.mode.isPending,
        isFetching: result.current.mode.isFetching,
        data: result.current.mode.data,
        error: result.current.mode.error,
      },
      Date.now(),
      useLiveTradingModeFenceStore.getState().epoch
    )

    expect(afterDeletePending.status).toBe('unknown')
  })

  it('invalidates strategy visibility and lists when strategies_show_builtin changes', async () => {
    vi.mocked(updateSetting).mockResolvedValueOnce({} as never)
    vi.mocked(removeSetting).mockResolvedValueOnce({ payload: 'ok' })

    const { wrapper, queryClient } = createHarness()
    const spy = vi.spyOn(queryClient, 'invalidateQueries')
    const { result } = renderHook(
      () => ({
        update: useUpdateSetting(),
        remove: useDeleteSetting(),
      }),
      { wrapper }
    )

    await act(async () => {
      await result.current.update.mutateAsync({
        key: 'strategies_show_builtin',
        data: { value: 'false', category: 'strategies', description: null },
      })
      await result.current.remove.mutateAsync('strategies_show_builtin')
    })

    const invalidated = spy.mock.calls.map(call => call[0]?.queryKey)

    expect(
      invalidated.filter(k => JSON.stringify(k) === '["strategies","visibility"]')
    ).toHaveLength(2)
    expect(invalidated.filter(k => JSON.stringify(k) === '["strategies"]')).toHaveLength(2)
    expect(invalidated.filter(k => JSON.stringify(k) === '["processes","available"]')).toHaveLength(
      2
    )
  })
})
