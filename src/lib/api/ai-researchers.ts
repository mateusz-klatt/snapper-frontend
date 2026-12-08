import { apiClient } from '../apiClient'
import { validateResponse } from '../schemas/api'
import {
  ResearcherCreatedResponseSchema,
  ResearcherListResponseSchema,
  ResearcherResponseSchema,
} from '../schemas/api.generated.zod'
import type {
  ResearcherCreateBody,
  ResearcherCreatedResponse,
  ResearcherListResponse,
  ResearcherResponse,
} from '../../types/api'

export async function listAiResearchers(): Promise<ResearcherListResponse> {
  const data = await apiClient.getJSON('/api/ai-researchers')

  return validateResponse(data, ResearcherListResponseSchema, '/ai-researchers')
}

export async function getAiResearcher(publicId: string): Promise<ResearcherResponse> {
  const data = await apiClient.getJSON(`/api/ai-researchers/${encodeURIComponent(publicId)}`)

  return validateResponse(data, ResearcherResponseSchema, '/ai-researchers/{id}')
}

export async function createAiResearcher(
  body: ResearcherCreateBody
): Promise<ResearcherCreatedResponse> {
  const data = await apiClient.postJSON('/api/ai-researchers', body)

  return validateResponse(data, ResearcherCreatedResponseSchema, '/ai-researchers')
}

export async function deactivateAiResearcher(publicId: string): Promise<ResearcherResponse> {
  const data = await apiClient.postJSON(
    `/api/ai-researchers/${encodeURIComponent(publicId)}/deactivate`
  )

  return validateResponse(data, ResearcherResponseSchema, '/ai-researchers/{id}/deactivate')
}
