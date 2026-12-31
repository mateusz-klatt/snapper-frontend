import { apiClient } from '../apiClient'
import { validateResponse } from '../schemas/api'
import {
  OrderListResponseSchema,
  ExecutionListResponseSchema,
  ExecutionPlanResponseSchema,
  OrderProposalListResponseSchema,
  OrderProposalResponseSchema,
  UnplacedOrderListResponseSchema,
  FuturesKeeperRoundListResponseSchema,
} from '../schemas/api.generated.zod'
import type {
  OrderListResponse,
  ExecutionListResponse,
  ExecutionPlanResponse,
  OrderProposalListResponse,
  OrderProposalResponse,
  UnplacedOrderListResponse,
  FuturesKeeperRoundListResponse,
} from '../../types/api'

export async function getOrders(
  symbol?: string,
  limit: number = 100,
  offset: number = 0,
  exchange?: string
): Promise<OrderListResponse> {
  const params = new URLSearchParams({
    limit: String(limit),
    offset: String(offset),
    order_terms: '1',
  })

  if (symbol) {
    params.set('symbol', symbol)
  }

  if (exchange) {
    params.set('exchange', exchange)
  }

  const data = await apiClient.getJSON(`/api/orders?${params}`)

  return validateResponse(data, OrderListResponseSchema, '/orders')
}

export async function getUnplacedOrders(): Promise<UnplacedOrderListResponse> {
  const data = await apiClient.getJSON('/api/orders/not-placed')

  return validateResponse(data, UnplacedOrderListResponseSchema, '/orders/not-placed')
}

/** Read-only rounds of the futures loop, which keeps its own journal outside the order list. */
export async function getFuturesKeeperRounds(): Promise<FuturesKeeperRoundListResponse> {
  const data = await apiClient.getJSON('/api/orders/futures-keeper-rounds')

  return validateResponse(
    data,
    FuturesKeeperRoundListResponseSchema,
    '/orders/futures-keeper-rounds'
  )
}

export async function getOrderProposals(): Promise<OrderProposalListResponse> {
  const data = await apiClient.getJSON('/api/order-proposals')

  return validateResponse(data, OrderProposalListResponseSchema, '/order-proposals')
}

export async function decideOrderProposal(
  publicId: string,
  decision: 'confirm' | 'reject'
): Promise<OrderProposalResponse> {
  const data = await apiClient.postJSON(
    `/api/order-proposals/${encodeURIComponent(publicId)}/${decision}`,
    {}
  )

  return validateResponse(data, OrderProposalResponseSchema, `/order-proposals/${decision}`)
}

export async function getExecutions(limit: number = 100): Promise<ExecutionListResponse> {
  const params = new URLSearchParams({ limit: String(limit) })
  const data = await apiClient.getJSON(`/api/executions?${params}`)

  return validateResponse(data, ExecutionListResponseSchema, '/executions')
}

export async function createOrder(body: Record<string, unknown>): Promise<ExecutionPlanResponse> {
  const data = await apiClient.postJSON('/api/orders', body)

  return validateResponse(data, ExecutionPlanResponseSchema, '/orders POST')
}

export async function cancelOrder(clientOrderId: string): Promise<ExecutionPlanResponse> {
  const data = await apiClient.postJSON(
    `/api/orders/by-client-order-id/${encodeURIComponent(clientOrderId)}/cancel`,
    {}
  )

  return validateResponse(data, ExecutionPlanResponseSchema, '/orders/by-client-order-id/cancel')
}
