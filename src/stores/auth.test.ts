import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook } from '@testing-library/react'
import { useAuth, useAuthStore } from './auth'
import { apiClient } from '../lib/apiClient'
import { queryClient } from '../lib/queryClient'
import { makeUserProfile } from '../test/factories'
import { Permission, ROLE_PERMISSIONS } from '../types/permissions.generated'

vi.mock('../lib/apiClient', async importOriginal => {
  const { apiClient } = await importOriginal<typeof import('../lib/apiClient')>()

  return {
    apiClient: {
      post: vi.fn(),
      postJSON: vi.fn(),
      get: vi.fn(),
      refreshSession: vi.fn(),
      claimWsTicketCache: vi.fn(() => true),
      setCsrfToken: vi.fn(),
      getSessionEpoch: apiClient.getSessionEpoch.bind(apiClient),
      advanceSessionEpoch: apiClient.advanceSessionEpoch.bind(apiClient),
      clearCSRFToken: vi.fn(apiClient.clearCSRFToken.bind(apiClient)),
    },
  }
})

const refreshResponse = (payload: unknown): Response =>
  ({ ok: true, status: 200, json: () => Promise.resolve(payload) }) as unknown as Response

vi.mock('../lib/wsTicketCache', () => ({
  storeWsTicket: vi.fn(),
}))
vi.mock('../lib/queryClient', () => ({
  queryClient: {
    clear: vi.fn(),
  },
}))
describe('auth store', () => {
  it('opens every application resource for auditors without granting writes', () => {
    useAuthStore.setState({
      user: makeUserProfile({
        username: 'auditor',
        role: 'auditor',
        effective_permissions: [...ROLE_PERMISSIONS.auditor],
      }),
      isAuthenticated: true,
    })
    const { canAccess, hasPermission } = useAuthStore.getState()

    for (const resource of [
      'overview',
      'market',
      'accounts',
      'orders',
      'positions',
      'signals',
      'strategies',
      'processes',
      'health',
      'admin',
      'settings',
      'backtests',
      'ai-integration',
      'ai-reviews',
      'notifications',
    ]) {
      expect(canAccess(resource)).toBe(true)
    }

    for (const permission of [
      'manage:users',
      'configure:system',
      'create:orders',
      'manage:self_account',
    ] as const) {
      expect(hasPermission(permission)).toBe(false)
    }
  })
  beforeEach(() => {
    vi.clearAllMocks()
    useAuthStore.setState({
      user: null,
      isAuthenticated: false,
      isLoading: false,
      error: null,
      csrfToken: null,
    })
  })
  it('initializes with unauthenticated state', () => {
    const state = useAuthStore.getState()

    expect(state.isAuthenticated).toBe(false)
    expect(state.user).toBeNull()
  })
  it('provides login function', () => {
    const state = useAuthStore.getState()

    expect(typeof state.login).toBe('function')
  })
  it('provides logout function', () => {
    const state = useAuthStore.getState()

    expect(typeof state.logout).toBe('function')
  })
  it('provides clearError function', () => {
    const state = useAuthStore.getState()

    useAuthStore.setState({ error: 'Test error' })
    state.clearError()
    expect(useAuthStore.getState().error).toBeNull()
  })
  it('provides setLoading function', () => {
    const state = useAuthStore.getState()

    state.setLoading(true)
    expect(useAuthStore.getState().isLoading).toBe(true)
  })
  it('provides hasPermission helper', () => {
    const state = useAuthStore.getState()

    expect(typeof state.hasPermission).toBe('function')
  })
  it('provides canAccess helper', () => {
    const state = useAuthStore.getState()

    expect(typeof state.canAccess).toBe('function')
  })
  it('useAuth exposes store selectors', () => {
    useAuthStore.setState({
      user: {
        type: 'user_profile' as const,
        sequence_id: 0,
        public_id: 'test-pid',
        timestamp: '2024-01-01T00:00:00Z',
        session_id: 'test-sid',
        username: 'viewer',
        role: 'viewer',
        is_active: true,
        created_at: '2026-01-01T00:00:00Z',
        operator_public_ids: [],
        effective_permissions: [],
      },
      isAuthenticated: true,
      isLoading: false,
      error: null,
    })
    const { result } = renderHook(() => useAuth())

    expect(result.current.user?.role).toBe('viewer')
    expect(result.current.isAuthenticated).toBe(true)
    expect(typeof result.current.login).toBe('function')
    expect(typeof result.current.hasPermission).toBe('function')
  })
  it('hasPermission returns false when no user', () => {
    const state = useAuthStore.getState()

    expect(state.hasPermission('manage:users')).toBe(false)
  })
  it('hasPermission reads the effective token grant without an admin bypass', () => {
    useAuthStore.setState({
      user: {
        type: 'user_profile' as const,
        sequence_id: 0,
        public_id: 'test-pid',
        timestamp: '2024-01-01T00:00:00Z',
        session_id: 'test-sid',
        username: 'admin',
        role: 'admin',
        is_active: true,
        created_at: '2026-01-01T00:00:00Z',
        operator_public_ids: [],
        effective_permissions: ['manage:users', 'read:market_data', 'configure:system'],
      },
      isAuthenticated: true,
    })
    const state = useAuthStore.getState()

    expect(state.hasPermission('manage:users')).toBe(true)
    expect(state.hasPermission('read:market_data')).toBe(true)
    expect(state.hasPermission('configure:system')).toBe(true)
  })
  it('hasPermission checks an operator effective scope', () => {
    useAuthStore.setState({
      user: {
        type: 'user_profile' as const,
        sequence_id: 0,
        public_id: 'test-pid',
        timestamp: '2024-01-01T00:00:00Z',
        session_id: 'test-sid',
        username: 'operator',
        role: 'operator',
        is_active: true,
        created_at: '2026-01-01T00:00:00Z',
        operator_public_ids: [],
        effective_permissions: ['read:market_data', 'create:orders'],
      },
      isAuthenticated: true,
    })
    const state = useAuthStore.getState()

    expect(state.hasPermission('read:market_data')).toBe(true)
    expect(state.hasPermission('create:orders')).toBe(true)
    expect(state.hasPermission('manage:users')).toBe(false)
  })
  it('hasPermission checks a viewer effective scope', () => {
    useAuthStore.setState({
      user: {
        type: 'user_profile' as const,
        sequence_id: 0,
        public_id: 'test-pid',
        timestamp: '2024-01-01T00:00:00Z',
        session_id: 'test-sid',
        username: 'viewer',
        role: 'viewer',
        is_active: true,
        created_at: '2026-01-01T00:00:00Z',
        operator_public_ids: [],
        effective_permissions: ['read:market_data'],
      },
      isAuthenticated: true,
    })
    const state = useAuthStore.getState()

    expect(state.hasPermission('read:market_data')).toBe(true)
    expect(state.hasPermission('create:orders')).toBe(false)
    expect(state.hasPermission('manage:users')).toBe(false)
  })
  it('hasPermission fails closed when effective permissions are absent', () => {
    useAuthStore.setState({
      user: {
        type: 'user_profile' as const,
        sequence_id: 0,
        public_id: 'test-pid',
        timestamp: '2024-01-01T00:00:00Z',
        session_id: 'test-sid',
        username: 'admin-without-session-grant',
        role: 'admin',
        is_active: true,
        created_at: '2026-01-01T00:00:00Z',
        operator_public_ids: [],
        effective_permissions: undefined as never,
      },
      isAuthenticated: true,
    })
    const state = useAuthStore.getState()

    expect(state.hasPermission('read:market_data')).toBe(false)
  })
  it('canAccess returns false when no user', () => {
    const state = useAuthStore.getState()

    expect(state.canAccess('admin')).toBe(false)
  })
  it('canAccess checks admin resource access', () => {
    useAuthStore.setState({
      user: {
        type: 'user_profile' as const,
        sequence_id: 0,
        public_id: 'test-pid',
        timestamp: '2024-01-01T00:00:00Z',
        session_id: 'test-sid',
        username: 'admin',
        role: 'admin',
        is_active: true,
        created_at: '2026-01-01T00:00:00Z',
        operator_public_ids: [],
        effective_permissions: ['manage:users', 'configure:system'],
      },
      isAuthenticated: true,
    })
    const state = useAuthStore.getState()

    expect(state.canAccess('admin')).toBe(true)
    expect(state.canAccess('settings')).toBe(true)
    expect(state.canAccess('overview')).toBe(true)
  })
  it('canAccess checks operator resource access', () => {
    useAuthStore.setState({
      user: {
        type: 'user_profile' as const,
        sequence_id: 0,
        public_id: 'test-pid',
        timestamp: '2024-01-01T00:00:00Z',
        session_id: 'test-sid',
        username: 'operator',
        role: 'operator',
        is_active: true,
        created_at: '2026-01-01T00:00:00Z',
        operator_public_ids: [],
        effective_permissions: ['read:orders'],
      },
      isAuthenticated: true,
    })
    const state = useAuthStore.getState()

    expect(state.canAccess('overview')).toBe(true)
    expect(state.canAccess('orders')).toBe(true)
    expect(state.canAccess('admin')).toBe(false)
    expect(state.canAccess('settings')).toBe(false)
  })
  it('canAccess exposes Administration to a desk membership manager', () => {
    useAuthStore.setState({
      user: {
        type: 'user_profile' as const,
        sequence_id: 0,
        public_id: 'operator-pid',
        timestamp: '2024-01-01T00:00:00Z',
        session_id: 'operator-sid',
        username: 'operator',
        role: 'operator',
        is_active: true,
        created_at: '2026-01-01T00:00:00Z',
        operator_public_ids: ['desk-1'],
        effective_permissions: ['manage:desk_memberships'],
      },
      isAuthenticated: true,
    })

    expect(useAuthStore.getState().canAccess('admin')).toBe(true)
  })
  it('canAccess checks viewer resource access', () => {
    useAuthStore.setState({
      user: {
        type: 'user_profile' as const,
        sequence_id: 0,
        public_id: 'test-pid',
        timestamp: '2024-01-01T00:00:00Z',
        session_id: 'test-sid',
        username: 'viewer',
        role: 'viewer',
        is_active: true,
        created_at: '2026-01-01T00:00:00Z',
        operator_public_ids: [],
        effective_permissions: [
          'read:market_data',
          'read:orders',
          'read:strategies',
          'read:signals',
          'read:system_status',
          'read:processes',
          'read:ai_reviews',
          'read:ai_integration',
        ],
      },
      isAuthenticated: true,
    })
    const state = useAuthStore.getState()

    expect(state.canAccess('overview')).toBe(true)
    expect(state.canAccess('market')).toBe(true)
    expect(state.canAccess('orders')).toBe(true)
    expect(state.canAccess('strategies')).toBe(true)
    expect(state.canAccess('signals')).toBe(true)
    expect(state.canAccess('health')).toBe(true)
    expect(state.canAccess('processes')).toBe(true)
    expect(state.canAccess('ai-reviews')).toBe(true)
    expect(state.canAccess('ai-integration')).toBe(true)
    expect(state.canAccess('admin')).toBe(false)
  })
  it('canAccess accepts any permission alternative for a resource', () => {
    useAuthStore.setState({
      user: {
        type: 'user_profile' as const,
        sequence_id: 0,
        public_id: 'reviewer-pid',
        timestamp: '2024-01-01T00:00:00Z',
        session_id: 'reviewer-sid',
        username: 'reviewer',
        role: 'ai_reviewer',
        is_active: true,
        created_at: '2026-01-01T00:00:00Z',
        operator_public_ids: [],
        effective_permissions: ['submit:ai_review_decision'],
      },
      isAuthenticated: true,
    })

    expect(useAuthStore.getState().canAccess('ai-reviews')).toBe(true)
  })
  it('canAccess allows authenticated empty requirements and denies unknown resources', () => {
    useAuthStore.setState({
      user: {
        type: 'user_profile' as const,
        sequence_id: 0,
        public_id: 'empty-pid',
        timestamp: '2024-01-01T00:00:00Z',
        session_id: 'empty-sid',
        username: 'empty-scope',
        role: 'viewer',
        is_active: true,
        created_at: '2026-01-01T00:00:00Z',
        operator_public_ids: [],
        effective_permissions: [],
      },
      isAuthenticated: true,
    })
    const state = useAuthStore.getState()

    expect(state.canAccess('overview')).toBe(true)
    expect(state.canAccess('does-not-exist')).toBe(false)
  })
  describe('login', () => {
    it('successfully logs in user', async () => {
      const mockUser = {
        type: 'user_profile' as const,
        sequence_id: 0,
        public_id: 'test-pid',
        timestamp: '2024-01-01T00:00:00Z',
        session_id: 'test-sid',
        username: 'testuser',
        role: 'admin' as const,
        is_active: true,
        created_at: '2026-01-01T00:00:00Z',
      }

      vi.mocked(apiClient.post).mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ payload: { user: mockUser, csrf_token: 'test-csrf' } }),
      } as Response)
      const state = useAuthStore.getState()

      await state.login({ username: 'testuser', password: 'password', remember_me: false })
      const updatedState = useAuthStore.getState()

      expect(updatedState.isAuthenticated).toBe(true)
      expect(updatedState.user).toEqual(mockUser)
      expect(updatedState.csrfToken).toBe('test-csrf')
      expect(apiClient.setCsrfToken).toHaveBeenCalledWith('test-csrf')
    })
    it('handles login failure', async () => {
      vi.mocked(apiClient.post).mockResolvedValueOnce({
        ok: false,
        json: () => Promise.resolve({ detail: 'Invalid credentials' }),
      } as Response)
      const state = useAuthStore.getState()

      await expect(
        state.login({ username: 'testuser', password: 'wrong', remember_me: false })
      ).rejects.toThrow('Invalid credentials')
      const updatedState = useAuthStore.getState()

      expect(updatedState.isAuthenticated).toBe(false)
      expect(updatedState.error).toBe('Invalid credentials')
    })
    it('applies user.default_language to i18n and app locale on login when it differs from current', async () => {
      const i18nModule = await import('../i18n/config')
      const { useAppStore } = await import('./app')
      const changeSpy = vi
        .spyOn(i18nModule.default, 'changeLanguage')
        .mockResolvedValue(i18nModule.default.t)
      const defaultLanguage = i18nModule.default.language === 'pl' ? 'de' : 'pl'

      useAppStore.setState({ locale: 'us' })
      const mockUser = {
        type: 'user_profile' as const,
        sequence_id: 0,
        public_id: 'test-pid',
        timestamp: '2024-01-01T00:00:00Z',
        session_id: 'test-sid',
        username: 'testuser',
        role: 'admin' as const,
        is_active: true,
        created_at: '2026-01-01T00:00:00Z',
        default_language: defaultLanguage,
        effective_permissions: [Permission.MANAGE_SELF_ACCOUNT],
      }

      vi.mocked(apiClient.post).mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ payload: { user: mockUser, csrf_token: 'test-csrf' } }),
      } as Response)
      const state = useAuthStore.getState()

      await state.login({ username: 'testuser', password: 'password', remember_me: false })
      expect(changeSpy).toHaveBeenCalledWith(defaultLanguage)
      expect(useAppStore.getState().locale).toBe(defaultLanguage)
      expect(localStorage.getItem(i18nModule.LOCALE_STORAGE_KEY)).toBe(defaultLanguage)
      useAppStore.setState({ locale: 'us' })
      localStorage.removeItem(i18nModule.LOCALE_STORAGE_KEY)
      changeSpy.mockRestore()
    })
    it.each(['auditor', 'unchanged', 'unset'] as const)(
      'preserves the local language on login for %s account preferences',
      async scenario => {
        const { default: i18n } = await import('../i18n/config')
        const changeSpy = vi.spyOn(i18n, 'changeLanguage').mockResolvedValue(i18n.t)
        const localLanguage = i18n.language
        const mockUser = makeUserProfile({
          username: scenario,
          role: scenario === 'auditor' ? 'auditor' : 'admin',
          effective_permissions:
            scenario === 'auditor'
              ? [...ROLE_PERMISSIONS.auditor]
              : [Permission.MANAGE_SELF_ACCOUNT],
          default_language:
            scenario === 'unset'
              ? null
              : scenario === 'unchanged'
                ? localLanguage
                : localLanguage === 'pl'
                  ? 'de'
                  : 'pl',
        })

        useAuthStore.setState({
          user: makeUserProfile({
            username: 'previous-admin',
            effective_permissions: [Permission.MANAGE_SELF_ACCOUNT],
          }),
        })
        vi.mocked(apiClient.post).mockResolvedValueOnce(
          refreshResponse({ payload: { user: mockUser } })
        )

        await useAuthStore.getState().login({
          username: scenario,
          password: 'password',
          remember_me: false,
        })

        expect(changeSpy).not.toHaveBeenCalled()
        expect(i18n.language).toBe(localLanguage)
        expect(useAuthStore.getState().user).toEqual(mockUser)
        changeSpy.mockRestore()
      }
    )
    it('handles login failure without detail', async () => {
      vi.mocked(apiClient.post).mockResolvedValueOnce({
        ok: false,
        json: () => Promise.resolve({}),
      } as Response)
      const state = useAuthStore.getState()

      await expect(
        state.login({ username: 'testuser', password: 'wrong', remember_me: false })
      ).rejects.toThrow('Login failed')
      const updatedState = useAuthStore.getState()

      expect(updatedState.isAuthenticated).toBe(false)
      expect(updatedState.error).toBe('Login failed')
    })
    it('handles non-Error rejection during login', async () => {
      vi.mocked(apiClient.post).mockRejectedValueOnce('boom')
      const state = useAuthStore.getState()

      await expect(
        state.login({ username: 'testuser', password: 'wrong', remember_me: false })
      ).rejects.toBe('boom')
      const updatedState = useAuthStore.getState()

      expect(updatedState.isAuthenticated).toBe(false)
      expect(updatedState.error).toBe('Login failed')
    })
    it('sets loading state during login', async () => {
      vi.mocked(apiClient.post).mockImplementation(
        () =>
          new Promise(resolve => {
            expect(useAuthStore.getState().isLoading).toBe(true)
            resolve({
              ok: true,
              json: () =>
                Promise.resolve({
                  payload: {
                    user: {
                      type: 'user_profile' as const,
                      sequence_id: 0,
                      public_id: 'test-pid',
                      timestamp: '2024-01-01T00:00:00Z',
                      session_id: 'test-sid',
                      username: 'test',
                      role: 'admin',
                      is_active: true,
                      created_at: '2026-01-01T00:00:00Z',
                      operator_public_ids: [],
                    },
                  },
                }),
            } as Response)
          })
      )
      const state = useAuthStore.getState()

      await state.login({ username: 'test', password: 'pass', remember_me: false })
      expect(useAuthStore.getState().isLoading).toBe(false)
    })
  })
  describe('logout', () => {
    beforeEach(() => {
      useAuthStore.setState({
        user: {
          type: 'user_profile' as const,
          sequence_id: 0,
          public_id: 'test-pid',
          timestamp: '2024-01-01T00:00:00Z',
          session_id: 'test-sid',
          username: 'admin',
          role: 'admin',
          is_active: true,
          created_at: '2026-01-01T00:00:00Z',
          operator_public_ids: [],
          effective_permissions: [],
        },
        isAuthenticated: true,
        csrfToken: 'test-csrf',
      })
    })
    it('successfully logs out user', async () => {
      vi.mocked(apiClient.post).mockResolvedValueOnce({ ok: true } as Response)
      const state = useAuthStore.getState()

      await state.logout()
      const updatedState = useAuthStore.getState()

      expect(updatedState.isAuthenticated).toBe(false)
      expect(updatedState.user).toBeNull()
      expect(updatedState.csrfToken).toBeNull()
      expect(apiClient.clearCSRFToken).toHaveBeenCalled()
    })
    it('clears state even if logout request fails', async () => {
      vi.mocked(apiClient.post).mockRejectedValueOnce(new Error('Network error'))
      vi.spyOn(console, 'error').mockImplementation(() => {})
      const state = useAuthStore.getState()

      await state.logout()
      const updatedState = useAuthStore.getState()

      expect(updatedState.isAuthenticated).toBe(false)
      expect(updatedState.user).toBeNull()
    })
    it('calls wsDisconnectCallback when available during logout', async () => {
      vi.mocked(apiClient.post).mockResolvedValueOnce({ ok: true } as Response)
      const mockWsDisconnect = vi.fn()

      ;(window as Window & { wsDisconnectCallback?: () => void }).wsDisconnectCallback =
        mockWsDisconnect
      const state = useAuthStore.getState()

      await state.logout()
      expect(mockWsDisconnect).toHaveBeenCalled()
      delete (window as Window & { wsDisconnectCallback?: () => void }).wsDisconnectCallback
    })
    it('clears React Query cache on successful logout', async () => {
      vi.mocked(apiClient.post).mockResolvedValueOnce({ ok: true } as Response)
      const state = useAuthStore.getState()

      await state.logout()
      expect(vi.mocked(queryClient.clear)).toHaveBeenCalled()
    })
    it('clears React Query cache even when logout request fails', async () => {
      vi.mocked(apiClient.post).mockRejectedValueOnce(new Error('Network error'))
      vi.spyOn(console, 'error').mockImplementation(() => {})
      const state = useAuthStore.getState()

      await state.logout()
      expect(vi.mocked(queryClient.clear)).toHaveBeenCalled()
    })
  })
  describe('refreshToken', () => {
    beforeEach(() => {
      useAuthStore.setState({
        user: {
          type: 'user_profile' as const,
          sequence_id: 0,
          public_id: 'test-pid',
          timestamp: '2024-01-01T00:00:00Z',
          session_id: 'test-sid',
          username: 'admin',
          role: 'admin',
          is_active: true,
          created_at: '2026-01-01T00:00:00Z',
          operator_public_ids: [],
          effective_permissions: [],
        },
        isAuthenticated: true,
      })
    })
    it('successfully refreshes token', async () => {
      const mockUser = {
        type: 'user_profile' as const,
        sequence_id: 0,
        public_id: 'test-pid',
        timestamp: '2024-01-01T00:00:00Z',
        session_id: 'test-sid',
        username: 'admin',
        role: 'admin' as const,
        is_active: true,
        created_at: '2026-01-01T00:00:00Z',
      }

      vi.mocked(apiClient.refreshSession).mockResolvedValueOnce(
        refreshResponse({
          payload: {
            ws_token: 'new-ws-token',
            ws_token_exp: new Date(Date.now() + 3600000).toISOString(),
            csrf_token: 'new-csrf',
            user: mockUser,
          },
        })
      )
      const state = useAuthStore.getState()

      await state.refreshToken()
      expect(apiClient.setCsrfToken).toHaveBeenCalledWith('new-csrf')
      expect(useAuthStore.getState().csrfToken).toBe('new-csrf')
    })
    it('fetches user info if not in response', async () => {
      useAuthStore.setState({ user: null, isAuthenticated: true })
      vi.mocked(apiClient.refreshSession).mockResolvedValueOnce(
        refreshResponse({
          payload: {
            ws_token: 'token',
            ws_token_exp: new Date(Date.now() + 3600000).toISOString(),
            csrf_token: 'csrf',
          },
        })
      )
      vi.mocked(apiClient.get).mockResolvedValueOnce({
        ok: true,
        json: () =>
          Promise.resolve({
            payload: {
              type: 'user_profile' as const,
              sequence_id: 0,
              public_id: 'test-pid',
              timestamp: '2024-01-01T00:00:00Z',
              session_id: 'test-sid',
              username: 'admin',
              role: 'admin',
              is_active: true,
              created_at: '2026-01-01T00:00:00Z',
              operator_public_ids: [],
            },
          }),
      } as Response)
      const state = useAuthStore.getState()

      await state.refreshToken()
      expect(apiClient.get).toHaveBeenCalledWith('/api/auth/me')
    })
    it('adopts user.default_language into app locale on initial unauthenticated session restore only', async () => {
      const i18nModule = await import('../i18n/config')
      const { useAppStore } = await import('./app')
      const changeSpy = vi
        .spyOn(i18nModule.default, 'changeLanguage')
        .mockResolvedValue(i18nModule.default.t)

      useAuthStore.setState({ user: null, isAuthenticated: false })
      useAppStore.setState({ locale: 'us' })
      const polishAdmin = makeUserProfile({
        username: 'admin',
        default_language: 'pl',
        effective_permissions: [Permission.MANAGE_SELF_ACCOUNT],
      })

      vi.mocked(apiClient.refreshSession).mockResolvedValueOnce(
        refreshResponse({
          payload: {
            ws_token: 'token',
            ws_token_exp: new Date(Date.now() + 3600000).toISOString(),
            csrf_token: 'csrf',
            user: polishAdmin,
          },
        })
      )

      await useAuthStore.getState().refreshToken()
      expect(useAppStore.getState().locale).toBe('pl')
      expect(changeSpy).toHaveBeenCalledWith('pl')

      changeSpy.mockClear()
      useAppStore.setState({ locale: 'de' })
      vi.mocked(apiClient.refreshSession).mockResolvedValueOnce(
        refreshResponse({
          payload: {
            ws_token: 'token-2',
            ws_token_exp: new Date(Date.now() + 3600000).toISOString(),
            csrf_token: 'csrf-2',
            user: polishAdmin,
          },
        })
      )

      await useAuthStore.getState().refreshToken()
      expect(useAppStore.getState().locale).toBe('de')
      expect(changeSpy).not.toHaveBeenCalled()

      useAppStore.setState({ locale: 'us' })
      localStorage.removeItem(i18nModule.LOCALE_STORAGE_KEY)
      changeSpy.mockRestore()
    })
    it('does not adopt stale cached user language when boot refresh omits payload.user', async () => {
      const i18nModule = await import('../i18n/config')
      const { useAppStore } = await import('./app')
      const changeSpy = vi
        .spyOn(i18nModule.default, 'changeLanguage')
        .mockResolvedValue(i18nModule.default.t)

      useAuthStore.setState({
        user: makeUserProfile({
          username: 'cached-admin',
          default_language: 'pl',
          effective_permissions: [Permission.MANAGE_SELF_ACCOUNT],
        }),
        isAuthenticated: false,
      })
      useAppStore.setState({ locale: 'us' })
      vi.mocked(apiClient.refreshSession).mockResolvedValueOnce(
        refreshResponse({
          payload: {
            ws_token: 'token',
            ws_token_exp: new Date(Date.now() + 3600000).toISOString(),
            csrf_token: 'csrf',
          },
        })
      )

      await useAuthStore.getState().refreshToken()
      expect(useAppStore.getState().locale).toBe('us')
      expect(changeSpy).not.toHaveBeenCalled()
      changeSpy.mockRestore()
    })
    it('handles refresh failure by silently logging out (no server logout POST)', async () => {
      vi.mocked(apiClient.refreshSession).mockRejectedValueOnce(new Error('Refresh failed'))
      vi.mocked(apiClient.post).mockResolvedValueOnce({ ok: true } as Response)
      vi.spyOn(console, 'error').mockImplementation(() => {})
      const state = useAuthStore.getState()

      await expect(state.refreshToken()).rejects.toThrow('Refresh failed')
      expect(useAuthStore.getState().isAuthenticated).toBe(false)
      expect(apiClient.post).not.toHaveBeenCalled()
    })
    it('does NOT silently log out on a transport error (aborted boot refresh)', async () => {
      useAuthStore.setState({
        user: {
          type: 'user_profile' as const,
          sequence_id: 0,
          public_id: 'test-pid',
          timestamp: '2024-01-01T00:00:00Z',
          session_id: 'test-sid',
          username: 'admin',
          role: 'admin',
          is_active: true,
          created_at: '2026-01-01T00:00:00Z',
          operator_public_ids: [],
          effective_permissions: [],
        },
        isAuthenticated: true,
      })
      vi.mocked(apiClient.refreshSession).mockRejectedValueOnce(new TypeError('Failed to fetch'))
      const state = useAuthStore.getState()

      await expect(state.refreshToken()).rejects.toThrow('Failed to fetch')
      expect(useAuthStore.getState().user).not.toBeNull()
      expect(useAuthStore.getState().isAuthenticated).toBe(true)
      expect(apiClient.clearCSRFToken).not.toHaveBeenCalled()
    })
    it.each([
      ['AbortError', new DOMException('The user aborted a request.', 'AbortError')],
      ['TimeoutError', new DOMException('Refresh request timed out', 'TimeoutError')],
    ])('does NOT silently log out on a %s rejection', async (_name, error) => {
      useAuthStore.setState({
        user: {
          type: 'user_profile' as const,
          sequence_id: 0,
          public_id: 'test-pid',
          timestamp: '2024-01-01T00:00:00Z',
          session_id: 'test-sid',
          username: 'admin',
          role: 'admin',
          is_active: true,
          created_at: '2026-01-01T00:00:00Z',
          operator_public_ids: [],
          effective_permissions: [],
        },
        isAuthenticated: true,
      })
      vi.mocked(apiClient.refreshSession).mockRejectedValueOnce(error)
      const state = useAuthStore.getState()

      await expect(state.refreshToken()).rejects.toBe(error)
      expect(useAuthStore.getState().user).not.toBeNull()
      expect(apiClient.clearCSRFToken).not.toHaveBeenCalled()
    })
    it('silently logs out on non-abort/timeout DOMException rejections', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {})
      vi.mocked(apiClient.refreshSession).mockRejectedValueOnce(
        new DOMException('Invalid state', 'InvalidStateError')
      )

      await expect(useAuthStore.getState().refreshToken()).rejects.toThrow('Invalid state')
      expect(useAuthStore.getState().isAuthenticated).toBe(false)
    })
    it('skips caching ws_token when claimWsTicketCache returns false', async () => {
      const { storeWsTicket } = await import('../lib/wsTicketCache')

      vi.mocked(apiClient.claimWsTicketCache).mockReturnValueOnce(false)
      vi.mocked(apiClient.refreshSession).mockResolvedValueOnce(
        refreshResponse({
          payload: {
            ws_token: 'ws-owned-token',
            ws_token_exp: new Date(Date.now() + 3600000).toISOString(),
            csrf_token: 'new-csrf',
          },
        })
      )

      await useAuthStore.getState().refreshToken()
      expect(storeWsTicket).not.toHaveBeenCalled()
      expect(apiClient.setCsrfToken).toHaveBeenCalledWith('new-csrf')
    })
    it('throws and silently logs out when the refresh response is not ok', async () => {
      vi.mocked(apiClient.refreshSession).mockResolvedValueOnce({
        ok: false,
        status: 401,
        json: () => Promise.resolve({}),
      } as unknown as Response)
      vi.spyOn(console, 'error').mockImplementation(() => {})
      const state = useAuthStore.getState()

      await expect(state.refreshToken()).rejects.toThrow('Refresh failed with status 401')
      expect(useAuthStore.getState().isAuthenticated).toBe(false)
      expect(apiClient.post).not.toHaveBeenCalled()
    })
    it.each([408, 429, 503])(
      'preserves session without silentLogout on transient HTTP %s refresh response',
      async status => {
        vi.mocked(apiClient.refreshSession).mockResolvedValueOnce(
          new Response(null, { status, statusText: 'Transient' })
        )
        const state = useAuthStore.getState()

        await expect(state.refreshToken()).rejects.toMatchObject({
          name: 'APIError',
          status,
        })
        expect(useAuthStore.getState().isAuthenticated).toBe(true)
        expect(apiClient.clearCSRFToken).not.toHaveBeenCalled()
      }
    )
    it('preserves session without silentLogout when refresh body JSON parsing fails', async () => {
      vi.mocked(apiClient.refreshSession).mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: () => Promise.reject(new SyntaxError('Unexpected end of JSON input')),
      } as unknown as Response)

      await expect(useAuthStore.getState().refreshToken()).rejects.toMatchObject({
        name: 'RefreshBodyReadError',
      })
      expect(useAuthStore.getState().isAuthenticated).toBe(true)
      expect(apiClient.clearCSRFToken).not.toHaveBeenCalled()
    })
    it('returns unconfirmed when silentLogout supersedes a pending refresh result', async () => {
      const { storeWsTicket } = await import('../lib/wsTicketCache')
      let resolveRefresh!: (response: Response) => void

      vi.mocked(apiClient.refreshSession).mockImplementationOnce(
        () =>
          new Promise<Response>(resolve => {
            resolveRefresh = resolve
          })
      )

      const pending = useAuthStore.getState().refreshToken()

      useAuthStore.getState().silentLogout()
      vi.mocked(storeWsTicket).mockClear()
      vi.mocked(apiClient.setCsrfToken).mockClear()
      resolveRefresh(
        refreshResponse({
          payload: {
            ws_token: 'stale-token',
            ws_token_exp: '2030-01-01T00:00:00.000Z',
            csrf_token: 'stale-csrf',
          },
        })
      )

      await expect(pending).resolves.toBe(false)
      expect(storeWsTicket).not.toHaveBeenCalled()
      expect(apiClient.setCsrfToken).not.toHaveBeenCalled()
      expect(useAuthStore.getState().isAuthenticated).toBe(false)
      expect(useAuthStore.getState().user).toBeNull()
    })
    it('ignores stale refresh body when silentLogout runs while awaiting response.json()', async () => {
      const { storeWsTicket } = await import('../lib/wsTicketCache')
      let resolveJson!: (payload: unknown) => void

      vi.mocked(apiClient.refreshSession).mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: () =>
          new Promise(resolve => {
            resolveJson = resolve
          }),
      } as unknown as Response)

      const pending = useAuthStore.getState().refreshToken()

      await Promise.resolve()
      useAuthStore.getState().silentLogout()
      vi.mocked(storeWsTicket).mockClear()
      vi.mocked(apiClient.setCsrfToken).mockClear()

      resolveJson({
        payload: {
          ws_token: 'stale-token',
          ws_token_exp: '2030-01-01T00:00:00.000Z',
          csrf_token: 'stale-csrf',
        },
      })

      await expect(pending).resolves.toBe(false)
      expect(storeWsTicket).not.toHaveBeenCalled()
      expect(apiClient.setCsrfToken).not.toHaveBeenCalled()
      expect(useAuthStore.getState().isAuthenticated).toBe(false)
      expect(useAuthStore.getState().user).toBeNull()
    })
    it('ignores stale /api/auth/me completion when silentLogout runs mid-request', async () => {
      useAuthStore.setState({ user: null, isAuthenticated: true })
      let resolveMe!: (response: Response) => void

      vi.mocked(apiClient.refreshSession).mockResolvedValueOnce(
        refreshResponse({ payload: { csrf_token: 'next-csrf' } })
      )
      vi.mocked(apiClient.get).mockImplementationOnce(
        () =>
          new Promise<Response>(resolve => {
            resolveMe = resolve
          })
      )

      const pending = useAuthStore.getState().refreshToken()

      await vi.waitFor(() => expect(resolveMe).toBeDefined())
      useAuthStore.getState().silentLogout()
      resolveMe(
        refreshResponse({
          payload: makeUserProfile({ username: 'stale-user' }),
        })
      )

      await expect(pending).resolves.toBe(false)
      expect(useAuthStore.getState().isAuthenticated).toBe(false)
      expect(useAuthStore.getState().user).toBeNull()
    })
    it('does not re-trigger silentLogout when a superseded refresh fails after logout', async () => {
      let rejectRefresh!: (error: Error) => void

      vi.mocked(apiClient.refreshSession).mockImplementationOnce(
        () =>
          new Promise<Response>((_resolve, reject) => {
            rejectRefresh = reject
          })
      )

      const pending = useAuthStore.getState().refreshToken()

      useAuthStore.getState().silentLogout()
      vi.mocked(apiClient.clearCSRFToken).mockClear()
      rejectRefresh(new Error('Superseded failure'))

      await expect(pending).resolves.toBe(false)
      expect(apiClient.clearCSRFToken).not.toHaveBeenCalled()
    })
    it('stores null ws ticket when ws_token is missing', async () => {
      const { storeWsTicket } = await import('../lib/wsTicketCache')

      vi.mocked(apiClient.refreshSession).mockResolvedValueOnce(
        refreshResponse({
          payload: {
            csrf_token: 'csrf',
            user: {
              type: 'user_profile' as const,
              sequence_id: 0,
              public_id: 'test-pid',
              timestamp: '2024-01-01T00:00:00Z',
              session_id: 'test-sid',
              username: 'admin',
              role: 'admin',
              is_active: true,
              created_at: '2026-01-01T00:00:00Z',
              operator_public_ids: [],
            },
          },
        })
      )
      const state = useAuthStore.getState()

      await state.refreshToken()
      expect(storeWsTicket).toHaveBeenCalledWith(null)
    })
    it('stores null ws ticket when ws_token_exp is missing', async () => {
      const { storeWsTicket } = await import('../lib/wsTicketCache')

      vi.mocked(apiClient.refreshSession).mockResolvedValueOnce(
        refreshResponse({
          payload: {
            csrf_token: 'csrf',
            ws_token: 'token',
            user: {
              type: 'user_profile' as const,
              sequence_id: 0,
              public_id: 'test-pid',
              timestamp: '2024-01-01T00:00:00Z',
              session_id: 'test-sid',
              username: 'admin',
              role: 'admin',
              is_active: true,
              created_at: '2026-01-01T00:00:00Z',
              operator_public_ids: [],
            },
          },
        })
      )
      const state = useAuthStore.getState()

      await state.refreshToken()
      expect(storeWsTicket).toHaveBeenCalledWith(null)
    })
    it('keeps the server csrf cookie when the refresh response omits the token', async () => {
      const mockUser = {
        type: 'user_profile' as const,
        sequence_id: 0,
        public_id: 'test-pid',
        timestamp: '2024-01-01T00:00:00Z',
        session_id: 'test-sid',
        username: 'admin',
        role: 'admin' as const,
        is_active: true,
        created_at: '2026-01-01T00:00:00Z',
      }

      vi.mocked(apiClient.refreshSession).mockResolvedValueOnce(
        refreshResponse({
          payload: {
            ws_token: 'token',
            ws_token_exp: new Date(Date.now() + 3600000).toISOString(),
            user: mockUser,
          },
        })
      )
      const state = useAuthStore.getState()

      await state.refreshToken()
      expect(apiClient.setCsrfToken).not.toHaveBeenCalled()
      expect(useAuthStore.getState().csrfToken).toBeNull()
    })
    it('throws error when fetching user info fails', async () => {
      useAuthStore.setState({ user: null, isAuthenticated: true })
      vi.mocked(apiClient.refreshSession).mockResolvedValueOnce(
        refreshResponse({
          payload: {
            ws_token: 'token',
            ws_token_exp: new Date(Date.now() + 3600000).toISOString(),
            csrf_token: 'csrf',
          },
        })
      )
      vi.mocked(apiClient.get).mockResolvedValueOnce({
        ok: false,
        status: 401,
      } as Response)
      vi.mocked(apiClient.post).mockResolvedValueOnce({ ok: true } as Response)
      vi.spyOn(console, 'error').mockImplementation(() => {})
      const state = useAuthStore.getState()

      await expect(state.refreshToken()).rejects.toThrow('Failed to get user info')
    })
    it('does not update localStorage when userData is null', async () => {
      useAuthStore.setState({ user: null, isAuthenticated: true })
      vi.mocked(apiClient.refreshSession).mockResolvedValueOnce(
        refreshResponse({
          payload: {
            ws_token: 'token',
            ws_token_exp: new Date(Date.now() + 3600000).toISOString(),
            csrf_token: 'csrf',
          },
        })
      )
      vi.mocked(apiClient.get).mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ payload: null }),
      } as unknown as Response)
      const localStorageSpy = vi.spyOn(Storage.prototype, 'setItem')
      const state = useAuthStore.getState()

      await state.refreshToken()
      expect(localStorageSpy).not.toHaveBeenCalledWith('auth_user_id', expect.anything())
      localStorageSpy.mockRestore()
    })

    it('forwards walletId hint as active_wallet_public_id body', async () => {
      vi.mocked(apiClient.refreshSession).mockResolvedValueOnce(
        refreshResponse({
          payload: {
            user: makeUserProfile({ username: 'auditor', active_wallet_public_id: 'wallet-7' }),
          },
        })
      )
      const state = useAuthStore.getState()

      await state.refreshToken({ walletId: 'wallet-7' })
      expect(apiClient.refreshSession).toHaveBeenCalledWith({
        active_wallet_public_id: 'wallet-7',
      })
    })

    it('forwards clear hint as clear_active_wallet body', async () => {
      vi.mocked(apiClient.refreshSession).mockResolvedValueOnce(
        refreshResponse({
          payload: {
            user: makeUserProfile({ username: 'auditor', active_wallet_public_id: null }),
          },
        })
      )
      const state = useAuthStore.getState()

      await state.refreshToken({ clear: true })
      expect(apiClient.refreshSession).toHaveBeenCalledWith({
        clear_active_wallet: true,
      })
    })
    it.each([
      { hint: { walletId: 'w-main' }, confirmed: null },
      { hint: { clear: true as const }, confirmed: 'w-old' },
    ])('refuses an unconfirmed wallet rotation: $confirmed', async ({ hint, confirmed }) => {
      vi.mocked(apiClient.refreshSession).mockResolvedValueOnce(
        refreshResponse({
          payload: {
            user: makeUserProfile({ username: 'auditor', active_wallet_public_id: confirmed }),
          },
        })
      )
      const error = vi.spyOn(console, 'error').mockImplementation(() => {})

      try {
        await expect(useAuthStore.getState().refreshToken(hint)).rejects.toThrow(
          'Session wallet context was not confirmed'
        )
        expect(useAuthStore.getState().isAuthenticated).toBe(false)
      } finally {
        error.mockRestore()
      }
    })
    it('does not confirm a wallet selection from an older cached profile', async () => {
      useAuthStore.setState({
        user: makeUserProfile({ username: 'auditor', active_wallet_public_id: 'w-main' }),
        isAuthenticated: true,
      })
      vi.mocked(apiClient.refreshSession).mockResolvedValueOnce(refreshResponse({ payload: {} }))
      const error = vi.spyOn(console, 'error').mockImplementation(() => {})

      try {
        await expect(useAuthStore.getState().refreshToken({ walletId: 'w-main' })).rejects.toThrow(
          'Session wallet context was not confirmed'
        )
        expect(useAuthStore.getState().isAuthenticated).toBe(false)
      } finally {
        error.mockRestore()
      }
    })
  })
  describe('useAuth hook', () => {
    it('is exported and defined', async () => {
      const authModule = await import('./auth')

      expect(authModule.useAuth).toBeDefined()
      expect(typeof authModule.useAuth).toBe('function')
    })
  })
  describe('silentLogout', () => {
    beforeEach(() => {
      useAuthStore.setState({
        user: {
          type: 'user_profile' as const,
          sequence_id: 0,
          public_id: 'test-pid',
          timestamp: '2024-01-01T00:00:00Z',
          session_id: 'test-sid',
          username: 'admin',
          role: 'admin',
          is_active: true,
          created_at: '2026-01-01T00:00:00Z',
          operator_public_ids: [],
          effective_permissions: [],
        },
        isAuthenticated: true,
        csrfToken: 'test-csrf',
      })
    })
    it('clears auth state without API call', () => {
      const state = useAuthStore.getState()

      state.silentLogout()
      const updatedState = useAuthStore.getState()

      expect(updatedState.isAuthenticated).toBe(false)
      expect(updatedState.user).toBeNull()
      expect(updatedState.csrfToken).toBeNull()
      expect(updatedState.isLoading).toBe(false)
      expect(updatedState.error).toBeNull()
      expect(apiClient.post).not.toHaveBeenCalled()
      expect(apiClient.clearCSRFToken).toHaveBeenCalled()
    })
    it('calls wsDisconnectCallback when available during silentLogout', () => {
      const mockWsDisconnect = vi.fn()

      ;(window as Window & { wsDisconnectCallback?: () => void }).wsDisconnectCallback =
        mockWsDisconnect
      const state = useAuthStore.getState()

      state.silentLogout()
      expect(mockWsDisconnect).toHaveBeenCalled()
      delete (window as Window & { wsDisconnectCallback?: () => void }).wsDisconnectCallback
    })
    it('clears React Query cache on silentLogout', () => {
      const state = useAuthStore.getState()

      state.silentLogout()
      expect(vi.mocked(queryClient.clear)).toHaveBeenCalled()
    })
  })
  describe('canAccess with unknown resource', () => {
    it('returns false for unknown resource', () => {
      useAuthStore.setState({
        user: {
          type: 'user_profile' as const,
          sequence_id: 0,
          public_id: 'test-pid',
          timestamp: '2024-01-01T00:00:00Z',
          session_id: 'test-sid',
          username: 'admin',
          role: 'admin',
          is_active: true,
          created_at: '2026-01-01T00:00:00Z',
          operator_public_ids: [],
          effective_permissions: [],
        },
        isAuthenticated: true,
      })
      const state = useAuthStore.getState()

      expect(state.canAccess('unknown_resource')).toBe(false)
    })
  })
  describe('global logout callback', () => {
    it('registers global logout callback on window', () => {
      expect(
        (window as Window & { authLogoutCallback?: () => void }).authLogoutCallback
      ).toBeDefined()
      expect(
        typeof (window as Window & { authLogoutCallback?: () => void }).authLogoutCallback
      ).toBe('function')
    })
    it('global callback silently logs out without a server logout POST', async () => {
      useAuthStore.setState({
        user: {
          type: 'user_profile' as const,
          sequence_id: 0,
          public_id: 'test-pid',
          timestamp: '2024-01-01T00:00:00Z',
          session_id: 'test-sid',
          username: 'admin',
          role: 'admin',
          is_active: true,
          created_at: '2026-01-01T00:00:00Z',
          operator_public_ids: [],
          effective_permissions: [],
        },
        isAuthenticated: true,
      })
      const callback = (window as Window & { authLogoutCallback?: () => void }).authLogoutCallback

      if (callback) {
        await Promise.resolve(callback())
      }

      const state = useAuthStore.getState()

      expect(state.isAuthenticated).toBe(false)
      expect(state.user).toBeNull()
      expect(state.error).toBeNull()
      expect(apiClient.post).not.toHaveBeenCalled()
    })
    it('preserves trimmed WebSocket rejection reasons across silentLogout and ignores blanks', (): void => {
      const callback = (window as Window & { authLogoutCallback?: (reason?: string) => void })
        .authLogoutCallback

      expect(callback).toBeDefined()
      callback?.('  origin_forbidden  ')
      expect(useAuthStore.getState().error).toBe('origin_forbidden')
      expect(useAuthStore.getState().isAuthenticated).toBe(false)

      callback?.('   ')
      expect(useAuthStore.getState().error).toBeNull()
    })
    it('skips callback registration when window is undefined', async () => {
      vi.stubGlobal('window', undefined)
      vi.resetModules()
      const authModule = await import('./auth')

      expect(authModule.useAuthStore.getState).toBeDefined()
      vi.unstubAllGlobals()
      vi.resetModules()
    })
  })
})
