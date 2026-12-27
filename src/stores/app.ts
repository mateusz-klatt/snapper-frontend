import { create } from 'zustand'
import type { InvalidateQueryFilters, Query } from '@tanstack/react-query'
import { subscribeWithSelector } from 'zustand/middleware'
import { apiClient } from '../lib/apiClient'
import { queryClient } from '../lib/queryClient'
import { useAuthStore } from './auth'
import { AppState } from '../types/ui'
import {
  LOCALE_STORAGE_KEY,
  detectInitialLocale,
  subscribeAccountLocale,
  switchLanguage,
} from '../i18n/config'
import { getCatalogLanguage } from '../i18n/countryLanguages'
import { queryKeys } from '../hooks/queries/keys'
import { Permission } from '../types/permissions.generated'
import type { AppLocale } from '../i18n/types'
import {
  loadStoredFinancialColorPreference,
  storeFinancialColorPreference,
  type FinancialColorPreference,
} from '../theme/financialColorPreference'

const DARK_MODE_KEY = 'snapper-dark-mode'
let scopeSelectionVersion = 0
let walletSelectionVersion = 0
const walletSelectionIntentListeners = new Set<(version: number) => void>()
let walletRefreshQueue: Promise<void> = Promise.resolve()
let pendingWalletRefreshes = 0

export const getWalletSelectionIntentVersion = (): number => walletSelectionVersion

export const subscribeWalletSelectionIntent = (
  listener: (version: number) => void
): (() => void) => {
  walletSelectionIntentListeners.add(listener)

  return () => {
    walletSelectionIntentListeners.delete(listener)
  }
}

const advanceWalletSelectionIntent = (): number => {
  const version = ++walletSelectionVersion

  for (const listener of [...walletSelectionIntentListeners]) {
    if (!walletSelectionIntentListeners.has(listener)) continue

    try {
      listener(version)
    } catch {
      console.error('Wallet selection intent listener failed')
    }
  }

  return version
}

const isScopeAwareRead = (key: readonly unknown[]): boolean => {
  if (key[0] === 'portfolio' && key[1] === 'pnl') return true
  if (key[0] !== 'backtests' && key[0] !== 'backtest-compare') return false

  const scope = key.at(-1)

  return typeof scope === 'object' && scope !== null && 'asOf' in scope
}

const matchesConfirmedReadScope = (key: readonly unknown[], confirmed: ScopeSelection): boolean => {
  const scope = key.at(-1)

  if (typeof scope !== 'object' || scope === null) return false

  const fields = scope as Record<string, unknown>

  return (
    fields['asOf'] === confirmed.asOf &&
    fields['operatorPublicId'] === confirmed.operator &&
    fields['walletPublicId'] === confirmed.wallet
  )
}

const invalidateAppQueries = (filters: InvalidateQueryFilters): void => {
  queryClient
    .invalidateQueries(filters)
    .catch((error: unknown) => console.error('Failed to invalidate application queries:', error))
}

const refetchConfirmedReads = (unchanged?: ScopeSelection): void => {
  const predicate = (query: Query): boolean =>
    !isScopeAwareRead(query.queryKey) ||
    (unchanged !== undefined && matchesConfirmedReadScope(query.queryKey, unchanged))

  void queryClient.cancelQueries({ predicate })
  void queryClient.invalidateQueries({ predicate, refetchType: 'none' })
  void queryClient.refetchQueries({
    type: 'active',
    predicate,
  })
}

const refreshWalletSelection = (
  wallet: string | null,
  isCurrent: () => boolean
): Promise<boolean> => {
  pendingWalletRefreshes += 1
  const pending = walletRefreshQueue.then(async () => {
    if (!isCurrent()) return false

    const hint = wallet === null ? { clear: true as const } : { walletId: wallet }

    void queryClient.cancelQueries({ predicate: query => isScopeAwareRead(query.queryKey) })

    try {
      const confirmed = await useAuthStore.getState().refreshToken(hint)

      if (confirmed === false) return false
    } catch (error: unknown) {
      const state = useAppStore.getState()

      refetchConfirmedReads({
        wallet: state.currentWalletPublicId,
        operator: state.currentOperatorPublicId,
        asOf: state.asOf,
      })
      throw error
    }

    return isCurrent()
  })

  walletRefreshQueue = pending.then(
    () => {
      pendingWalletRefreshes -= 1
    },
    () => {
      pendingWalletRefreshes -= 1
    }
  )

  return pending
}

