import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { queryClient } from './queryClient'
import { loadRoute } from './recoverRoute'

const origin = 'https://snapper.example'
const reload = vi.fn()
const fetchFile = vi.fn(async (_path: string) => new Response('content'))
const failure = new TypeError('Failed to fetch dynamically imported module: /assets/orders-old.js')
const fail = () => Promise.reject(failure)
const resources = vi.fn()

describe('loadRoute', () => {
  beforeEach(() => {
    sessionStorage.clear()
    reload.mockClear()
    fetchFile.mockClear()
    resources.mockReturnValue([])
    vi.stubGlobal('location', {
      origin,
      href: origin + '/#orders',
      pathname: '/',
      search: '',
      reload,
    })
    vi.stubGlobal('fetch', fetchFile)
    vi.stubGlobal('PerformanceObserver', undefined)
    vi.stubGlobal('performance', { now: () => 10, getEntriesByType: resources })
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true)
    vi.spyOn(queryClient, 'isMutating').mockReturnValue(0)
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    sessionStorage.clear()
    document.body.replaceChildren()
  })

  it('passes through modules, rejected values and unrelated exceptions', async () => {
    const module = { default: () => null }

    await expect(loadRoute(async () => module)).resolves.toBe(module)

    for (const error of [null, new Error('Failed to fetch')]) {
      await expect(loadRoute(() => Promise.reject(error))).rejects.toBe(error)
    }

    expect(fetchFile).not.toHaveBeenCalled()
    expect(reload).not.toHaveBeenCalled()
  })

  it('refreshes only the entry and recent same-origin 404 chunks, once per path', async () => {
    const script = '/assets/orders-v2.js'
    const css = '/assets/orders-v2.css'
    const entry = (path: string, startTime = 10, responseStatus = 404) => ({
      name: origin + path,
      startTime,
      responseStatus,
    })

    resources.mockReturnValue([
      entry(script),
      entry(script),
      entry(css),
      entry('/assets/old.js', 9),
      entry('/assets/ok.js', 11, 200),
      entry('/api/orders'),
      entry('/assets/../../api/orders.js'),
      entry('/assets/orders.js?query'),
      entry('/assets/image.png'),
      { ...entry(script), name: 'https://other.example/assets/orders.js' },
    ])
    await expect(loadRoute(fail)).rejects.toBe(failure)
    expect(fetchFile.mock.calls.map(([path]) => path)).toEqual(['/', script, css])

    for (const path of ['/', script, css]) {
      expect(fetchFile).toHaveBeenCalledWith(path, {
        cache: 'reload',
        redirect: 'error',
        signal: expect.any(AbortSignal),
      })
    }

    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('captures nested failures even when a long-lived tab has a full timing buffer', async () => {
    const disconnect = vi.fn()
    const chunk = (name: string) => ({
      name: origin + '/assets/' + name,
      startTime: 11,
      responseStatus: 404,
    })

    vi.stubGlobal(
      'PerformanceObserver',
      class {
        disconnect = disconnect
        constructor(private readonly callback: (list: { getEntries: () => unknown[] }) => void) {}
        observe() {
          this.callback({ getEntries: () => [chunk('shared.js')] })
        }
        takeRecords() {
          return [chunk('late.js')]
        }
      }
    )
    await expect(loadRoute(fail)).rejects.toBe(failure)
    expect(fetchFile.mock.calls.map(([path]) => path)).toEqual([
      '/',
      '/assets/shared.js',
      '/assets/late.js',
    ])
    expect(disconnect).toHaveBeenCalledTimes(1)
  })

  it('caps work even if many chunks are missing', async () => {
    resources.mockReturnValue(
      Array.from({ length: 20 }, (_, i) => ({
        name: origin + '/assets/' + i + '.js',
        startTime: 11,
        responseStatus: 404,
      }))
    )
    await expect(loadRoute(fail)).rejects.toBe(failure)
    expect(fetchFile).toHaveBeenCalledTimes(12)
  })

  it.each([
    'error loading dynamically imported module',
    'Importing a module script failed.',
    'Unable to preload CSS for /assets/orders.css',
  ])('recovers once from %s', async message => {
    const error = new Error(message)
    const attempt = () => expect(loadRoute(() => Promise.reject(error))).rejects.toBe(error)

    await Promise.all([attempt(), attempt()])
    await attempt()
    expect(reload).toHaveBeenCalledTimes(1)
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 300001)
    await attempt()
    expect(reload).toHaveBeenCalledTimes(2)
  })

  it.each([
    () => {
      location.pathname = '/callback'
    },
    () => {
      location.search = '?state=oauth'
    },
    () => vi.mocked(queryClient.isMutating).mockReturnValue(1),
    () => vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false),
    () => document.body.append(document.createElement('form')),
    () => {
      document.body.innerHTML = '<dialog open></dialog>'
    },
    () => {
      document.body.innerHTML = '<div role="dialog"></div>'
    },
    () => {
      document.body.innerHTML = '<div contenteditable="true"></div>'
    },
    () =>
      vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
        throw new Error('disabled')
      }),
  ])('skips unsafe reloads (%#)', async block => {
    block()
    await expect(loadRoute(fail)).rejects.toBe(failure)
    expect(fetchFile).not.toHaveBeenCalled()
    expect(reload).not.toHaveBeenCalled()
  })

  it('does not reload when it cannot persist the cooldown', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('disabled')
    })
    await expect(loadRoute(fail)).rejects.toBe(failure)
    expect(reload).not.toHaveBeenCalled()
  })

  it('handles browsers without response status and tolerates a failed secondary refresh', async () => {
    resources.mockReturnValue([{ name: origin + '/assets/legacy.css', startTime: 12 }])
    fetchFile.mockResolvedValueOnce(new Response('entry')).mockRejectedValueOnce(new Error('gone'))
    await expect(loadRoute(fail)).rejects.toBe(failure)
    expect(fetchFile.mock.calls.map(([path]) => path)).toEqual(['/', '/assets/legacy.css'])
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('does not reload over a navigation or lock out the new page', async () => {
    fetchFile.mockImplementationOnce(async () => {
      location.href = origin + '/#accounts'

      return new Response('new')
    })
    await expect(loadRoute(fail)).rejects.toBe(failure)
    expect(fetchFile).toHaveBeenCalledTimes(1)
    expect(reload).not.toHaveBeenCalled()
    await expect(loadRoute(fail)).rejects.toBe(failure)
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('retains the original error on a failed refresh or timeout', async () => {
    fetchFile.mockResolvedValueOnce(new Response(null, { status: 503 }))
    await expect(loadRoute(fail)).rejects.toBe(failure)
    fetchFile.mockRejectedValueOnce(new Error('timeout'))
    await expect(loadRoute(fail)).rejects.toBe(failure)
    expect(reload).not.toHaveBeenCalled()
    await expect(loadRoute(fail)).rejects.toBe(failure)
    expect(reload).toHaveBeenCalledTimes(1)
  })
})
