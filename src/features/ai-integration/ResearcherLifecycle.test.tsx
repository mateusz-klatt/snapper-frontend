import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { toast } from 'react-hot-toast'
import { AIIntegration } from './AIIntegration'
import {
  useCreateAiResearcher,
  useDeactivateAiResearcher,
} from '../../hooks/queries/ai-researchers'
import type { ResearcherCreatedResponse, ResearcherRead } from '../../types/api'

const mocks = vi.hoisted(() => ({
  getJSON: vi.fn(),
  postJSON: vi.fn(),
  hasPermission: vi.fn((_permission: string) => true),
  readOnly: vi.fn(() => false),
  authenticated: true,
}))

vi.mock('../../lib/apiClient', () => ({
  apiClient: { getJSON: mocks.getJSON, postJSON: mocks.postJSON },
  APIError: Error,
}))

vi.mock('../../stores/auth', () => ({
  useAuth: () => ({ hasPermission: mocks.hasPermission, isAuthenticated: mocks.authenticated }),
}))

vi.mock('../../hooks/useIsReadOnly', () => ({ useIsReadOnly: mocks.readOnly }))
vi.mock('../../components/LiveOnlyNotice', () => ({ LiveOnlyNotice: () => null }))
vi.mock('react-hot-toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((yes, no) => {
    resolve = yes
    reject = no
  })

  return { promise, resolve, reject }
}

const provenance = {
  public_id: 'envelope',
  session_id: 'session',
  sequence_id: 1,
  timestamp: '2026-03-01T12:00:00Z',
}

const researcher: ResearcherRead = {
  public_id: 'researcher/id',
  username: 'ai-research-macro-abc123',
  label: 'macro',
  created_by_user_public_id: 'owner',
  created_at: provenance.timestamp,
  is_active: true,
  token_expires_at: '2026-03-10T12:00:00Z',
}

const created: ResearcherCreatedResponse = {
  ...provenance,
  type: 'researcher_created_response',
  payload: { researcher, access_token: 'one-time-pat', expires_in: 3600 },
}

const list = (payload: ResearcherRead[], activeLimit: number | null = 7) => ({
  ...provenance,
  type: 'researcher_list',
  count: payload.length,
  payload,
  active_limit: activeLimit,
})

const detail = (payload: ResearcherRead) => ({
  ...provenance,
  type: 'researcher_response',
  payload,
})

const researcherPath = '/api/ai-researchers'
const detailPath = '/api/ai-researchers/researcher%2Fid'
const delegateList = {
  ...provenance,
  type: 'delegate_list',
  count: 0,
  payload: [],
  active_limit: 12,
}

const respond = (values: Record<string, unknown> = {}) => {
  const routes: Readonly<Record<string, unknown>> = {
    '/api/settings/features': {
      ...provenance,
      type: 'feature_flags_response',
      payload: { ai_integration_enabled: true },
    },
    '/api/ai-delegates': delegateList,
    [researcherPath]: list([]),
    [detailPath]: detail(researcher),
    ...values,
  }

  mocks.getJSON.mockImplementation(async (path: string) => {
    const response = routes[path]

    if (response instanceof Error) throw response

    return response
  })
}

const renderPage = () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })

  return {
    client,
    ...render(
      <QueryClientProvider client={client}>
        <AIIntegration />
      </QueryClientProvider>
    ),
  }
}

const openCreate = async () => {
  const user = userEvent.setup()

  await user.click(await screen.findByRole('button', { name: 'Create researcher' }))

  return { user, dialog: within(screen.getByRole('dialog')) }
}

