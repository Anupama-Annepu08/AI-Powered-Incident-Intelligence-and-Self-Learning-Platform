import type { Incident, IntelligenceReport, ReviewedOutcome } from './types'

export type DemoSeverity = 'Critical' | 'High' | 'Medium'

export interface DemoScenario {
  incident: Incident
  severity: DemoSeverity
  description: string
  historicalContext: string
  investigationFocus: string[]
  plausibleRootCause: string
  recommendedRemediation: string
}

export const DEMO_SCENARIOS: DemoScenario[] = [
  {
    incident: {
      incident_id: 'DEMO-PAY-1042',
      title: 'Payment API latency spike during checkout peak',
      service: 'payments-api',
      related_services: ['checkout', 'postgres-primary', 'fraud-engine'],
      symptoms:
        'Payment requests exceed the 3-second gateway timeout. P95 latency rises above 2.4 seconds, database pool wait time climbs, and checkout retries increase during peak traffic.',
      suspected_cause:
        'Connection pressure and retry amplification may be contributing to payment latency.',
      confirmed_root_cause: null,
      deployment_changes: [
        'Checkout retry policy changed earlier in the day',
        'Payment connection pool limit unchanged',
      ],
      resolution: null,
      resolution_steps: [],
      outcome: 'unresolved',
      occurred_at: '2026-12-19T07:42:00Z',
    },
    severity: 'Critical',
    description:
      'A checkout traffic surge coincides with slower payment authorization and rising retries.',
    historicalContext:
      'The seeded database and inventory scenarios also reference postgres-primary and checkout.',
    investigationFocus: [
      'Compare pool wait time with active connections and configured limits.',
      'Correlate checkout retry volume with payment latency by minute.',
      'Check whether fraud-engine calls add time to the authorization path.',
    ],
    plausibleRootCause:
      'A connection pool operating near capacity may be amplified by elevated checkout retries.',
    recommendedRemediation:
      'Validate pool saturation first; if confirmed, tune capacity and apply bounded retry backoff.',
  },
  {
    incident: {
      incident_id: 'DEMO-DB-0381',
      title: 'Database connection pool exhaustion stalls transactions',
      service: 'postgres-primary',
      related_services: ['payments-api', 'checkout', 'inventory-api'],
      symptoms:
        'New database sessions wait for a connection while payment and inventory requests time out. Active sessions remain at the configured ceiling and queue depth grows.',
      suspected_cause:
        'The application connection budget may be lower than concurrent worker demand.',
      confirmed_root_cause:
        'The combined worker connection budget exceeded the database connection limit during the traffic peak.',
      deployment_changes: ['Worker concurrency increased without adjusting the connection budget'],
      resolution:
        'Reduced worker concurrency and recalculated per-service pool limits against the database connection budget.',
      resolution_steps: [
        {
          action: 'Compare aggregate pool limits with the database connection ceiling',
          outcome: 'successful',
        },
        {
          action: 'Increase every service pool without checking the shared limit',
          outcome: 'unsuccessful',
        },
      ],
      outcome: 'resolved',
      occurred_at: '2026-12-18T16:18:00Z',
    },
    severity: 'Critical',
    description:
      'Several dependent services stop acquiring database connections during a sustained peak.',
    historicalContext:
      'This seeded record is shared context for the payment and inventory scenarios through postgres-primary.',
    investigationFocus: [
      'Inspect active, idle, waiting, and rejected database connections.',
      'Calculate the combined pool ceiling across all application replicas.',
      'Compare worker concurrency and pool changes with the onset time.',
    ],
    plausibleRootCause:
      'The aggregate connection budget across replicas may exceed the database limit.',
    recommendedRemediation:
      'Reconcile per-service pool sizes and worker concurrency with the shared database connection ceiling.',
  },
  {
    incident: {
      incident_id: 'DEMO-AUTH-2206',
      title: 'Authentication service outage follows signing-key rotation',
      service: 'identity-service',
      related_services: ['edge-gateway', 'session-store', 'customer-portal'],
      symptoms:
        'Sign-in requests return intermittent 401 responses after a signing-key rotation. Existing sessions remain valid and failures cluster on a subset of gateway instances.',
      suspected_cause:
        'One or more gateway instances may be serving a stale signing-key set.',
      confirmed_root_cause:
        'A gateway instance did not reload the active signing-key set after rotation.',
      deployment_changes: [
        'Signing key rotated',
        'Gateway rollout completed while one instance remained on the prior key version',
      ],
      resolution:
        'Refreshed the stale key cache and added a key-version readiness check to the gateway.',
      resolution_steps: [
        {
          action: 'Compare active signing-key versions across gateway instances',
          outcome: 'successful',
        },
        {
          action: 'Restart every identity service instance without checking key versions',
          outcome: 'unsuccessful',
        },
        {
          action: 'Refresh the stale gateway cache and verify key-version readiness',
          outcome: 'successful',
        },
      ],
      outcome: 'resolved',
      occurred_at: '2026-12-17T11:06:00Z',
    },
    severity: 'High',
    description:
      'A signing-key rotation is followed by a partial login outage affecting requests routed through a subset of gateways.',
    historicalContext:
      'The seeded memory-leak scenario also touches edge-gateway, providing a separate rollout comparison.',
    investigationFocus: [
      'Compare signing-key versions and cache age across gateway instances.',
      'Correlate 401 responses with the gateway instance and key-rotation time.',
      'Verify key refresh and readiness behavior before changing user sessions.',
    ],
    plausibleRootCause:
      'A stale signing-key cache on one gateway may reject tokens signed with the active key.',
    recommendedRemediation:
      'Refresh only stale key caches after verification and add a key-version readiness check.',
  },
  {
    incident: {
      incident_id: 'DEMO-MEM-0714',
      title: 'Memory leak reported after application deployment',
      service: 'profile-worker',
      related_services: ['edge-gateway', 'redis-cache', 'kubernetes-node'],
      symptoms:
        'Profile-worker memory grows steadily after the latest deployment. Container restarts increase under load while request volume and cache hit rate remain near baseline.',
      suspected_cause:
        'A new request path may retain response buffers or objects beyond their expected lifetime.',
      confirmed_root_cause: null,
      deployment_changes: ['Profile-worker release 2026.12.17 deployed to all replicas'],
      resolution: null,
      resolution_steps: [],
      outcome: 'monitoring',
      occurred_at: '2026-12-16T19:31:00Z',
    },
    severity: 'High',
    description:
      'Worker memory climbs after a release, eventually triggering container restarts and request retries.',
    historicalContext:
      'The seeded authentication scenario also includes edge-gateway; compare rollout timing, not presumed causation.',
    investigationFocus: [
      'Compare heap and resident-memory profiles before and after the release.',
      'Check memory growth per request and per worker over a fixed interval.',
      'Compare restart and cache behavior across old and new replicas.',
    ],
    plausibleRootCause:
      'A newly introduced object-retention path may increase memory use under sustained request load.',
    recommendedRemediation:
      'Capture a bounded heap profile, isolate the retaining path, then validate a targeted fix against the previous release.',
  },
  {
    incident: {
      incident_id: 'DEMO-INV-0318',
      title: 'Inventory API cascading failure under worker retries',
      service: 'inventory-api',
      related_services: ['warehouse-workers', 'postgres-primary', 'event-bus', 'checkout'],
      symptoms:
        'Inventory update latency and event-bus age rise together. Checkout begins timing out while warehouse workers retry requests to the inventory API.',
      suspected_cause:
        'Retry amplification may be spreading pressure from inventory workers to shared database and checkout dependencies.',
      confirmed_root_cause: null,
      deployment_changes: ['Warehouse worker concurrency increased from 8 to 24'],
      resolution: null,
      resolution_steps: [
        {
          action: 'Compare queue age, retry rate, and worker concurrency by service',
          outcome: 'unknown',
        },
      ],
      outcome: 'monitoring',
      occurred_at: '2026-12-15T13:54:00Z',
    },
    severity: 'High',
    description:
      'Inventory retries increase pressure on shared dependencies while checkout and event processing degrade.',
    historicalContext:
      'The payment and database scenarios also name checkout and postgres-primary as affected dependencies.',
    investigationFocus: [
      'Trace request and retry rates across inventory, checkout, and warehouse workers.',
      'Compare event-bus age with database connection wait time.',
      'Check whether worker concurrency changed near the start of the slowdown.',
    ],
    plausibleRootCause:
      'Increased worker concurrency and retries may be amplifying a downstream capacity constraint.',
    recommendedRemediation:
      'Bound retries and concurrency only after identifying the saturated dependency; verify queue recovery afterward.',
  },
]