const loadDarkModePreference = (): boolean => {
  const stored = localStorage.getItem(DARK_MODE_KEY)

  if (stored !== null) {
    return stored === 'true'
  }

  return false
}

const applyLocaleSideEffects = (locale: AppLocale): void => {
  try {
    localStorage.setItem(LOCALE_STORAGE_KEY, locale)
  } catch {
    void 0
  }

  switchLanguage(getCatalogLanguage(locale))
}

const persistDefaultLanguageToBackend = async (locale: AppLocale): Promise<boolean> => {
  const { isAuthenticated, hasPermission } = useAuthStore.getState()

  if (!isAuthenticated || !hasPermission(Permission.MANAGE_SELF_ACCOUNT)) {
    return false
  }

  try {
    await apiClient.postJSON('/api/auth/me/update', {
      default_language: getCatalogLanguage(locale),
    })

    return true
  } catch (error: unknown) {
    console.warn('Failed to persist default_language to backend', error)

    return false
  }
}

interface ScopeSelection {
  wallet: string | null
  operator: string | null
  asOf: string | null
}

interface AppStore extends AppState {
  setConnected: (connected: boolean) => void
  setConnectionLag: (lag: number) => void
  setSubscribedTopics: (topics: string[]) => void
  updateLastUpdate: () => void
  toggleDarkMode: () => void
  setAsOf: (asOf: string) => void
  clearAsOf: () => void
  setCurrentOperatorPublicId: (id: string | null) => void
  setCurrentWalletPublicId: (id: string | null) => void
  selectWalletAndRefresh: (nextWalletId: string | null) => Promise<void>
  reserveScopeSelection: () => number
  invalidateScopeSelection: () => number
  isWalletSelectionPending: () => boolean
  waitForWalletSelection: () => Promise<void>
  selectScopeAndRefresh: (
    next: ScopeSelection,
    forceRefresh?: boolean,
    isCurrent?: () => boolean,
    selectionVersion?: number
  ) => Promise<boolean>
  setLocale: (locale: AppLocale) => Promise<void>
  setFinancialColorPreference: (preference: FinancialColorPreference) => void
}

