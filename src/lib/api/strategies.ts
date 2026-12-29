import { apiClient } from '../apiClient'
import { validateResponse } from '../schemas/api'
import {
  StrategyListResponseSchema,
  StrategyVisibilityResponseSchema,
} from '../schemas/api.generated.zod'
import type {
  StrategyListResponse,
  StrategyVisibilityBody,
  StrategyVisibilityResponse,
} from '../../types/api'

export const STRATEGIES_SHOW_BUILTIN_SETTING_KEY = 'strategies_show_builtin'

export async function getStrategies(includeHidden = false): Promise<StrategyListResponse> {
  const query = includeHidden ? '?include_hidden=true' : ''
  const data = await apiClient.getJSON(`/api/strategies${query}`)

  return validateResponse(data, StrategyListResponseSchema, '/strategies')
}

export async function getStrategyVisibility(): Promise<StrategyVisibilityResponse> {
  const data = await apiClient.getJSON('/api/strategies/visibility')

  return validateResponse(data, StrategyVisibilityResponseSchema, '/strategies/visibility')
}

export async function setStrategyVisibility(
  body: StrategyVisibilityBody
): Promise<StrategyVisibilityResponse> {
  const data = await apiClient.postJSON('/api/strategies/visibility', body)

  return validateResponse(data, StrategyVisibilityResponseSchema, '/strategies/visibility')
}