export const DEMO_INCIDENTS: Incident[] = DEMO_SCENARIOS.map(
  ({ incident }) => incident,
)

export function getDemoScenario(incidentId: string | undefined) {
  return DEMO_SCENARIOS.find(
    (scenario) => scenario.incident.incident_id === incidentId,
  )
}

export const DEMO_OUTCOMES: ReviewedOutcome[] = [
  {
    outcome_id: 'DEMO-REVIEW-001',
    incident_id: 'DEMO-DB-0381',
    investigation_id: null,
    reviewed_root_cause:
      'The aggregate worker connection budget exceeded the database limit.',
    resolution_action:
      'Reduced worker concurrency and recalculated service pool limits.',
    outcome: 'successful',
    notes: 'Seeded review fixture. This is not a live operational record.',
    created_at: '2026-12-18T18:05:00Z',
    hindsight_retention_status: 'retained',
  },
  {
    outcome_id: 'DEMO-REVIEW-002',
    incident_id: 'DEMO-AUTH-2206',
    investigation_id: null,
    reviewed_root_cause:
      'One gateway instance retained a stale signing-key cache.',
    resolution_action:
      'Refreshed the stale cache and added key-version readiness validation.',
    outcome: 'successful',
    notes: 'Seeded review fixture. This is not a live operational record.',
    created_at: '2026-12-17T12:10:00Z',
    hindsight_retention_status: 'retained',
  },
]