describe('researcher lifecycle on AI Integration', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    mocks.hasPermission.mockReturnValue(true)
    mocks.readOnly.mockReturnValue(false)
    mocks.authenticated = true
    respond()
  })

  it('shows both live limits and copies the token only in the create response', async () => {
    const posted = deferred<ResearcherCreatedResponse>()

    mocks.postJSON.mockReturnValueOnce(posted.promise)
    renderPage()
    expect(await screen.findByText('0 / 12 active')).toBeInTheDocument()
    expect(await screen.findByText('0 / 7 active')).toBeInTheDocument()
    const { user, dialog } = await openCreate()
    const submit = dialog.getByRole('button', { name: 'Create researcher' })

    expect(submit).toBeDisabled()
    fireEvent.submit(dialog.getByRole('textbox').closest('form') as HTMLFormElement)
    expect(mocks.postJSON).not.toHaveBeenCalled()
    await user.type(dialog.getByLabelText('Label'), '  macro  ')
    await user.click(submit)
    expect(mocks.postJSON).toHaveBeenCalledWith(researcherPath, { label: 'macro' })
    expect(submit).toBeDisabled()
    await user.keyboard('{Escape}')
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    respond({ [researcherPath]: list([researcher]) })
    await act(async () => posted.resolve(created))

    expect(await dialog.findByText(/will not be shown again/)).toBeInTheDocument()
    const clipboard = vi.spyOn(navigator.clipboard, 'writeText')

    await user.click(dialog.getByRole('button', { name: 'Copy config snippet to clipboard' }))
    expect(clipboard).toHaveBeenCalledWith(expect.stringContaining('one-time-pat'))
    expect(await screen.findByText('1 / 7 active')).toBeInTheDocument()
    await user.click(dialog.getByRole('button', { name: /I have saved/ }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Create researcher' }))
    expect(screen.getByLabelText('Label')).toHaveValue('')
    expect(screen.queryByText(/will not be shown again/)).not.toBeInTheDocument()
  })

  it('keeps the form open after a failed create', async () => {
    mocks.postJSON.mockRejectedValueOnce(new Error('Conflict'))
    renderPage()
    const { user, dialog } = await openCreate()

    await user.type(dialog.getByLabelText('Label'), 'another')
    await user.click(dialog.getByRole('button', { name: 'Create researcher' }))
    expect(await dialog.findByRole('alert')).toHaveTextContent('Could not create researcher.')
    await user.click(dialog.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('confirms revocation, then updates both detail and list', async () => {
    respond({ [researcherPath]: list([researcher]) })
    const user = userEvent.setup()
    const inactive = { ...researcher, is_active: false, token_expires_at: null }

    mocks.postJSON.mockRejectedValueOnce('failure').mockImplementationOnce(async () => {
      respond()

      return detail(inactive)
    })
    renderPage()
    await user.click(await screen.findByRole('button', { name: 'View researcher macro' }))
    expect(await screen.findByRole('heading', { name: 'macro' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Revoke' }))
    let dialog = within(screen.getByRole('dialog', { name: 'Revoke researcher "macro"?' }))

    await user.click(dialog.getByRole('button', { name: 'Cancel' }))
    expect(mocks.postJSON).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Revoke' }))
    dialog = within(screen.getByRole('dialog'))
    await user.click(dialog.getByRole('button', { name: 'Revoke' }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Failed to revoke researcher'))
    await user.click(dialog.getByRole('button', { name: 'Revoke' }))
    expect(mocks.postJSON).toHaveBeenLastCalledWith(`${detailPath}/deactivate`)
    expect(await screen.findByText('Revoked')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Revoke' })).not.toBeInTheDocument()
    expect(toast.success).toHaveBeenCalledWith('Researcher revoked')
    await user.click(screen.getByRole('button', { name: 'Back to list' }))
    expect(await screen.findByText('0 / 7 active')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'View researcher macro' })).not.toBeInTheDocument()
  })

  it('renders list loading, list errors, and unavailable detail', async () => {
    const pending = deferred<never>()

    respond({
      [researcherPath]: pending.promise,
      '/api/ai-delegates': new Error('offline'),
    })
    const first = renderPage()

    expect(await screen.findByText('Loading researchers…')).toBeInTheDocument()
    expect(await screen.findByText('Could not load delegates.')).toBeInTheDocument()
    await act(async () => pending.reject(new Error('offline')))
    expect(await screen.findByText('Could not load researchers.')).toBeInTheDocument()
    first.unmount()

    const pendingDetail = deferred<never>()

    respond({ [researcherPath]: list([researcher]), [detailPath]: pendingDetail.promise })
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'View researcher macro' }))
    expect(await screen.findByText('Loading researcher…')).toBeInTheDocument()
    await act(async () => pendingDetail.reject(new Error('missing')))
    expect(await screen.findByText('Researcher not found or unavailable.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Back to list' }))
    expect(await screen.findByRole('button', { name: 'View researcher macro' })).toBeInTheDocument()
  })

  it('keeps global read-only lists usable without showing an owner count or mutation controls', async () => {
    mocks.hasPermission.mockImplementation(permission => permission === 'read:ai_integration')
    const researcherWithoutToken = { ...researcher, token_expires_at: null }

    respond({
      [researcherPath]: list([researcherWithoutToken], null),
      [detailPath]: detail(researcherWithoutToken),
    })
    renderPage()
    expect(await screen.findByText('No unrevoked access token is recorded.')).toBeInTheDocument()
    expect(screen.queryByText('1 / 7 active')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Create researcher' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'View researcher macro' }))
    expect(await screen.findByRole('heading', { name: 'macro' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Revoke' })).not.toBeInTheDocument()
  })

  it('disables writes in time travel even for a manager', async () => {
    mocks.readOnly.mockReturnValue(true)
    respond({ [researcherPath]: list([researcher]) })
    renderPage()
    expect(await screen.findByRole('button', { name: 'Create researcher' })).toBeDisabled()
    fireEvent.click(await screen.findByRole('button', { name: 'View researcher macro' }))
    expect(await screen.findByRole('button', { name: 'Revoke' })).toBeDisabled()
  })

  it('rechecks management permission inside both mutations', async () => {
    mocks.hasPermission.mockReturnValue(false)
    const client = new QueryClient()
    const create = vi.fn()
    const revoke = vi.fn()

    function MutationButtons() {
      const createMutation = useCreateAiResearcher()
      const revokeMutation = useDeactivateAiResearcher()

      return (
        <>
          <button
            type='button'
            onClick={() => createMutation.mutate({ label: 'test' }, { onError: create })}
          >
            Create
          </button>
          <button type='button' onClick={() => revokeMutation.mutate('test', { onError: revoke })}>
            Revoke
          </button>
        </>
      )
    }

    render(
      <QueryClientProvider client={client}>
        <MutationButtons />
      </QueryClientProvider>
    )
    fireEvent.click(screen.getByRole('button', { name: 'Create' }))
    fireEvent.click(screen.getByRole('button', { name: 'Revoke' }))
    await waitFor(() => {
      expect(create).toHaveBeenCalledWith(
        expect.any(Error),
        expect.anything(),
        undefined,
        expect.anything()
      )
      expect(revoke).toHaveBeenCalledWith(
        expect.any(Error),
        expect.anything(),
        undefined,
        expect.anything()
      )
    })
    expect(mocks.postJSON).not.toHaveBeenCalled()
  })
})
