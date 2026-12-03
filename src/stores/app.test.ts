import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest'
import { useAppStore } from './app'
import { useAuthStore } from './auth'
import { apiClient } from '../lib/apiClient'
import i18n from '../i18n/config'
import { queryClient } from '../lib/queryClient'
import { queryKeys } from '../hooks/queries/keys'
import { makeUserProfile } from '../test/factories'
import { QueryObserver } from '@tanstack/react-query'

describe('useAppStore', () => {
  beforeEach(() => {
    useAppStore.setState({
      isConnected: false,
      connectionLag: 0,
      subscribedTopics: [],
      lastUpdate: new Date().toISOString(),
      isDarkMode: true,
      asOf: null,
      isTimeTraveling: false,
      currentWalletPublicId: null,
      currentOperatorPublicId: null,
      locale: 'us',
    })
    useAuthStore.setState({
      isAuthenticated: false,
      user: makeUserProfile({ username: 'viewer', effective_permissions: ['manage:self_account'] }),
    })
    vi.clearAllMocks()
  })
  afterEach(() => {
    vi.restoreAllMocks()
  })
  describe('initial state', () => {
    it('has isConnected as false', () => {
      expect(useAppStore.getState().isConnected).toBe(false)
    })
    it('has connectionLag as 0', () => {
      expect(useAppStore.getState().connectionLag).toBe(0)
    })
    it('has empty subscribedTopics', () => {
      expect(useAppStore.getState().subscribedTopics).toEqual([])
    })
    it('has isDarkMode as true', () => {
      expect(useAppStore.getState().isDarkMode).toBe(true)
    })
    it('has lastUpdate as ISO string', () => {
      const lastUpdate = useAppStore.getState().lastUpdate

      expect(typeof lastUpdate).toBe('string')
      expect(lastUpdate).not.toBeNull()

      if (lastUpdate !== null) {
        expect(() => new Date(lastUpdate)).not.toThrow()
      }
    })
  })
  describe('setConnected', () => {
    it('sets isConnected to true', () => {
      useAppStore.getState().setConnected(true)
      expect(useAppStore.getState().isConnected).toBe(true)
    })
    it('sets isConnected to false', () => {
      useAppStore.getState().setConnected(true)
      useAppStore.getState().setConnected(false)
      expect(useAppStore.getState().isConnected).toBe(false)
    })
  })
  describe('setConnectionLag', () => {
    it('sets connectionLag directly', () => {
      useAppStore.getState().setConnectionLag(150)
      expect(useAppStore.getState().connectionLag).toBe(150)
    })
    it('overwrites previous value without smoothing', () => {
      useAppStore.getState().setConnectionLag(100)
      useAppStore.getState().setConnectionLag(200)
      expect(useAppStore.getState().connectionLag).toBe(200)
    })
  })
  describe('setSubscribedTopics', () => {
    it('replaces all subscribed topics', () => {
      useAppStore.setState({ subscribedTopics: ['old-topic'] })
      useAppStore.getState().setSubscribedTopics(['new-topic-1', 'new-topic-2'])
      expect(useAppStore.getState().subscribedTopics).toEqual(['new-topic-1', 'new-topic-2'])
    })
    it('can set empty topics array', () => {
      useAppStore.setState({ subscribedTopics: ['topic1', 'topic2'] })
      useAppStore.getState().setSubscribedTopics([])
      expect(useAppStore.getState().subscribedTopics).toEqual([])
    })
  })
  describe('updateLastUpdate', () => {
    it('updates lastUpdate to current time', () => {
      const before = new Date().toISOString()

      useAppStore.getState().updateLastUpdate()
      const lastUpdate = useAppStore.getState().lastUpdate
      const after = new Date().toISOString()

      expect(lastUpdate).not.toBeNull()

      if (lastUpdate !== null) {
        expect(lastUpdate >= before).toBe(true)
        expect(lastUpdate <= after).toBe(true)
      }
    })
  })
  describe('toggleDarkMode', () => {
    it('toggles isDarkMode from true to false', () => {
      useAppStore.setState({ isDarkMode: true })
      useAppStore.getState().toggleDarkMode()
      expect(useAppStore.getState().isDarkMode).toBe(false)
    })
    it('toggles isDarkMode from false to true', () => {
      useAppStore.setState({ isDarkMode: false })
      useAppStore.getState().toggleDarkMode()
      expect(useAppStore.getState().isDarkMode).toBe(true)
    })
    it('toggles multiple times', () => {
      useAppStore.setState({ isDarkMode: true })
      useAppStore.getState().toggleDarkMode()
      useAppStore.getState().toggleDarkMode()
      useAppStore.getState().toggleDarkMode()
      expect(useAppStore.getState().isDarkMode).toBe(false)
    })
    it('persists dark mode preference to localStorage', () => {
      useAppStore.setState({ isDarkMode: false })
      useAppStore.getState().toggleDarkMode()
      expect(localStorage.getItem('snapper-dark-mode')).toBe('true')
      useAppStore.getState().toggleDarkMode()
      expect(localStorage.getItem('snapper-dark-mode')).toBe('false')
    })
  })
  describe('setAsOf', () => {
    it('sets asOf and activates time travel mode', () => {
      useAppStore.getState().setAsOf('2026-03-15T10:00:00Z')
      expect(useAppStore.getState().asOf).toBe('2026-03-15T10:00:00Z')
      expect(useAppStore.getState().isTimeTraveling).toBe(true)
    })
    it('overwrites previous asOf value', () => {
      useAppStore.getState().setAsOf('2026-03-15T10:00:00Z')
      useAppStore.getState().setAsOf('2026-01-01T00:00:00Z')
      expect(useAppStore.getState().asOf).toBe('2026-01-01T00:00:00Z')
      expect(useAppStore.getState().isTimeTraveling).toBe(true)
    })
  })
  describe('clearAsOf', () => {
    it('clears asOf and deactivates time travel mode', () => {
      useAppStore.getState().setAsOf('2026-03-15T10:00:00Z')
      useAppStore.getState().clearAsOf()
      expect(useAppStore.getState().asOf).toBeNull()
      expect(useAppStore.getState().isTimeTraveling).toBe(false)
    })
    it('is a no-op when already in live mode', () => {
      useAppStore.getState().clearAsOf()
      expect(useAppStore.getState().asOf).toBeNull()
      expect(useAppStore.getState().isTimeTraveling).toBe(false)
    })

    it('reports an invalidation failure while switching to live mode synchronously', async () => {
      const error = new Error('Cache invalidation failed')
      const report = vi.spyOn(console, 'error').mockImplementation(() => {})
      const invalidate = vi.spyOn(queryClient, 'invalidateQueries').mockRejectedValueOnce(error)

      useAppStore.getState().setAsOf('2026-03-15T10:00:00Z')

      useAppStore.getState().clearAsOf()

      expect(invalidate).toHaveBeenNthCalledWith(1, { refetchType: 'none' })
      expect(useAppStore.getState().asOf).toBeNull()
      expect(useAppStore.getState().isTimeTraveling).toBe(false)
      await vi.waitFor(() =>
        expect(report).toHaveBeenCalledWith('Failed to invalidate application queries:', error)
      )
    })
  })
  describe('setCurrentOperatorPublicId', () => {
    it('sets operator ID and clears wallet ID', () => {
      useAppStore.getState().setCurrentWalletPublicId('w-1')
      useAppStore.getState().setCurrentOperatorPublicId('op-1')

      expect(useAppStore.getState().currentOperatorPublicId).toBe('op-1')
      expect(useAppStore.getState().currentWalletPublicId).toBeNull()
    })
    it('clears operator ID when set to null', () => {
      useAppStore.getState().setCurrentOperatorPublicId('op-1')
      useAppStore.getState().setCurrentOperatorPublicId(null)

      expect(useAppStore.getState().currentOperatorPublicId).toBeNull()
    })
    it('clears apiClient wallet scope alongside zustand wallet state', async () => {
      const { apiClient } = await import('../lib/apiClient')

      apiClient.setWalletScope('w-stale')
      useAppStore.getState().setCurrentOperatorPublicId('op-1')

      expect(apiClient.getWalletScope()).toBeNull()
    })
  })
  describe('setCurrentWalletPublicId', () => {
    it('sets wallet ID without clearing operator ID', () => {
      useAppStore.getState().setCurrentOperatorPublicId('op-1')
      useAppStore.getState().setCurrentWalletPublicId('w-1')

      expect(useAppStore.getState().currentWalletPublicId).toBe('w-1')
      expect(useAppStore.getState().currentOperatorPublicId).toBe('op-1')
    })
    it('clears wallet ID when set to null', () => {
      useAppStore.getState().setCurrentWalletPublicId('w-1')
      useAppStore.getState().setCurrentWalletPublicId(null)

      expect(useAppStore.getState().currentWalletPublicId).toBeNull()
    })
  })
  describe('loadDarkModePreference', () => {
    it('reads dark mode preference from localStorage on module load', async () => {
      localStorage.setItem('snapper-dark-mode', 'true')
      vi.resetModules()
      const { useAppStore: freshStore } = await import('./app')

      expect(freshStore.getState().isDarkMode).toBe(true)
      localStorage.removeItem('snapper-dark-mode')
    })
    it('defaults to false when localStorage has no value', async () => {
      localStorage.removeItem('snapper-dark-mode')
      vi.resetModules()
      const { useAppStore: freshStore } = await import('./app')

      expect(freshStore.getState().isDarkMode).toBe(false)
    })
  })
  describe('setLocale', () => {
    it('keeps auditor language changes local without mutating the shared account', async () => {
      useAuthStore.setState({
        isAuthenticated: true,
        user: makeUserProfile({
          username: 'auditor',
          role: 'auditor',
          effective_permissions: ['read:users'],
        }),
      })
      const postSpy = vi.spyOn(apiClient, 'postJSON')
      const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries')

      await useAppStore.getState().setLocale('pl')
      expect(useAppStore.getState().locale).toBe('pl')
      expect(localStorage.getItem('snapper-locale')).toBe('pl')
      expect(postSpy).not.toHaveBeenCalled()
      expect(invalidateSpy).not.toHaveBeenCalled()
    })
    afterEach(() => {
      localStorage.removeItem('snapper-locale')
      document.documentElement.lang = ''
      document.documentElement.dir = ''
    })
    it("setLocale updates store and writes LOCALE_STORAGE_KEY ('snapper-locale') synchronously before async work", async () => {
      useAuthStore.setState({ isAuthenticated: true })

      let resolvePost: () => void = () => {}

      const postSpy = vi.spyOn(apiClient, 'postJSON').mockImplementation(
        () =>
          new Promise<never>(resolve => {
            resolvePost = () => resolve({} as never)
          }) as Promise<never>
      )
      const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries').mockResolvedValue(undefined)

      const pending = useAppStore.getState().setLocale('pl')

      expect(useAppStore.getState().locale).toBe('pl')
      expect(localStorage.getItem('snapper-locale')).toBe('pl')
      expect(postSpy).toHaveBeenCalledWith('/api/auth/me/update', {
        default_language: 'pl',
      })
      expect(invalidateSpy).not.toHaveBeenCalled()

      resolvePost()
      await pending
      expect(invalidateSpy).toHaveBeenCalledWith({
        queryKey: queryKeys.relatedInstrumentsAll,
      })
    })
    it('sets document.documentElement.lang to the catalog language after changeLanguage resolves', async () => {
      await useAppStore.getState().setLocale('pl')
      await i18n.changeLanguage('pl')
      expect(document.documentElement.lang).toBe('pl')
      await useAppStore.getState().setLocale('de')
      await i18n.changeLanguage('de')
      expect(document.documentElement.lang).toBe('de')
      await useAppStore.getState().setLocale('us')
      await i18n.changeLanguage('en')
      expect(document.documentElement.lang).toBe('en')
    })
    it('sets document.documentElement.dir to ltr for ltr locales', async () => {
      await useAppStore.getState().setLocale('pl')
      await i18n.changeLanguage('pl')
      expect(document.documentElement.dir).toBe('ltr')
    })
    it('sets document.documentElement.dir to rtl for rtl locales', async () => {
      await useAppStore.getState().setLocale('ae')
      await i18n.changeLanguage('ar')
      expect(document.documentElement.dir).toBe('rtl')
    })
    it('falls back gracefully when localStorage.setItem throws', async () => {
      const spy = vi.spyOn(window.localStorage, 'setItem').mockImplementation(() => {
        throw new Error('quota exceeded')
      })

      try {
        await expect(useAppStore.getState().setLocale('pl')).resolves.toBeUndefined()
        expect(useAppStore.getState().locale).toBe('pl')
      } finally {
        spy.mockRestore()
      }
    })
    it('authenticated setLocale invokes applyLocaleSideEffects, then posts default_language, then invalidates queryKeys.relatedInstrumentsAll (in that order)', async () => {
      useAuthStore.setState({ isAuthenticated: true })
      const storageSpy = vi.spyOn(window.localStorage, 'setItem')
      const changeLanguageSpy = vi.spyOn(i18n, 'changeLanguage')
      const postSpy = vi.spyOn(apiClient, 'postJSON').mockResolvedValue({} as never)
      const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries').mockResolvedValue(undefined)

      await useAppStore.getState().setLocale('pl')
      const storageOrder = storageSpy.mock.invocationCallOrder[0]
      const changeLanguageOrder = changeLanguageSpy.mock.invocationCallOrder[0]
      const postOrder = postSpy.mock.invocationCallOrder[0]
      const invalidateOrder = invalidateSpy.mock.invocationCallOrder[0]

      if (
        storageOrder === undefined ||
        changeLanguageOrder === undefined ||
        postOrder === undefined ||
        invalidateOrder === undefined
      ) {
        throw new Error('Expected setLocale collaborators to be called')
      }

      expect(storageSpy).toHaveBeenCalledWith('snapper-locale', 'pl')
      expect(changeLanguageSpy).toHaveBeenCalledWith('pl')
      expect(postSpy).toHaveBeenCalledWith('/api/auth/me/update', {
        default_language: 'pl',
      })
      expect(invalidateSpy).toHaveBeenCalledWith({
        queryKey: queryKeys.relatedInstrumentsAll,
      })
      expect(storageOrder).toBeLessThan(changeLanguageOrder)
      expect(changeLanguageOrder).toBeLessThan(postOrder)
      expect(postOrder).toBeLessThan(invalidateOrder)
    })
    it('unauthenticated setLocale skips backend POST and does NOT invalidate query cache', async () => {
      useAuthStore.setState({ isAuthenticated: false })
      const postSpy = vi.spyOn(apiClient, 'postJSON')
      const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries').mockResolvedValue(undefined)

      await useAppStore.getState().setLocale('pl')
      expect(postSpy).not.toHaveBeenCalled()
      expect(invalidateSpy).not.toHaveBeenCalled()
    })
    it('persists default_language to backend when caller is authenticated', async () => {
      useAuthStore.setState({ isAuthenticated: true })
      const postSpy = vi.spyOn(apiClient, 'postJSON').mockResolvedValue({} as never)

      await useAppStore.getState().setLocale('pl')
      expect(postSpy).toHaveBeenCalledWith('/api/auth/me/update', {
        default_language: 'pl',
      })
    })
    it('authenticated setLocale does NOT invalidate query cache when backend persistence fails (4xx/5xx)', async () => {
      useAuthStore.setState({ isAuthenticated: true })
      vi.spyOn(apiClient, 'postJSON').mockRejectedValue(new Error('500'))
      const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries').mockResolvedValue(undefined)
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})

      try {
        await useAppStore.getState().setLocale('pl')
        expect(invalidateSpy).not.toHaveBeenCalled()
      } finally {
        warnSpy.mockRestore()
      }
    })
    it('setLocale logs warning when backend persistence fails but does not throw', async () => {
      useAuthStore.setState({ isAuthenticated: true })
      vi.spyOn(apiClient, 'postJSON').mockRejectedValue(new Error('500'))
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})

      try {
        await expect(useAppStore.getState().setLocale('pl')).resolves.toBeUndefined()
        expect(useAppStore.getState().locale).toBe('pl')
        expect(warnSpy).toHaveBeenCalled()
      } finally {
        warnSpy.mockRestore()
      }
    })
  })
  describe('setFinancialColorPreference', () => {
    afterEach(() => {
      localStorage.removeItem('snapper-financial-color-preference')
    })
    it('updates the store with the chosen preference', () => {
      useAppStore.getState().setFinancialColorPreference('rising-red')
      expect(useAppStore.getState().financialColorPreference).toBe('rising-red')
    })
    it('persists the preference to localStorage under the shared key', () => {
      useAppStore.getState().setFinancialColorPreference('rising-red')
      expect(localStorage.getItem('snapper-financial-color-preference')).toBe('rising-red')
    })
    it('round-trips the preference through localStorage on module reload', async () => {
      localStorage.setItem('snapper-financial-color-preference', 'rising-red')
      vi.resetModules()
      const { useAppStore: freshStore } = await import('./app')

      expect(freshStore.getState().financialColorPreference).toBe('rising-red')
    })
    it('defaults to auto when localStorage has no value', async () => {
      localStorage.removeItem('snapper-financial-color-preference')
      vi.resetModules()
      const { useAppStore: freshStore } = await import('./app')

      expect(freshStore.getState().financialColorPreference).toBe('auto')
    })
    it('falls back to auto when localStorage has an invalid value', async () => {
      localStorage.setItem('snapper-financial-color-preference', 'not-a-real-value')
      vi.resetModules()
      const { useAppStore: freshStore } = await import('./app')

      expect(freshStore.getState().financialColorPreference).toBe('auto')
    })
  })
  describe('atomic URL scope selection', () => {
    it.each(['wallet picker', 'URL scope'])(
      'keeps the selected wallet scope unchanged when logout supersedes the %s refresh',
      async entry => {
        const app = useAppStore.getState()
        const auth = useAuthStore.getState()
        const user = makeUserProfile({ username: 'viewer', active_wallet_public_id: 'w-old' })
        const next = { wallet: 'w-new', operator: 'o-new', asOf: '2026-10-27T17:00:00.000Z' }
        let releaseRefresh!: (response: Response) => void
        const fetchMock = vi.fn(
          () =>
            new Promise<Response>(resolve => {
              releaseRefresh = resolve
            })
        )

        app.setCurrentOperatorPublicId(null)
        app.setCurrentWalletPublicId('w-old')
        useAuthStore.setState({ isAuthenticated: true, user })
        vi.stubGlobal('fetch', fetchMock)

        try {
          const selection =
            entry === 'wallet picker'
              ? app.selectWalletAndRefresh(next.wallet)
              : app.selectScopeAndRefresh(next)

          await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
          auth.silentLogout()
          releaseRefresh(
            Response.json({ payload: { user: { ...user, active_wallet_public_id: next.wallet } } })
          )

          await expect(selection).resolves.toBe(entry === 'wallet picker' ? undefined : false)
          expect(useAppStore.getState()).toMatchObject({
            currentWalletPublicId: 'w-old',
            currentOperatorPublicId: null,
            asOf: null,
          })
          expect(apiClient.getWalletScope()).toBe('w-old')
          expect(apiClient.getOperatorScope()).toBeNull()
        } finally {
          vi.unstubAllGlobals()
          app.setCurrentWalletPublicId(null)
        }
      }
    )
    it.each([false, true])(
      'retires old scoped reads across a wallet rotation and resumes them on failure: %s',
      async fail => {
        queryClient.clear()
        useAppStore.setState({ currentWalletPublicId: 'w-old' })
        const key = queryKeys.backtestsByStrategyStatus(undefined, undefined, {
          walletPublicId: 'w-old',
          operatorPublicId: null,
          asOf: null,
        })
        let finishOld!: (value: { owner: string }) => void
        const old = new Promise<{ owner: string }>(resolve => {
          finishOld = resolve
        })
        const load = vi
          .fn<() => Promise<{ owner: string }>>()
          .mockReturnValueOnce(old)
          .mockResolvedValue({ owner: 'w-old' })
        const observer = new QueryObserver(queryClient, {
          queryKey: key,
          queryFn: load,
          retry: false,
        })
        const unsubscribe = observer.subscribe(() => {})
        const refresh = vi.spyOn(useAuthStore.getState(), 'refreshToken')

        if (fail) refresh.mockRejectedValueOnce(new TypeError('offline'))
        else refresh.mockResolvedValueOnce(undefined)

        try {
          const selection = useAppStore.getState().selectWalletAndRefresh('w-new')

          if (fail) await expect(selection).rejects.toThrow('offline')
          else await selection
          finishOld({ owner: 'w-new' })
          await old
          await vi.waitFor(() => expect(queryClient.getQueryState(key)?.fetchStatus).toBe('idle'))
          await vi.waitFor(() =>
            expect(queryClient.getQueryData(key)).toEqual(fail ? { owner: 'w-old' } : undefined)
          )
          expect(load).toHaveBeenCalledTimes(fail ? 2 : 1)
        } finally {
          unsubscribe()
          queryClient.clear()
        }
      }
    )
    it('refreshes the wallet claim before publishing one complete scope and horizon', async () => {
      const refresh = vi.spyOn(useAuthStore.getState(), 'refreshToken').mockResolvedValue(undefined)
      const seen: Array<[string | null, string | null, string | null, boolean]> = []
      const unsubscribe = useAppStore.subscribe(state =>
        seen.push([
          state.currentWalletPublicId,
          state.currentOperatorPublicId,
          state.asOf,
          state.isTimeTraveling,
        ])
      )

      try {
        const committed = await useAppStore.getState().selectScopeAndRefresh({
          wallet: 'w-main',
          operator: 'o-main',
          asOf: '2026-10-27T17:00:00.000Z',
        })

        expect(committed).toBe(true)
        expect(refresh).toHaveBeenCalledExactlyOnceWith({ walletId: 'w-main' })
        expect(seen).toEqual([['w-main', 'o-main', '2026-10-27T17:00:00.000Z', true]])
      } finally {
        unsubscribe()
      }
    })
    it('changes only knowledge time without an unnecessary token refresh', async () => {
      const refresh = vi.spyOn(useAuthStore.getState(), 'refreshToken').mockResolvedValue(undefined)
      const committed = await useAppStore
        .getState()
        .selectScopeAndRefresh({ wallet: null, operator: null, asOf: '2026-10-27T17:00:00.000Z' })

      expect(committed).toBe(true)
      expect(refresh).not.toHaveBeenCalled()
      expect(useAppStore.getState().asOf).toBe('2026-10-27T17:00:00.000Z')
    })
    it('refreshes for an operator change even if the wallet is unchanged', async () => {
      const refresh = vi.spyOn(useAuthStore.getState(), 'refreshToken').mockResolvedValue(undefined)
      const committed = await useAppStore
        .getState()
        .selectScopeAndRefresh({ wallet: null, operator: 'o-main', asOf: null })

      expect(committed).toBe(true)
      expect(refresh).toHaveBeenCalledExactlyOnceWith({ clear: true })
      expect(useAppStore.getState().currentOperatorPublicId).toBe('o-main')
    })
    it('never publishes a cancelled time-only URL decision', async () => {
      const refresh = vi.spyOn(useAuthStore.getState(), 'refreshToken').mockResolvedValue(undefined)
      const setTime = vi.spyOn(apiClient, 'setTimeTravelAsOf')
      const committed = await useAppStore
        .getState()
        .selectScopeAndRefresh(
          { wallet: null, operator: null, asOf: '2026-10-27T17:00:00.000Z' },
          false,
          () => false
        )

      expect(committed).toBe(false)
      expect(refresh).not.toHaveBeenCalled()
      expect(setTime).not.toHaveBeenCalled()
      expect(useAppStore.getState().asOf).toBeNull()
    })
    it('preserves a newer time-picker decision while a normal wallet selection awaits refresh', async () => {
      let resolve!: () => void
      const pending = new Promise<void>(done => {
        resolve = done
      })

      vi.spyOn(useAuthStore.getState(), 'refreshToken').mockReturnValueOnce(pending)
      const selection = useAppStore.getState().selectWalletAndRefresh('w-main')

      await Promise.resolve()
      useAppStore.getState().setAsOf('2026-10-27T17:00:00Z')
      resolve()
      await selection
      expect(useAppStore.getState().currentWalletPublicId).toBe('w-main')
      expect(useAppStore.getState().asOf).toBe('2026-10-27T17:00:00Z')
    })
  })
})