export function makeDemoReport(
  service: string,
  scenarioText: string,
  type: 'incident' | 'what-if',
  incidentId?: string,
): IntelligenceReport {
  const selectedScenario =
    getDemoScenario(incidentId) ??
    DEMO_SCENARIOS.find(
      (item) => item.incident.service.toLowerCase() === service.toLowerCase(),
    )
  const source = selectedScenario?.incident
  const sourceServices = new Set(
    source ? [source.service, ...source.related_services] : [],
  )
  const similarIncidents = source
    ? DEMO_INCIDENTS.filter((incident) => incident.incident_id !== source.incident_id)
        .map((incident) => ({
          incident,
          sharedServices: [incident.service, ...incident.related_services].filter(
            (dependency) => sourceServices.has(dependency),
          ),
        }))
        .filter(({ sharedServices }) => sharedServices.length > 0)
        .map(({ incident, sharedServices }, index) => ({
          ...incident,
          rank: index + 1,
          match_reasons: [
            `Shared recorded service or dependency: ${sharedServices.join(', ')}`,
          ],
        }))
    : []
  const actionEvidence = similarIncidents.flatMap((incident) =>
    incident.resolution_steps
      .filter(
        (step): step is typeof step & { outcome: 'successful' | 'unsuccessful' } =>
          step.outcome === 'successful' || step.outcome === 'unsuccessful',
      )
      .map((step) => ({
        incident_id: incident.incident_id,
        service: incident.service,
        action: step.action,
        outcome: step.outcome,
      })),
  )
  const retrievedMemories = similarIncidents.map((incident) => ({
    memory_type: 'seeded-demo-incident',
    text: incident.symptoms,
    incident_id: incident.incident_id,
    service: incident.service,
    outcome: incident.outcome,
    occurred_at: incident.occurred_at,
  }))

  return {
    analysis_type: type,
    service,
    scenario: type === 'what-if' ? scenarioText : null,
    similar_incidents: similarIncidents,
    recurring_patterns: [],
    root_cause_hypotheses: [],
    recommended_investigation_steps:
      selectedScenario?.investigationFocus ?? [],
    successful_recovery_actions: actionEvidence.filter(
      (item) => item.outcome === 'successful',
    ),
    unsuccessful_recovery_actions: actionEvidence.filter(
      (item) => item.outcome === 'unsuccessful',
    ),
    missing_evidence: source
      ? [
          'Current incident telemetry and request-level traces',
          'A verified timeline of relevant configuration or deployment changes',
        ]
      : [],
    retrieved_memories: retrievedMemories,
    note:
      'Local seeded scenario walkthrough only. This response is assembled from frontend fixtures using shared recorded service names; no Hindsight retrieval, Groq reasoning, or model-generated diagnosis occurred.',
  }
}
