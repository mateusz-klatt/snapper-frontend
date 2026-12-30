import { queryClient } from './queryClient'

const RELOAD_KEY = 'snapper:route-import-reload'
const RETRY_DELAY_MS = 5 * 60 * 1000
const RESOURCE_SETTLE_MS = 150
const MAX_REFRESH_PATHS = 40
const recovering = new Set<string>()
let failedChunks: string[] = []
const IMPORT_FAILURE =
  /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|Unable to preload CSS for/i

function canReload(href: string): boolean {
  return (
    location.href === href &&
    location.pathname === '/' &&
    !location.search &&
    navigator.onLine &&
    !queryClient.isMutating() &&
    !document.querySelector('form, dialog[open], [role="dialog"], [contenteditable="true"]')
  )
}

function collectMissing(paths: Set<string>, start: number, entries: PerformanceEntry[]): void {
  for (const resource of entries) {
    if (paths.size >= MAX_REFRESH_PATHS) break
    if (resource.startTime < start || !resource.name.startsWith(location.origin + '/assets/'))
      continue

    const path = resource.name.slice(location.origin.length)
    const status = (resource as PerformanceResourceTiming).responseStatus

    if ((!status || status === 404) && /^\/assets\/[\w.-]+\.(js|css)$/.test(path)) {
      paths.add(path)
    }
  }
}

function observeChunks(paths: Set<string>, start: number): PerformanceObserver | undefined {
  try {
    const observer = new PerformanceObserver(list =>
      collectMissing(paths, start, list.getEntries())
    )

    observer.observe({ entryTypes: ['resource'] })

    return observer
  } catch {
    return undefined
  }
}

async function refreshStaticFiles(paths: string[]): Promise<boolean> {
  const signal = AbortSignal.timeout(5000)
  const [entry] = await Promise.allSettled(
    paths.map(async path => {
      const response = await fetch(path, { cache: 'reload', redirect: 'error', signal })

      await response.arrayBuffer()

      return response.ok
    })
  )

  return entry?.status === 'fulfilled' && entry.value
}

function outsideCooldown(): boolean {
  return Date.now() - Number(sessionStorage.getItem(RELOAD_KEY)) >= RETRY_DELAY_MS
}

async function recover(
  href: string,
  paths: Set<string>,
  start: number,
  observer: PerformanceObserver | undefined
): Promise<void> {
  if (recovering.has(href)) return

  recovering.add(href)

  try {
    const allowed = canReload(href)

    await new Promise(resolve => window.setTimeout(resolve, RESOURCE_SETTLE_MS))
    collectMissing(
      paths,
      start,
      observer?.takeRecords() ?? performance.getEntriesByType('resource')
    )
    failedChunks = [...new Set([...paths, ...failedChunks])].slice(0, MAX_REFRESH_PATHS)
    if (!allowed || !canReload(href) || !outsideCooldown()) return
    if (!(await refreshStaticFiles(failedChunks)) || !canReload(href) || !outsideCooldown()) return
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()))
    failedChunks = []
    location.reload()
    await new Promise(resolve => window.setTimeout(resolve, 750))
  } catch {
    return
  } finally {
    recovering.delete(href)
  }
}

export async function loadRoute<T>(load: () => Promise<T>): Promise<T> {
  const href = location.href
  const start = performance.now()
  const paths = new Set(['/'])
  const observer = observeChunks(paths, start)

  try {
    return await load()
  } catch (error) {
    if (error instanceof Error && IMPORT_FAILURE.test(error.message)) {
      await recover(href, paths, start, observer)
    }

    throw error
  } finally {
    observer?.disconnect()
  }
}