export const useAppStore = create<AppStore>()(
  subscribeWithSelector((set, _get) => ({
    isConnected: false,
    connectionLag: 0,
    subscribedTopics: [],
    lastUpdate: new Date().toISOString(),
    isDarkMode: loadDarkModePreference(),
    asOf: null,
    isTimeTraveling: false,
    currentOperatorPublicId: null,
    currentWalletPublicId: null,
    locale: detectInitialLocale(),
    financialColorPreference: loadStoredFinancialColorPreference(),
    setConnected: connected => set({ isConnected: connected }),
    setConnectionLag: lag => set({ connectionLag: lag }),
    setSubscribedTopics: topics => set({ subscribedTopics: topics }),
    updateLastUpdate: () => set({ lastUpdate: new Date().toISOString() }),
    toggleDarkMode: () =>
      set(state => {
        const next = !state.isDarkMode

        localStorage.setItem(DARK_MODE_KEY, String(next))

        return { isDarkMode: next }
      }),
    setAsOf: (asOf: string) => {
      scopeSelectionVersion += 1
      apiClient.setTimeTravelAsOf(asOf)
      set({ asOf, isTimeTraveling: true })
    },
    clearAsOf: () => {
      scopeSelectionVersion += 1
      apiClient.setTimeTravelAsOf(null)
      invalidateAppQueries({ refetchType: 'none' })
      set({ asOf: null, isTimeTraveling: false })
      refetchConfirmedReads()
    },
    setCurrentOperatorPublicId: (id: string | null) => {
      scopeSelectionVersion += 1
      const version = advanceWalletSelectionIntent()

      if (version !== walletSelectionVersion) return

      invalidateAppQueries({ refetchType: 'none' })

      if (version !== walletSelectionVersion) return

      apiClient.setOperatorScope(id)
      apiClient.setWalletScope(null)
      set({ currentOperatorPublicId: id, currentWalletPublicId: null })
      refetchConfirmedReads()
    },
    setCurrentWalletPublicId: (id: string | null) => {
      scopeSelectionVersion += 1
      const version = advanceWalletSelectionIntent()

      if (version !== walletSelectionVersion) return

      invalidateAppQueries({ refetchType: 'none' })

      if (version !== walletSelectionVersion) return

      apiClient.setWalletScope(id)
      set({ currentWalletPublicId: id })
      refetchConfirmedReads()
    },
    /**
     * Wallet-picker sync. Mints a new JWT with the chosen wallet claim
     * BEFORE swapping the client scope, so the next REST/WS call
     * authorises against the new wallet. Uses `useAuthStore.getState()`
     * (not the `useAuth()` hook — Zustand actions run outside React's
     * hook context).
     *
     * On refresh failure the picker state is left unchanged so the user
     * stays on the previous wallet; the refresh failure handler in
     * `useAuthStore` logs + throws so the caller sees the error.
     */
    selectWalletAndRefresh: async (nextWalletId: string | null) => {
      scopeSelectionVersion += 1
      const version = advanceWalletSelectionIntent()
      const accepted = await refreshWalletSelection(
        nextWalletId,
        () => version === walletSelectionVersion
      )

      if (!accepted) return

      apiClient.setWalletScope(nextWalletId)
      invalidateAppQueries({ refetchType: 'none' })
      set({ currentWalletPublicId: nextWalletId })
      refetchConfirmedReads()
    },
    reserveScopeSelection: () => {
      const version = ++scopeSelectionVersion

      advanceWalletSelectionIntent()

      return version
    },
    invalidateScopeSelection: () => ++scopeSelectionVersion,
    isWalletSelectionPending: () => pendingWalletRefreshes > 0,
    waitForWalletSelection: async () => {
      let observed: Promise<void>

      do {
        observed = walletRefreshQueue
        await observed
      } while (observed !== walletRefreshQueue)
    },
    selectScopeAndRefresh: async (next, forceRefresh = false, isCurrent, selectionVersion) => {
      const before = _get()
      const version = selectionVersion ?? _get().reserveScopeSelection()
      const active = (): boolean => version === scopeSelectionVersion && (isCurrent?.() ?? true)

      if (
        forceRefresh ||
        pendingWalletRefreshes > 0 ||
        next.wallet !== before.currentWalletPublicId ||
        next.operator !== before.currentOperatorPublicId
      ) {
        const accepted = await refreshWalletSelection(next.wallet, active)

        if (!accepted) return false
      }

      if (!active()) return false

      apiClient.setOperatorScope(next.operator)
      apiClient.setWalletScope(next.wallet)
      apiClient.setTimeTravelAsOf(next.asOf)
      invalidateAppQueries({ refetchType: 'none' })
      set({
        currentOperatorPublicId: next.operator,
        currentWalletPublicId: next.wallet,
        asOf: next.asOf,
        isTimeTraveling: next.asOf !== null,
      })
      const unchanged =
        next.wallet === before.currentWalletPublicId &&
        next.operator === before.currentOperatorPublicId &&
        next.asOf === before.asOf

      refetchConfirmedReads(unchanged ? next : undefined)

      return true
    },
    setLocale: async (locale: AppLocale): Promise<void> => {
      set({ locale })
      applyLocaleSideEffects(locale)
      const persisted = await persistDefaultLanguageToBackend(locale)

      if (persisted) {
        invalidateAppQueries({ queryKey: queryKeys.relatedInstrumentsAll })
      }
    },
    setFinancialColorPreference: (preference: FinancialColorPreference) => {
      storeFinancialColorPreference(preference)
      set({ financialColorPreference: preference })
    },
  }))
)

subscribeAccountLocale(locale => {
  useAppStore.setState({ locale })
})
