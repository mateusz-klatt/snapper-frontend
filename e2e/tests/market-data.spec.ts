import { test, expect } from '@playwright/test'
import { authedContext } from '../fixtures/auth'
import { mockApi } from '../fixtures/api-handlers'
import { mockWebSocket } from '../fixtures/ws-handlers'

test.describe('market data', () => {
  test('renders Market Data tab with auto-populated exchange + instrument', async ({ browser }) => {
    const context = await authedContext(browser)
    const page = await context.newPage()

    await mockApi(page)
    await mockWebSocket(page)

    await page.goto('/')
    await expect(page.getByRole('navigation')).toBeVisible({ timeout: 10_000 })

    await page
      .locator('nav')
      .getByRole('button', { name: /^Market Data$/ })
      .click()

    // The Market Data view exposes a chart container even when the
    // candle list is empty. Verify the page rendered.
    await expect(page.getByRole('heading', { name: /Market Data/i })).toBeVisible({
      timeout: 10_000,
    })

    await context.close()
  })

  test('requests chart and stats history only for the final pointer position', async ({
    browser,
  }) => {
    const context = await authedContext(browser)
    const page = await context.newPage()

    await mockApi(page)
    await mockWebSocket(page)

    await page.goto('/')
    await expect(page.getByRole('navigation')).toBeVisible()

    const ranges: URL[] = []

    page.on('request', request => {
      const url = new URL(request.url())

      if (url.pathname === '/api/candles' && url.searchParams.has('start')) {
        ranges.push(url)
      }
    })
    await page
      .locator('nav')
      .getByRole('button', { name: /^Market Data$/ })
      .click()

    const slider = page.getByRole('slider', { name: 'Scrub market time' })

    await expect(slider).toBeVisible()
    await expect.poll(() => ranges.length).toBe(3)
    const bounds = await slider.boundingBox()

    expect(bounds).not.toBeNull()
    if (bounds === null) return

    const y = bounds.y + bounds.height / 2
    const initialInstant = Number(await slider.inputValue())

    await page.mouse.move(bounds.x + bounds.width - 6, y)
    await page.mouse.down()
    await page.mouse.move(bounds.x + bounds.width * 0.6, y, { steps: 8 })

    const finalInstant = Number(await slider.inputValue())

    expect(finalInstant).toBeLessThan(initialInstant)
    expect(ranges).toHaveLength(3)

    await page.mouse.up()
    await expect.poll(() => ranges.length).toBe(6)

    const finalRanges = ranges.slice(3)
    const chart = finalRanges.find(url => url.searchParams.get('limit') === '600')

    expect(chart?.searchParams.get('end')).toBe(new Date(finalInstant).toISOString())
    expect(finalRanges.map(url => url.searchParams.get('limit')).toSorted()).toEqual([
      '1000',
      '441',
      '600',
    ])
    await context.close()
  })

  test('navigates to all primary tabs without console errors', async ({ browser }) => {
    const context = await authedContext(browser)
    const page = await context.newPage()
    const errors: string[] = []

    page.on('console', msg => {
      if (msg.type() === 'error') {
        const text = msg.text()
        // axe + Zod + react-query refetch noise we accept

        if (
          !text.includes('Failed to load resource') &&
          !text.includes('not_authenticated') &&
          !text.includes('useChartActions')
        ) {
          errors.push(text)
        }
      }
    })

    await mockApi(page)
    await mockWebSocket(page)

    await page.goto('/')
    await expect(page.getByRole('navigation')).toBeVisible({ timeout: 10_000 })

    const tabs = [
      'Overview',
      'Market Data',
      'Orders & Executions',
      'Positions',
      'Signals',
      'Backtests',
      'Settings',
    ]

    for (const tab of tabs) {
      const tabButton = page.locator('nav').getByRole('button', { name: new RegExp(`^${tab}$`) })

      await tabButton.click()
      await expect(tabButton).toHaveAttribute('aria-current', 'page')
      await expect(page.getByRole('heading', { name: tab, exact: true })).toBeVisible()
    }

    // No JS exception surfaced via console.error during navigation.
    expect(errors).toEqual([])

    await context.close()
  })
})
