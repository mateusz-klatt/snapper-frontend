import { test, expect } from '@playwright/test'
import { authedContext } from '../fixtures/auth'
import { mockApi } from '../fixtures/api-handlers'
import { mockWebSocket } from '../fixtures/ws-handlers'
import { listEnvelope } from '../fixtures/envelopes'

const proposal = {
  proposal_public_id: 'prop-1',
  status: 'waiting',
  refusal_code: null as string | null,
  plan_public_id: null as string | null,
  client_id: 'client',
  wallet_public_id: 'wal-e2e',
  exchange: 'paper',
  instrument: 'BTC-USD',
  mode: 'paper',
  side: 'buy',
  order_type: 'limit',
  quantity: 0.0005,
  price: 49000,
  stop_price: null,
  leverage: null,
  reduce_only: false,
  post_only: false,
  reason: 'The price broke out of the range of the last three hours.',
  reference_price_usd: 49000,
  price_now_usd: 49120,
  created_at: '2026-12-25T05:00:00Z',
  expires_at: '2026-12-25T06:00:00Z',
  decided_at: null as string | null,
}

test('the user confirms the order that an assistant proposed', async ({ browser }) => {
  const context = await authedContext(browser)
  const page = await context.newPage()
  const confirmed: string[] = []

  await mockApi(page, {
    '**/api/order-proposals*': async route =>
      route.fulfill({
        json: listEnvelope('order_proposal_list', confirmed.length === 0 ? [proposal] : []),
      }),
    '**/api/order-proposals/*/confirm*': async route => {
      confirmed.push(new URL(route.request().url()).pathname)
      expect(route.request().headers()).not.toHaveProperty('authorization')
      await route.fulfill({
        json: {
          type: 'order_proposal',
          sequence_id: 1,
          public_id: 'answer',
          timestamp: '2026-12-25T05:01:00Z',
          session_id: 'e2e',
          payload: { ...proposal, status: 'confirmed', plan_public_id: 'plan-1' },
        },
      })
    },
  })
  await mockWebSocket(page)
  await page.goto('/')
  await page
    .locator('nav')
    .getByRole('button', { name: /^Orders & Executions$/ })
    .click()

  const section = page.getByRole('region', { name: 'Proposed by your assistant (1)' })

  await expect(section.getByText(proposal.reason)).toBeVisible()
  await section.getByRole('button', { name: 'Confirm Order' }).click()
  const dialog = page.getByRole('dialog')

  await expect(dialog.getByText(proposal.reason)).toBeVisible()
  await dialog.getByRole('button', { name: 'Confirm Order' }).click()

  await expect(page.getByText('The order was placed in Snapper.')).toBeVisible()
  expect(confirmed).toEqual(['/api/order-proposals/prop-1/confirm'])
  await context.close()
})
