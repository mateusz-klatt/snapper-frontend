import React, { useCallback } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  getOrders,
  getExecutions,
  getUnplacedOrders,
  getFuturesKeeperRounds,
  getOrderProposals,
  decideOrderProposal,
  createOrder,
  cancelOrder,
} from '../../lib/api/orders'
import { APIError } from '../../lib/api/error'
import { useAppStore } from '../../stores/app'
import { useAuth } from '../../stores/auth'
import { safeOrderFromAPI, safeExecutionFromAPI } from '../../lib/transforms'
import type { ExecutionPlanResponse, OrderProposalResponse } from '../../types/api'
import { Permission } from '../../types/permissions.generated'
import type { Order } from '../../types/entities'
import { queryKeys } from './keys'

const ORDER_GROUP_STATUSES = [
  'new',
  'open',
  'filled',
  'partially_filled',
  'cancelled',
  'rejected',
] as const

type OrderGroupStatus = (typeof ORDER_GROUP_STATUSES)[number]
type GroupedOrders = Record<OrderGroupStatus, Order[]>

const ORDER_GROUP_STATUS_SET: ReadonlySet<string> = new Set(ORDER_GROUP_STATUSES)

function isOrderGroupStatus(status: string): status is OrderGroupStatus {
  return ORDER_GROUP_STATUS_SET.has(status)
}

const ORDERS_FALLBACK_POLL_MS = 30_000

const isForbiddenError = (error: unknown): boolean =>
  error instanceof APIError && error.status === 403

function createEmptyOrderGroups(): GroupedOrders {
  return {
    new: [],
    open: [],
    filled: [],
    partially_filled: [],
    cancelled: [],
    rejected: [],
  }
}

export const useOrders = (filters?: { symbol?: string; limit?: number; offset?: number }) => {
  const { isAuthenticated, hasPermission } = useAuth()
  const asOf = useAppStore(s => s.asOf)
  const opId = useAppStore(s => s.currentOperatorPublicId)
  const walletId = useAppStore(s => s.currentWalletPublicId)
  const selectOrders = useCallback(
    (data: Awaited<ReturnType<typeof getOrders>>) =>
      data.payload.map(safeOrderFromAPI).filter((o): o is NonNullable<typeof o> => o !== null),
    []
  )

  return useQuery({
    queryKey: queryKeys.orders(filters, asOf, opId, walletId),
    queryFn: () => getOrders(filters?.symbol, filters?.limit, filters?.offset),
    select: selectOrders,
    enabled: isAuthenticated && hasPermission(Permission.READ_ORDERS),
    refetchInterval: query =>
      asOf || isForbiddenError(query.state.error) ? false : ORDERS_FALLBACK_POLL_MS,
    throwOnError: false,
  })
}

/**
 * Orders that ended before a venue took them. The list shows the state of this
 * moment only, so it stays off while the user looks at an earlier time.
 */
export const useUnplacedOrders = () => {
  const { isAuthenticated } = useAuth()
  const asOf = useAppStore(s => s.asOf)
  const opId = useAppStore(s => s.currentOperatorPublicId)
  const walletId = useAppStore(s => s.currentWalletPublicId)

  return useQuery({
    queryKey: queryKeys.unplacedOrders(opId, walletId),
    queryFn: getUnplacedOrders,
    select: data => data.payload,
    enabled: isAuthenticated && !asOf,
    refetchInterval: 30_000,
    throwOnError: false,
  })
}

/**
 * Read-only rounds of the futures loop. Like the unplaced orders they show the state of
 * this moment only, so the read stays off while the user looks at an earlier time.
 */
export const useFuturesKeeperRounds = () => {
  const { isAuthenticated } = useAuth()
  const asOf = useAppStore(s => s.asOf)
  const opId = useAppStore(s => s.currentOperatorPublicId)
  const walletId = useAppStore(s => s.currentWalletPublicId)

  return useQuery({
    queryKey: queryKeys.futuresKeeperRounds(opId, walletId),
    queryFn: getFuturesKeeperRounds,
    select: data => data.payload,
    enabled: isAuthenticated && !asOf,
    refetchInterval: 30_000,
    throwOnError: false,
  })
}

/** Proposals of the user's own assistants. Only who may create orders can decide them. */
export const useOrderProposals = () => {
  const { isAuthenticated, hasPermission } = useAuth()
  const asOf = useAppStore(s => s.asOf)

  return useQuery({
    queryKey: queryKeys.orderProposals,
    queryFn: getOrderProposals,
    select: data => data.payload,
    enabled: isAuthenticated && !asOf && hasPermission(Permission.CREATE_ORDERS),
    refetchInterval: 15_000,
    throwOnError: false,
  })
}

export const useDecideOrderProposal = () => {
  const queryClient = useQueryClient()

  return useMutation<
    OrderProposalResponse,
    Error,
    { publicId: string; decision: 'confirm' | 'reject' }
  >({
    mutationFn: ({ publicId, decision }) => decideOrderProposal(publicId, decision),
    retry: false,
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.orderProposals })
      void queryClient.invalidateQueries({ queryKey: queryKeys.ordersAll })
    },
  })
}

export const useExecutions = (filters?: { limit?: number }) => {
  const { isAuthenticated, hasPermission } = useAuth()
  const asOf = useAppStore(s => s.asOf)
  const opId = useAppStore(s => s.currentOperatorPublicId)
  const walletId = useAppStore(s => s.currentWalletPublicId)
  const selectExecutions = useCallback(
    (data: Awaited<ReturnType<typeof getExecutions>>) =>
      data.payload.map(safeExecutionFromAPI).filter((e): e is NonNullable<typeof e> => e !== null),
    []
  )

  return useQuery({
    queryKey: queryKeys.executions(filters, asOf, opId, walletId),
    queryFn: () => getExecutions(filters?.limit),
    select: selectExecutions,
    enabled: isAuthenticated && hasPermission(Permission.READ_ORDERS),
    refetchInterval: query =>
      asOf || isForbiddenError(query.state.error) ? false : ORDERS_FALLBACK_POLL_MS,
    throwOnError: false,
  })
}

export const useCreateOrder = () => {
  const queryClient = useQueryClient()

  return useMutation<ExecutionPlanResponse, Error, Record<string, unknown>>({
    mutationFn: body => createOrder(body),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.ordersAll })
      void queryClient.invalidateQueries({ queryKey: queryKeys.positionsAll })
    },
  })
}

export const useCancelOrder = () => {
  const queryClient = useQueryClient()

  return useMutation<ExecutionPlanResponse, Error, string>({
    mutationFn: clientOrderId => cancelOrder(clientOrderId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.ordersAll })
    },
  })
}

export const useOrdersGrouped = (filters?: {
  symbol?: string
  limit?: number
  offset?: number
}) => {
  const { data: orders, ...rest } = useOrders(filters)
  const groupedData = React.useMemo(() => {
    if (!orders) return null

    const grouped = createEmptyOrderGroups()

    for (const order of orders) {
      const status = order.status.toLowerCase()

      if (isOrderGroupStatus(status)) {
        grouped[status].push(order)
      }
    }

    return grouped
  }, [orders])

  return {
    data: groupedData,
    orders,
    ...rest,
  }
}
