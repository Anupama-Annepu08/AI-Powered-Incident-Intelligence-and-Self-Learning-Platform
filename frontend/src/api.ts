import type {
  HealthStatus,
  IntegrationCheck,
  Incident,
  IncidentPage,
  IncidentContext,
  IntelligenceReport,
  InvestigationPage,
  InvestigationRecord,
  DeploymentCorrelation,
  DeploymentEvent,
  ReviewedOutcome,
  OutcomePage,
} from './types'

const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL ?? 'http://127.0.0.1:8000'
).replace(/\/+$/, '')

export class ApiError extends Error {
  readonly status?: number

  constructor(
    message: string,
    status?: number,
  ) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...init,
      headers: {
        Accept: 'application/json',
        ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
        ...init?.headers,
      },
    })
  } catch {
    throw new ApiError(
      `Could not reach the ECHO API at ${API_BASE_URL}. Check that the backend is running and the URL is correct.`,
    )
  }

  const payload: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const detail = extractDetail(payload)
    if (response.status === 422) {
      throw new ApiError(`Please check the request fields. ${detail}`, 422)
    }
    if (response.status === 502) {
      throw new ApiError(
        `The backend could not complete the Hindsight/Groq operation. ${detail}`,
        502,
      )
    }
    throw new ApiError(
      detail || `The API returned HTTP ${response.status}.`,
      response.status,
    )
  }
  return payload as T
}

function extractDetail(payload: unknown): string {
  if (!isRecord(payload) || !('detail' in payload)) {
    return ''
  }
  const detail = payload.detail
  if (typeof detail === 'string') return detail
  if (Array.isArray(detail)) {
    return detail
      .map((item) => {
        if (!isRecord(item)) return String(item)
        const path = Array.isArray(item.loc) ? item.loc.slice(1).join('.') : ''
        return [path, typeof item.msg === 'string' ? item.msg : 'Invalid value']
          .filter(Boolean)
          .join(': ')
      })
      .join(' · ')
  }
  return ''
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export const api = {
  health: () => request<HealthStatus>('/health'),
  checkIntegrations: () => request<IntegrationCheck>('/health/integrations'),
  listIncidents: (query = '') => {
    const params = new URLSearchParams({ limit: '100', offset: '0' })
    if (query.trim()) params.set('query', query.trim())
    return request<IncidentPage>(`/incidents?${params.toString()}`)
  },
  getIncident: (id: string) =>
    request<Incident>(`/incidents/${encodeURIComponent(id)}`),
  createIncident: (incident: Omit<Incident, 'resolution' | 'resolution_steps' | 'occurred_at'> & Partial<Pick<Incident, 'resolution' | 'resolution_steps' | 'occurred_at'>>) =>
    request<Incident>('/incidents', {
      method: 'POST',
      body: JSON.stringify({
        ...incident,
        resolution_steps: incident.resolution_steps ?? [],
        occurred_at: incident.occurred_at ?? new Date().toISOString(),
      }),
    }),
  analyze: (body: {
    service: string
    symptoms: string
    related_services: string[]
    deployment_changes: string[]
    incident_context?: IncidentContext
    is_demo?: boolean
  }, idempotencyKey?: string) =>
    request<IntelligenceReport>('/analyze', {
      method: 'POST',
      body: JSON.stringify(body),
      headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
    }),
  whatIf: (body: {
    service: string
    scenario: string
    related_services: string[]
    deployment_changes: string[]
  }) =>
    request<IntelligenceReport>('/what-if', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  recordOutcome: (
    incidentId: string,
    body: {
      reviewed_root_cause: string
      resolution_action: string
      outcome: 'successful' | 'unsuccessful'
      notes?: string
      investigation_id?: string
    },
    idempotencyKey?: string,
  ) =>
    request<ReviewedOutcome>(
      `/incidents/${encodeURIComponent(incidentId)}/outcomes`,
      {
        method: 'POST',
        body: JSON.stringify(body),
        headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
      },
    ),
  listInvestigations: (filters: {
    query?: string
    service?: string
    severity?: string
    status?: string
    since?: string
    until?: string
    limit?: number
    offset?: number
  } = {}) => {
    const params = new URLSearchParams()
    for (const [key, value] of Object.entries(filters)) {
      if (value !== undefined && value !== '') params.set(key, String(value))
    }
    return request<InvestigationPage>(`/investigations?${params.toString()}`)
  },
  getInvestigation: (id: string) =>
    request<InvestigationRecord>(`/investigations/${encodeURIComponent(id)}`),
  createInvestigation: (
    body: {
      investigation_id?: string
      incident_context: IncidentContext
      report: IntelligenceReport
      is_demo: boolean
    },
    idempotencyKey: string,
  ) =>
    request<InvestigationRecord>('/investigations', {
      method: 'POST',
      body: JSON.stringify(body),
      headers: { 'Idempotency-Key': idempotencyKey },
    }),
  listIncidentInvestigations: (id: string) =>
    request<InvestigationPage>(
      `/incidents/${encodeURIComponent(id)}/investigations`,
    ),
  listDeployments: (filters: {
    service?: string
    environment?: string
    since?: string
    until?: string
    limit?: number
    offset?: number
  } = {}) => {
    const params = new URLSearchParams()
    for (const [key, value] of Object.entries(filters)) {
      if (value !== undefined && value !== '') params.set(key, String(value))
    }
    return request<{ items: DeploymentEvent[]; total: number; limit: number; offset: number }>(
      `/deployments?${params.toString()}`,
    )
  },
  createDeployment: (body: Omit<DeploymentEvent, 'deployment_id' | 'created_at'>, idempotencyKey: string) =>
    request<DeploymentEvent>('/deployments', {
      method: 'POST',
      body: JSON.stringify(body),
      headers: { 'Idempotency-Key': idempotencyKey },
    }),
  getDeployment: (id: string) =>
    request<DeploymentEvent>(`/deployments/${encodeURIComponent(id)}`),
  incidentDeploymentCorrelations: (id: string) =>
    request<DeploymentCorrelation[]>(
      `/incidents/${encodeURIComponent(id)}/deployment-correlations`,
    ),
  listOutcomes: (filters: {
    incident_id?: string
    investigation_id?: string
    limit?: number
    offset?: number
  } = {}) => {
    const params = new URLSearchParams()
    for (const [key, value] of Object.entries(filters)) {
      if (value !== undefined && value !== '') params.set(key, String(value))
    }
    return request<OutcomePage>(`/outcomes?${params.toString()}`)
  },
}

export { API_BASE_URL }
