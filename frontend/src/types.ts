export type IncidentOutcome = 'resolved' | 'unresolved' | 'monitoring'
export type ActionOutcome = 'successful' | 'unsuccessful' | 'unknown'
export type IncidentSeverity = 'critical' | 'high' | 'medium' | 'low' | 'unknown'

export interface ResolutionStep {
  action: string
  outcome: ActionOutcome
}

export interface Incident {
  incident_id: string
  title: string
  service: string
  related_services: string[]
  symptoms: string
  suspected_cause: string | null
  confirmed_root_cause: string | null
  deployment_changes: string[]
  resolution: string | null
  resolution_steps: ResolutionStep[]
  outcome: IncidentOutcome
  occurred_at: string
}

export interface IncidentPage {
  items: Incident[]
  total: number
  limit: number
  offset: number
}

export interface HealthStatus {
  status: string
  service: string
  hindsight_configured: boolean
  hindsight_connection: 'not_checked' | string
  groq_configured?: boolean
}

export interface IntegrationCheck {
  hindsight: { status: 'connected' | 'not_configured' | 'error' | 'unavailable'; detail: string }
  groq: { status: 'connected' | 'not_configured' | 'error' | 'unavailable'; detail: string; model: string }
}

export interface SimilarIncident extends Incident {
  rank: number
  match_reasons: string[]
}

export interface RootCauseHypothesis {
  rank: number
  cause: string
  confidence: 'low' | 'medium' | 'high'
  status: 'unverified'
  rationale: string | null
  supporting_incident_ids: string[]
}

export interface MemoryEvidence {
  memory_type: string
  text: string
  incident_id: string | null
  service: string | null
  outcome: string | null
  occurred_at: string | null
}

export interface RecoveryActionEvidence {
  incident_id: string
  service: string
  action: string
  outcome: 'successful' | 'unsuccessful'
}

export interface IntelligenceReport {
  analysis_type: 'incident' | 'what-if'
  service: string
  scenario: string | null
  similar_incidents: SimilarIncident[]
  recurring_patterns: string[]
  root_cause_hypotheses: RootCauseHypothesis[]
  recommended_investigation_steps: string[]
  successful_recovery_actions: RecoveryActionEvidence[]
  unsuccessful_recovery_actions: RecoveryActionEvidence[]
  missing_evidence: string[]
  retrieved_memories: MemoryEvidence[]
  note: string
  investigation_id?: string | null
  persistence_status?: 'saved' | 'failed' | 'not_applicable'
  persistence_error?: string | null
  deployment_correlations?: DeploymentCorrelation[]
}

export interface IncidentContext {
  incident_id?: string | null
  title?: string | null
  severity: IncidentSeverity
  service: string
  related_services: string[]
  symptoms: string
  occurred_at: string
  suspected_cause?: string | null
  confirmed_root_cause?: string | null
  deployment_changes: string[]
}

export interface InvestigationRecord {
  investigation_id: string
  client_request_id: string | null
  incident_id: string | null
  severity: IncidentSeverity
  status: 'completed'
  is_demo: boolean
  incident_context: IncidentContext | null
  report: IntelligenceReport
  outcomes: ReviewedOutcome[]
  created_at: string
}

export interface InvestigationPage {
  items: InvestigationRecord[]
  total: number
  limit: number
  offset: number
}

export interface OutcomePage {
  items: ReviewedOutcome[]
  total: number
  limit: number
  offset: number
}

export interface DeploymentEvent {
  deployment_id: string
  service: string
  environment: string
  version: string
  occurred_at: string
  status: 'succeeded' | 'failed' | 'rolled_back' | 'in_progress'
  commit_id: string | null
  description: string | null
  metadata: Record<string, unknown>
  is_demo: boolean
  created_at: string
}

export interface DeploymentCorrelation {
  deployment: DeploymentEvent
  incident_occurred_at: string
  minutes_before_incident: number
  correlation_type: 'same_service' | 'related_service'
  explanation: string
  window_hours: number
}

export interface ReviewedOutcome {
  outcome_id: string
  incident_id: string
  investigation_id: string | null
  reviewed_root_cause: string
  resolution_action: string
  outcome: 'successful' | 'unsuccessful'
  notes: string | null
  created_at: string
  hindsight_retention_status: 'pending' | 'retained' | 'failed'
}
