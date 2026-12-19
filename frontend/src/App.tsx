import {
  Activity,
  AlertCircle,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Check,
  CheckCircle2,
  CircleHelp,
  Clock3,
  Database,
  FilePlus2,
  Filter,
  FlaskConical,
  GitBranch,
  History,
  Layers3,
  LoaderCircle,
  Menu,
  Network,
  Plus,
  RefreshCw,
  Rocket,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  X,
  type LucideIcon,
} from 'lucide-react'
import {
  BrowserRouter,
  Link,
  Navigate,
  NavLink,
  Outlet,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useOutletContext,
  useParams,
} from 'react-router-dom'
import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react'
import { API_BASE_URL, ApiError, api } from './api'
import { EchoHeroVisual, EchoMark } from './Brand'
import {
  DEMO_SCENARIOS,
  getDemoScenario,
  makeDemoReport,
  type DemoScenario,
} from './demo'
import { useWorkspace, WorkspaceProvider } from './state'
import type {
  DeploymentEvent,
  HealthStatus,
  IntegrationCheck,
  Incident,
  IncidentContext,
  IncidentPage,
  IntelligenceReport,
  InvestigationRecord,
  ReviewedOutcome,
} from './types'
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import './App.css'

const ServiceIncidentChart = lazy(() => import('./ServiceIncidentChart'))
const CHART_REFERENCE_TIME = Date.now()

type NavItem = {
  label: string
  to: string
  icon: LucideIcon
  end?: boolean
}

type ShellContext = {
  health: HealthStatus | null
  healthError: string
}

const navigation: NavItem[] = [
  { label: 'Overview', to: '/', icon: Activity, end: true },
  { label: 'Incident explorer', to: '/incidents', icon: Search },
  { label: 'Investigation', to: '/investigate', icon: ShieldCheck },
  { label: 'Knowledge graph', to: '/memory', icon: Network },
  { label: 'What-if analysis', to: '/what-if', icon: FlaskConical },
  { label: 'Deployments', to: '/deployments', icon: Rocket },
  { label: 'Outcome review', to: '/outcomes', icon: FilePlus2 },
  { label: 'Investigation history', to: '/history', icon: History },
]

const pageTitles: Record<string, { title: string; subtitle: string }> = {
  '/': { title: 'Incident intelligence', subtitle: 'A clearer view of operational history, evidence, and what to investigate next.' },
  '/incidents': { title: 'Incident explorer', subtitle: 'Search structured incident records and inspect their evidence.' },
  '/investigate': { title: 'Investigation workspace', subtitle: 'Connect the current signal to relevant historical evidence.' },
  '/memory': { title: 'Knowledge graph', subtitle: 'Explore relationships returned by the latest analysis.' },
  '/what-if': { title: 'What-if analysis', subtitle: 'Explore a change scenario without recording it as an incident.' },
  '/deployments': { title: 'Deployment events', subtitle: 'Record releases and inspect time-bounded incident correlations.' },
  '/outcomes': { title: 'Outcome review', subtitle: 'Record an engineer-reviewed cause and action.' },
  '/history': { title: 'Investigation history', subtitle: 'Reopen persisted evidence reports and recorded outcomes.' },
}

function App() {
  return (
    <WorkspaceProvider>
      <BrowserRouter>
        <Routes>
          <Route element={<AppShell />}>
            <Route index element={<CommandCenter />} />
            <Route path="incidents" element={<IncidentExplorer />} />
            <Route path="investigate" element={<InvestigationWorkspace />} />
            <Route path="memory" element={<OrganizationalMemory />} />
            <Route path="what-if" element={<WhatIfLab />} />
            <Route path="deployments" element={<DeploymentManager />} />
            <Route path="outcomes" element={<OutcomeReview />} />
            <Route path="history" element={<LearningHistory />} />
            <Route path="learning" element={<Navigate to="/history" replace />} />
            <Route path="investigations/:investigationId" element={<InvestigationDetail />} />
            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </WorkspaceProvider>
  )
}

function AppShell() {
  const { demoMode, setDemoMode } = useWorkspace()
  const location = useLocation()
  const page = pageTitles[location.pathname] ?? (
    location.pathname.startsWith('/investigations/')
      ? { title: 'Saved investigation', subtitle: 'Review the persisted analysis, evidence, and outcome history.' }
      : pageTitles['/']
  )
  const [health, setHealth] = useState<HealthStatus | null>(null)
  const [healthError, setHealthError] = useState('')
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const visibleHealth = demoMode ? null : health
  const visibleHealthError = demoMode ? '' : healthError

  const refreshHealth = useCallback(async () => {
    if (demoMode) return
    try {
      const current = await api.health()
      setHealth(current)
      setHealthError('')
    } catch (error) {
      setHealth(null)
      setHealthError(error instanceof Error ? error.message : 'API unavailable')
    }
  }, [demoMode])

  useEffect(() => {
    if (demoMode) return
    void refreshHealth()
    const timer = window.setInterval(() => void refreshHealth(), 30_000)
    return () => window.clearInterval(timer)
  }, [demoMode, refreshHealth])

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <Link to="/" className="brand-lockup" aria-label="ECHO command center">
          <span className="brand-mark"><EchoMark /></span>
          <span className="brand-copy">
            <strong>ECHO</strong>
            <small>INCIDENT INTELLIGENCE</small>
          </span>
        </Link>

        <div className="sidebar-section-label">WORKSPACE</div>
        <nav className="side-nav" aria-label="Primary navigation">
          {navigation.map(({ label, to, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              aria-label={label}
              title={label}
              className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}
            >
              <Icon size={18} strokeWidth={1.8} />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="sidebar-spacer" />
        <div className="sidebar-memory-note"><Database size={15}/><span>Incident memory workspace</span></div>
        <div className="sidebar-footer">
          <span>ECHO · INCIDENT INTELLIGENCE</span>
          <span>Evidence before action</span>
        </div>
      </aside>

      <main className="main-shell">
        <header className="topbar">
          <button
            className="mobile-menu icon-button"
            type="button"
            aria-label="Toggle navigation"
            onClick={() => setMobileNavOpen(!mobileNavOpen)}
          >
            {mobileNavOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
          <div className="breadcrumb">
            <EchoMark className="topbar-brand-mark" /><span>ECHO</span><span className="breadcrumb-slash">/</span><strong>{page.title}</strong>
          </div>
          <div className="topbar-actions">
            <div className={`api-status${demoMode ? ' demo' : healthError ? ' offline' : health ? ' online' : ''}`} role="status">
              <span className="status-led" />
              {demoMode ? 'Local demo' : healthError ? 'API unavailable' : health ? 'API connected' : 'Connecting'}
            </div>
            <button
              type="button"
              className={`demo-pill${demoMode ? ' enabled' : ''}`}
              aria-pressed={demoMode}
              onClick={() => setDemoMode(!demoMode)}
            >
              {demoMode ? 'Exit demo' : 'Demo scenarios'}
            </button>
          </div>
        </header>
        {mobileNavOpen && (
          <nav className="mobile-nav">
            {navigation.map(({ label, to, icon: Icon }) => (
              <NavLink key={to} to={to} onClick={() => setMobileNavOpen(false)}>
                <Icon size={16} />{label}
              </NavLink>
            ))}
          </nav>
        )}
        <div className="page-scroll">
          <div className="page-container">
            <div className={`page-heading${location.pathname === '/' ? ' page-heading-home' : ''}`}>
              <div>
                <div className="eyebrow">{demoMode ? 'SEEDED DEMO' : 'OPERATIONS WORKSPACE'}</div>
                <h1>{page.title}</h1>
                <p>{page.subtitle}</p>
              </div>

            </div>
            <Outlet context={{ health: visibleHealth, healthError: visibleHealthError }} />
            <footer className="page-footer">
              <span>ECHO · Evidence before action</span>
              <span>API base <code>{API_BASE_URL}</code></span>
            </footer>
          </div>
        </div>
      </main>
    </div>
  )
}

function Panel({
  children,
  className = '',
}: {
  children: ReactNode
  className?: string
}) {
  return <section className={`panel ${className}`}>{children}</section>
}

function EmptyState({
  icon: Icon = CircleHelp,
  title,
  children,
  action,
}: {
  icon?: LucideIcon
  title: string
  children: ReactNode
  action?: ReactNode
}) {
  return (
    <div className="empty-state">
      <div className="empty-icon"><Icon size={21} /></div>
      <strong>{title}</strong>
      <p>{children}</p>
      {action}
    </div>
  )
}

function InlineError({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="inline-error" role="alert">
      <AlertCircle size={17} />
      <span>{message}</span>
      {onRetry && <button type="button" className="text-button" onClick={onRetry}>Retry</button>}
    </div>
  )
}

function DemoOrApiIncidents({
  query = '',
}: {
  query?: string
} = {}): {
  incidents: Incident[]
  loading: boolean
  error: string
  total: number
  reload: () => void
} {
  const { demoMode, demoIncidents } = useWorkspace()
  const [result, setResult] = useState<IncidentPage | null>(null)
  const [loading, setLoading] = useState(!demoMode)
  const [error, setError] = useState('')
  const reload = useCallback(() => {
    if (demoMode) return
    setLoading(true)
    void api.listIncidents(query).then((page) => {
      setResult(page)
      setError('')
    }).catch((reason: unknown) => {
      setResult(null)
      setError(reason instanceof Error ? reason.message : 'Could not load incidents.')
    }).finally(() => setLoading(false))
  }, [demoMode, query])
  useEffect(() => {
    if (demoMode) return
    const timer = window.setTimeout(reload, 240)
    return () => window.clearTimeout(timer)
  }, [demoMode, query, reload])
  const demoFilteredIncidents = useMemo(() => demoIncidents.filter((incident) => {
        const needle = query.trim().toLowerCase()
        return !needle || `${incident.incident_id} ${incident.title} ${incident.service} ${incident.symptoms}`.toLowerCase().includes(needle)
      }), [demoIncidents, query])
  const incidents = demoMode
    ? demoFilteredIncidents
    : result?.items ?? []
  return {
    incidents,
    loading: demoMode ? false : loading,
    error: demoMode ? '' : error,
    total: demoMode ? incidents.length : result?.total ?? 0,
    reload,
  }
}

function CommandCenter() {
  const { demoMode } = useWorkspace()
  const { health, healthError } = useOutletContext<ShellContext>()
  const { incidents, loading, error, total: incidentTotal, reload } = DemoOrApiIncidents()
  const [recentInvestigations, setRecentInvestigations] = useState<InvestigationRecord[]>([])
  const [investigationsLoading, setInvestigationsLoading] = useState(true)
  const [investigationsError, setInvestigationsError] = useState('')

  const counts = useMemo(() => ({
    total: incidentTotal,
    resolved: incidents.filter((incident) => incident.outcome === 'resolved').length,
    active: incidents.filter((incident) => incident.outcome !== 'resolved').length,
    services: new Set(incidents.map((incident) => incident.service)).size,
  }), [incidents, incidentTotal])
  const serviceData = useMemo(() => {
    const grouped = new Map<string, number>()
    for (const incident of incidents) grouped.set(incident.service, (grouped.get(incident.service) ?? 0) + 1)
    return [...grouped.entries()].map(([service, count]) => ({ service, count }))
  }, [incidents])
  const chartData = serviceData
  const recent = [...incidents].sort((a, b) => b.occurred_at.localeCompare(a.occurred_at)).slice(0, 5)
  const loadRecentInvestigations = useCallback(() => {
    setInvestigationsLoading(true)
    void api.listInvestigations({ limit: 5 })
      .then((page) => {
        setRecentInvestigations(page.items)
        setInvestigationsError('')
      })
      .catch((reason: unknown) => {
        setInvestigationsError(reason instanceof Error ? reason.message : 'Could not load persisted investigation history.')
      })
      .finally(() => setInvestigationsLoading(false))
  }, [])
  useEffect(() => loadRecentInvestigations(), [loadRecentInvestigations])
  const [integrationCheck, setIntegrationCheck] = useState<IntegrationCheck | null>(null)
  const [checkingIntegrations, setCheckingIntegrations] = useState(false)
  const [integrationError, setIntegrationError] = useState('')
  const verifyIntegrations = async () => {
    setCheckingIntegrations(true)
    setIntegrationError('')
    try { setIntegrationCheck(await api.checkIntegrations()) }
    catch (reason) { setIntegrationError(reason instanceof Error ? reason.message : 'Integration check failed.') }
    finally { setCheckingIntegrations(false) }
  }

  return (
    <div className="stack-lg">
      <section className="dashboard-hero">
        <div className="dashboard-hero-copy">
          <span className="eyebrow">{demoMode ? 'SEEDED SCENARIO WORKSPACE' : 'INCIDENT INTELLIGENCE WORKSPACE'}</span>
          <h2>Where every incident<br /><em>becomes intelligence.</em></h2>
          <p>An intelligent investigation platform that learns from operational history, connects evidence, and helps teams resolve production incidents with confidence.</p>
          <div className="hero-actions">
            <Link className="button button-primary" to="/investigate">Start an investigation <ArrowRight size={16} /></Link>
            <Link className="button button-secondary" to="/incidents">Explore incidents</Link>
          </div>
          <div className="hero-footnote"><ShieldCheck size={15} />Evidence before action · No automated remediation</div>
        </div>
        <div className="hero-art" aria-hidden="true">
          <EchoHeroVisual className="echo-cityscape" />
          <div className="hero-art-caption"><span>PERSISTENT MEMORY</span><i /><span>CONNECTED INTELLIGENCE</span></div>
        </div>
      </section>
      <div className="metric-grid">
        <MetricCard label="Incident records" value={loading ? '…' : error ? '—' : counts.total} note={error ? 'API list unavailable' : demoMode ? 'Local fixture records' : 'Available from backend'} icon={Layers3} />
        <MetricCard label="Resolved" value={loading ? '…' : error ? '—' : counts.resolved} note="Among loaded records" icon={CheckCircle2} accent="sage" />
        <MetricCard label="Open / monitoring" value={loading ? '…' : error ? '—' : counts.active} note="Among loaded records" icon={Clock3} accent="amber" />
        <MetricCard label="Services affected" value={loading ? '…' : error ? '—' : counts.services} note="Distinct in loaded records" icon={GitBranch} accent="teal" />
      </div>

      {(error || healthError) && <InlineError message={error || healthError} onRetry={reload} />}

      <DemoScenarios />

      <div className="dashboard-grid">
        <Panel className="chart-panel">
          <div className="panel-heading">
            <div><h3>Incident distribution</h3><p>Counts by affected service</p></div>
          </div>
          {loading ? <LoadingLine label="Loading incident records…" /> : chartData.length ? (
            <Suspense fallback={<LoadingLine label="Loading chart…" />}>
              <ServiceIncidentChart data={chartData} />
            </Suspense>
          ) : <EmptyState icon={Activity} title={error ? 'Incident data unavailable' : 'No incidents to chart'}>{error ? 'Check the backend connection and retry.' : 'The chart will use returned incident records when they are available.'}</EmptyState>}
          {chartData.length > 0 && <div className="panel-footnote"><span className="chart-key" />Incident records per service · backend response</div>}
        </Panel>

        <Panel className="health-panel">
          <div className="panel-heading">
            <div><h3>System connections</h3><p>Backend status and live provider verification</p></div>
          </div>
          <div className="connection-row">
            <div className="connection-icon"><Activity size={17} /></div>
            <div><strong>FastAPI service</strong><span>{demoMode ? 'No request required in demo preview' : healthError || (health ? 'Health endpoint responded' : 'Checking…')}</span></div>
          </div>
          <div className="connection-row">
            <div className="connection-icon sage"><Database size={17} /></div>
            <div><strong>Hindsight Cloud</strong><span>{demoMode ? 'Fixture data is not Hindsight memory' : integrationCheck?.hindsight.detail || (health?.hindsight_configured ? 'Configured · run live verification' : 'Credentials not configured')}</span></div>
          </div>
          <div className="connection-row">
            <div className="connection-icon teal"><Sparkles size={17} /></div>
            <div><strong>Groq reasoning</strong><span>{demoMode ? 'Paused in local preview' : integrationCheck?.groq.detail || (health?.groq_configured ? `Configured · ${integrationCheck?.groq.model || 'live verification pending'}` : 'GROQ_API_KEY is not configured')}</span></div>
          </div>
          {!demoMode && <div className="connection-actions"><button type="button" className="button button-secondary" onClick={() => void verifyIntegrations()} disabled={checkingIntegrations}>{checkingIntegrations ? <><LoaderCircle className="spin" size={15}/> Verifying…</> : <><RefreshCw size={15}/> Verify Hindsight + Groq</>}</button>{integrationError && <span className="connection-error">{integrationError}</span>}</div>}
        </Panel>
      </div>

      <div className="dashboard-grid lower">
        <Panel>
          <div className="panel-heading">
            <div><h3>Recent incidents</h3><p>Most recent records returned by the backend</p></div>
            <Link to="/incidents" className="quiet-link">View explorer <ArrowRight size={14} /></Link>
          </div>
          {loading ? <LoadingLine label="Loading recent incidents…" /> : recent.length ? (
            <div className="incident-table-wrap">
              <table className="incident-table">
                <thead><tr><th>INCIDENT</th><th>SERVICE</th><th>STATE</th><th>OCCURRED</th></tr></thead>
                <tbody>
                  {recent.map((incident) => (
                    <tr key={incident.incident_id}>
                      <td><Link to={`/incidents?selected=${encodeURIComponent(incident.incident_id)}`}><strong>{incident.title}</strong><span>{incident.incident_id}</span></Link></td>
                      <td>{incident.service}</td>
                      <td><OutcomeBadge outcome={incident.outcome} /></td>
                      <td>{formatDate(incident.occurred_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <EmptyState icon={Layers3} title="No incidents returned">{error ? 'Resolve the API connection to load records.' : 'Create the first incident to begin building organizational memory.'}<Link to="/incidents" className="button button-secondary">Open incident explorer <ArrowRight size={15} /></Link></EmptyState>}
        </Panel>
        <Panel className="activity-panel">
          <div className="panel-heading"><div><h3>Recent investigations</h3><p>Persisted by the backend · survives refresh</p></div><Link to="/history" className="quiet-link">View history <ArrowRight size={14} /></Link></div>
          {investigationsLoading ? <LoadingLine label="Loading saved investigations…" />
            : investigationsError ? <InlineError message={investigationsError} onRetry={loadRecentInvestigations} />
              : recentInvestigations.length ? <div className="recent-investigation-list">{recentInvestigations.map((item) => (
                <Link className="recent-investigation-item" to={`/investigations/${encodeURIComponent(item.investigation_id)}`} key={item.investigation_id}>
                  <span className="activity-marker"><Search size={15} /></span>
                  <span className="recent-investigation-copy"><strong>{item.incident_context?.title || item.report.service}</strong><small>{item.report.service} · {formatDate(item.created_at)}</small></span>
                  {item.is_demo && <span className="demo-tag">SEEDED DEMO</span>}
                  <ArrowRight size={14} />
                </Link>
              ))}</div>
                : <EmptyState icon={Activity} title="No saved investigations">Run a live investigation to create the first persistent report.</EmptyState>}
        </Panel>
      </div>

      <ServiceTopology incidents={incidents} demo={demoMode} />
      <OperationalSignals incidents={incidents} demo={demoMode} />
      <IncidentAnalytics incidents={incidents} />
      <RecentDeployments />
    </div>
  )
}

function RecentDeployments() {
  const [events, setEvents] = useState<DeploymentEvent[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const reload = useCallback(() => {
    setLoading(true)
    void api.listDeployments({ limit: 5 })
      .then((page) => {
        setEvents(page.items)
        setError('')
      })
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : 'Could not load deployment events.'))
      .finally(() => setLoading(false))
  }, [])
  useEffect(() => reload(), [reload])
  return (
    <Panel>
      <div className="panel-heading">
        <div><h3>Recent deployment events</h3><p>Timestamped records · demo events are identified</p></div>
        <Link className="quiet-link" to="/deployments">Manage events <ArrowRight size={14} /></Link>
      </div>
      {loading ? <LoadingLine label="Loading deployment events…" />
        : error ? <InlineError message={error} onRetry={reload} />
          : events.length ? <div className="recent-deployment-list">{events.map((event) => (
            <div className="recent-deployment-row" key={event.deployment_id}>
              <span className="deployment-event-mark"><Rocket size={15} /></span>
              <div><strong>{event.service} · {event.version}</strong><span>{event.environment} · {formatTimestamp(event.occurred_at)}</span></div>
              <span className={`deployment-state ${event.status}`}>{event.status.replace('_', ' ')}</span>
              {event.is_demo && <span className="demo-tag">DEMO DATA</span>}
            </div>
          ))}</div>
            : <EmptyState icon={Rocket} title="No deployment events">Record a real event or use the clearly labeled seeded demo events.</EmptyState>}
    </Panel>
  )
}

function DemoScenarios() {
  const navigate = useNavigate()
  const { setDemoMode } = useWorkspace()

  const startScenario = (scenario: DemoScenario) => {
    setDemoMode(true)
    navigate('/investigate', {
      state: {
        incident: scenario.incident,
        demoScenarioId: scenario.incident.incident_id,
      },
    })
  }

  return (
    <section className="demo-scenarios-section" aria-labelledby="demo-scenarios-title">
      <div className="section-heading">
        <div>
          <span className="eyebrow">FIVE SEEDED CASES · FRONTEND ONLY</span>
          <h2 id="demo-scenarios-title">Choose a scenario to investigate</h2>
          <p>These synthetic records never enter the live incident store or Hindsight.</p>
        </div>
        <Link className="quiet-link" to="/incidents" onClick={() => setDemoMode(true)}>
          Browse all five <ArrowRight size={15} />
        </Link>
      </div>
      <div className="scenario-card-grid">
        {DEMO_SCENARIOS.map((scenario, index) => {
          const incident = scenario.incident
          return (
            <article
              className="scenario-card"
              key={incident.incident_id}
              aria-labelledby={`scenario-${incident.incident_id}`}
            >
              <div className="scenario-card-top">
                <span className="scenario-index">{String(index + 1).padStart(2, '0')}</span>
                <span className={`severity-label ${scenario.severity.toLowerCase()}`}>
                  {scenario.severity}
                </span>
              </div>
              <span className="scenario-service">{incident.service}</span>
              <h3 id={`scenario-${incident.incident_id}`}>{incident.title}</h3>
              <p>{scenario.description}</p>
              <div className="scenario-meta">
                <span>{incident.incident_id}</span>
                <span>{formatDate(incident.occurred_at)}</span>
              </div>
              <details className="scenario-brief">
                <summary>Open seeded scenario brief</summary>
                <div>
                  <span><strong>Affected services</strong>{[incident.service, ...incident.related_services].join(' · ')}</span>
                  <span><strong>Historical context</strong>{scenario.historicalContext}</span>
                  <span><strong>Plausible cause · unverified</strong>{scenario.plausibleRootCause}</span>
                  <span><strong>Suggested response</strong>{scenario.recommendedRemediation}</span>
                </div>
              </details>
              <button
                type="button"
                className="scenario-action"
                onClick={() => startScenario(scenario)}
              >
                Investigate this scenario <ArrowRight size={15} />
              </button>
            </article>
          )
        })}
      </div>
      <p className="demo-data-note">
        Seeded scenario briefs are illustrative context, not production incident data or AI-generated findings.
      </p>
    </section>
  )
}

function ServiceTopology({ incidents, demo }: { incidents: Incident[]; demo: boolean }) {
  const [selected, setSelected] = useState('payments-api')
  const services = [...new Set(incidents.flatMap((item) => [item.service, ...item.related_services]))].slice(0, 9)
  const nodes = services.map((service, i) => ({ service, x: i === 0 ? 50 : 15 + ((i - 1) % 4) * 23, y: i === 0 ? 48 : 18 + Math.floor((i - 1) / 4) * 58 }))
  const edges = [
    ...new Set(
      incidents.flatMap((item) =>
        item.related_services.map((target) =>
          [item.service, target].sort().join('::'),
        ),
      ),
    ),
  ].map((pair) => pair.split('::'))
  const focus = nodes.find((node) => node.service === selected) ?? nodes[0]
  const focusIncidents = incidents.filter(
    (incident) =>
      incident.service === focus?.service ||
      incident.related_services.includes(focus?.service ?? ''),
  )
  return <Panel className="topology-panel">
    <div className="panel-heading"><div><h3>Service dependency topology</h3><p>Interactive service map · select a node to inspect its incident context</p></div><span className="subtle-badge">{demo ? 'DEMO FIXTURES' : 'INCIDENT-DERIVED'}</span></div>
    {nodes.length ? <div className="topology-layout">
      <div className="topology-graph-wrap"><div className="topology-toolbar"><span><i className="legend-dot primary"/>Affected service</span><span><i className="legend-dot dependency"/>Related service</span><span className="topology-toolbar-note">{edges.length} recorded relationships</span></div>
        <svg className="topology-svg" viewBox="0 0 100 132" role="img" aria-label="Interactive service dependency map">
          {edges.map(([a,b])=>{const from=nodes.find(n=>n.service===a),to=nodes.find(n=>n.service===b);return from&&to?<line key={`${a}-${b}`} x1={from.x} y1={from.y} x2={to.x} y2={to.y} className={`topology-edge ${selected===a||selected===b?'is-active':''}`}/>:null})}
          {nodes.map((node)=>{const affected=incidents.some(item=>item.service===node.service);return <g key={node.service} className="topology-svg-node" role="button" tabIndex={0} aria-label={`Select ${node.service}`} onClick={()=>setSelected(node.service)} onKeyDown={(e)=>{if(e.key==='Enter'||e.key===' ')setSelected(node.service)}}>
            <circle cx={node.x} cy={node.y} r={selected===node.service?8:6.5} className={`${affected?'node-primary':'node-related'} ${selected===node.service?'node-selected':''}`}/>
            <circle cx={node.x} cy={node.y} r="2" className="node-core"/>
            <text x={node.x} y={node.y+12} textAnchor="middle">{node.service.length>17?node.service.slice(0,15)+'…':node.service}</text>
          </g>})}
        </svg>
      </div>
      <aside className="topology-inspector"><span className="eyebrow">SELECTED SERVICE</span><h4>{focus?.service ?? 'No service'}</h4><div className="inspector-stat"><strong>{focusIncidents.length}</strong><span>incident references</span></div><div className="inspector-stat"><strong>{edges.filter(([a,b])=>a===focus?.service||b===focus?.service).length}</strong><span>recorded dependencies</span></div><div className="inspector-related"><b>Connected services</b>{edges.filter(([a,b])=>a===focus?.service||b===focus?.service).map(([a,b])=><span key={`${a}-${b}`}>{a===focus?.service?b:a}</span>)}{!edges.some(([a,b])=>a===focus?.service||b===focus?.service)&&<small>No relationships recorded</small>}</div></aside>
    </div> : <EmptyState icon={Network} title="No service relationships yet">Add incidents with related services to build this dependency view.</EmptyState>}
    <div className="honesty-note"><ShieldAlert size={14}/>Derived from incident related_services fields. This is not live service discovery or verified runtime topology.</div>
  </Panel>
}

function OperationalSignals({ incidents, demo }: { incidents: Incident[]; demo: boolean }) {
  const services = [...new Set(incidents.map((item) => item.service))]
  return <Panel><div className="panel-heading"><div><h3>Service signals</h3><p>Incident record outcomes only · not live service monitoring</p></div><span className="subtle-badge">{demo ? 'SEEDED DATA' : 'BACKEND RECORDS'}</span></div>
    {services.length ? <div className="operational-grid">{services.map((service) => {
      const rows = incidents.filter((item) => item.service === service)
      const active = rows.filter((item) => item.outcome !== 'resolved').length
      return <article className="operational-card" key={service}><div className="operational-top"><strong>{service}</strong><span className={`health-label ${active ? 'down' : 'up'}`}>{active ? 'OPEN RECORD' : 'NO OPEN RECORD'}</span></div><div className="operational-count">{rows.length}<small>incident record(s)</small></div><div className="signal-track"><span style={{width:`${Math.max(8, Math.min(100, active / Math.max(rows.length,1) * 100))}%`}}/></div><div className="operational-bottom"><span>{active} unresolved / monitoring</span><span>{rows.length-active} resolved</span></div></article>
    })}</div> : <EmptyState icon={Activity} title="No service signals">Signals appear after incident records are available.</EmptyState>}
    <div className="telemetry-heading"><div><h4>Illustrative telemetry sample</h4><span>Static demo curves · no monitoring provider is connected</span></div><span className="telemetry-sample-label">SAMPLE DATA</span></div>
    <TelemetryPreview/>
  </Panel>
}

function TelemetryPreview() {
  const data = [
    { time: '-35m', cpu: 34, memory: 58, latency: 112, errors: 1.2 },
    { time: '-30m', cpu: 38, memory: 59, latency: 126, errors: 1.4 },
    { time: '-25m', cpu: 42, memory: 61, latency: 145, errors: 1.8 },
    { time: '-20m', cpu: 56, memory: 65, latency: 210, errors: 3.1 },
    { time: '-15m', cpu: 72, memory: 70, latency: 340, errors: 5.4 },
    { time: '-10m', cpu: 65, memory: 71, latency: 280, errors: 4.1 },
    { time: '-5m', cpu: 49, memory: 69, latency: 190, errors: 2.2 },
    { time: 'now', cpu: 43, memory: 68, latency: 152, errors: 1.6 },
  ]
  const metrics = [
    { key: 'cpu', label: 'CPU utilization', value: '43%', color: '#087f5b' },
    { key: 'memory', label: 'Memory utilization', value: '68%', color: '#547c8d' },
    { key: 'latency', label: 'P95 latency', value: '152 ms', color: '#c6a978' },
    { key: 'errors', label: 'Error rate', value: '1.6%', color: '#b45f59' },
  ]
  return (
    <div className="telemetry-grid">
      {metrics.map((metric) => (
        <article className="telemetry-card" key={metric.key}>
          <div className="telemetry-card-heading">
            <span>{metric.label}</span>
            <strong>{metric.value}</strong>
          </div>
          <div className="telemetry-chart">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={data} margin={{ top: 5, right: 3, bottom: 0, left: 3 }}>
                <Tooltip
                  contentStyle={{
                    border: '1px solid #e4e3df',
                    borderRadius: 12,
                    background: '#fff',
                    color: '#14264a',
                    fontSize: 11,
                  }}
                  labelStyle={{ color: '#78818b' }}
                  formatter={(value) => [value ?? '—', metric.label]}
                />
                <Line
                  type="monotone"
                  dataKey={metric.key}
                  stroke={metric.color}
                  strokeWidth={2.5}
                  dot={false}
                  activeDot={{ r: 4, strokeWidth: 0 }}
                  isAnimationActive
                  animationDuration={1500}
                  animationEasing="ease-in-out"
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </article>
      ))}
    </div>
  )
}

function MetricCard({
  label,
  value,
  note,
  icon: Icon,
  accent = 'green',
}: {
  label: string
  value: number | string
  note: string
  icon: LucideIcon
  accent?: string
}) {
  return (
    <Panel className="metric-card">
      <div className={`metric-icon ${accent}`}><Icon size={18} /></div>
      <div className="metric-label">{label}</div>
      <div className="metric-value">{value}</div>
      <div className="metric-note">{note}</div>
    </Panel>
  )
}

function IncidentExplorer() {
  const location = useLocation()
  const navigate = useNavigate()
  const { demoMode, demoIncidents, setDemoIncidents } = useWorkspace()
  const [query, setQuery] = useState(new URLSearchParams(location.search).get('query') ?? '')
  const [outcomeFilter, setOutcomeFilter] = useState<'all' | Incident['outcome']>('all')
  const { incidents, loading, error, total, reload } = DemoOrApiIncidents({ query })
  const [selectedManual, setSelectedManual] = useState<Incident | null>(null)
  const [detailError, setDetailError] = useState('')
  const [createOpen, setCreateOpen] = useState(false)
  const [notice, setNotice] = useState('')
  const selectedIdFromUrl = new URLSearchParams(location.search).get('selected')
  const selectedFromDemo = demoMode && selectedIdFromUrl
    ? incidents.find((item) => item.incident_id === selectedIdFromUrl) ?? null
    : null
  const selected = demoMode
    ? selectedFromDemo ?? demoIncidents.find((item) => item.incident_id === selectedManual?.incident_id) ?? null
    : selectedManual
  const visibleIncidents = outcomeFilter === 'all'
    ? incidents
    : incidents.filter((incident) => incident.outcome === outcomeFilter)

  useEffect(() => {
    if (!selectedIdFromUrl || demoMode || loading) return
    void api.getIncident(selectedIdFromUrl).then(setSelectedManual).catch((reason: unknown) => {
      setDetailError(reason instanceof Error ? reason.message : 'Could not load incident detail.')
    })
  }, [selectedIdFromUrl, demoMode, loading])

  const openIncident = async (incident: Incident) => {
    setDetailError('')
    if (demoMode) {
      setSelectedManual(incident)
      navigate('/incidents', { replace: true })
      return
    }
    try {
      setSelectedManual(await api.getIncident(incident.incident_id))
    } catch (reason) {
      setDetailError(reason instanceof Error ? reason.message : 'Could not load incident detail.')
    }
  }

  const onCreated = (incident: Incident, demo: boolean) => {
    if (demo) {
      setDemoIncidents([incident, ...demoIncidents])
      setNotice('Added to Local Demo Mode only; the backend was not contacted.')
    } else {
      setNotice('Incident accepted by the backend.')
      reload()
    }
    setSelectedManual(incident)
    setCreateOpen(false)
  }

  return (
    <div className="stack-lg">
      <div className="toolbar">
        <label className="search-field">
          <Search size={17} />
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search title, service, symptom or ID…" />
          {query && <button className="clear-search" onClick={() => setQuery('')} aria-label="Clear search"><X size={15} /></button>}
        </label>
        <label className="filter-field"><Filter size={14} /><select value={outcomeFilter} onChange={(event) => setOutcomeFilter(event.target.value as 'all' | Incident['outcome'])}><option value="all">All states</option><option value="resolved">Resolved</option><option value="unresolved">Unresolved</option><option value="monitoring">Monitoring</option></select></label>
        <div className="toolbar-meta">{loading ? 'Loading…' : `${visibleIncidents.length} shown · ${total} total`}</div>
        <button className="button button-primary" onClick={() => setCreateOpen(true)}><Plus size={16} /> New incident</button>
      </div>
      {notice && <Notice message={notice} onDismiss={() => setNotice('')} />}
      {error && <InlineError message={error} onRetry={reload} />}
      <div className="explorer-layout">
        <Panel className="incident-list-panel">
          <div className="panel-heading list-heading"><div><h3>Incident records</h3><p>{demoMode ? 'Local sample fixtures' : 'Records from Hindsight memory'}</p></div><span className="subtle-badge">{demoMode ? 'DEMO ONLY' : 'BACKEND'}</span></div>
          {loading ? <LoadingLine label="Retrieving incidents…" /> : visibleIncidents.length ? (
            <div className="incident-list">
              {visibleIncidents.map((incident) => (
                <button
                  type="button"
                  key={incident.incident_id}
                  className={`incident-list-item${selected?.incident_id === incident.incident_id ? ' selected' : ''}`}
                  onClick={() => void openIncident(incident)}
                >
                  <div className="incident-list-top"><span className="incident-id">{incident.incident_id}</span><OutcomeBadge outcome={incident.outcome} /></div>
                  <strong>{incident.title}</strong>
                  <span className="incident-service">{incident.service} <span>·</span> {formatDate(incident.occurred_at)}</span>
                  <span className="incident-symptom">{incident.symptoms}</span>
                </button>
              ))}
            </div>
          ) : <EmptyState icon={Search} title={query ? 'No matching incidents' : outcomeFilter !== 'all' ? `No ${outcomeFilter} incidents` : 'No incident records'}>{query ? 'Try another service, phrase or incident ID.' : outcomeFilter !== 'all' ? 'Choose another outcome filter or clear the search.' : 'Create an incident record to populate the incident explorer and analytics.'}</EmptyState>}
        </Panel>
        <Panel className="incident-detail-panel">
          {detailError && <InlineError message={detailError} />}
          {selected ? <IncidentDetail incident={selected} onInvestigate={() => navigate('/investigate', { state: { incident: selected } })} /> : (
            <EmptyState icon={FilePlus2} title="Select an incident">Choose a record to inspect the structured incident and its documented resolution steps.</EmptyState>
          )}
        </Panel>
      </div>
      {createOpen && <CreateIncidentModal onClose={() => setCreateOpen(false)} onCreated={onCreated} />}
    </div>
  )
}

function IncidentDetail({ incident, onInvestigate }: { incident: Incident; onInvestigate: () => void }) {
  return (
    <div className="detail-content">
      <div className="detail-topline"><span className="incident-id">{incident.incident_id}</span><OutcomeBadge outcome={incident.outcome} /></div>
      <h2>{incident.title}</h2>
      <p className="detail-service">{incident.service} <span>·</span> {formatDate(incident.occurred_at)}</p>
      <div className="detail-actions"><button className="button button-primary" onClick={onInvestigate}>Investigate this incident <ArrowRight size={15} /></button></div>
      <DetailField label="Symptoms">{incident.symptoms}</DetailField>
      <div className="detail-columns">
        <DetailField label="Related services">{incident.related_services.length ? <TagList items={incident.related_services} /> : 'None recorded'}</DetailField>
        <DetailField label="Deployment / configuration changes">{incident.deployment_changes.length ? <TagList items={incident.deployment_changes} /> : 'None recorded'}</DetailField>
      </div>
      <DetailField label="Suspected root cause">{incident.suspected_cause || 'Not recorded'}</DetailField>
      <DetailField label="Confirmed root cause">{incident.confirmed_root_cause || 'Not confirmed'}</DetailField>
      <DetailField label="Resolution steps">{incident.resolution_steps.length ? (
        <div className="step-list">{incident.resolution_steps.map((step, index) => <div className="step-row" key={`${index}-${step.action}`}><span className={`step-outcome ${step.outcome}`}>{step.outcome}</span><span>{step.action}</span></div>)}</div>
      ) : incident.resolution || 'No resolution documented'}</DetailField>
      {incident.confirmed_root_cause && <div className="confirm-note"><ShieldCheck size={15} />Confirmed cause was supplied in the incident record.</div>}
    </div>
  )
}

function DetailField({ label, children }: { label: string; children: ReactNode }) {
  return <div className="detail-field"><span>{label}</span><div>{children}</div></div>
}

function CreateIncidentModal({
  onClose,
  onCreated,
}: {
  onClose: () => void
  onCreated: (incident: Incident, demo: boolean) => void
}) {
  const { demoMode } = useWorkspace()
  const { demoIncidents } = useWorkspace()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [form, setForm] = useState({
    incident_id: '',
    title: '',
    service: '',
    symptoms: '',
    related_services: '',
    suspected_cause: '',
    confirmed_root_cause: '',
    deployment_changes: '',
  })
  const update = (key: keyof typeof form, value: string) => setForm((current) => ({ ...current, [key]: value }))

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setBusy(true)
    setError('')
    const draft = {
      incident_id: form.incident_id.trim(),
      title: form.title.trim(),
      service: form.service.trim(),
      symptoms: form.symptoms.trim(),
      related_services: splitList(form.related_services),
      suspected_cause: form.suspected_cause.trim() || null,
      confirmed_root_cause: form.confirmed_root_cause.trim() || null,
      deployment_changes: splitList(form.deployment_changes),
      outcome: 'unresolved' as const,
      resolution: null,
      resolution_steps: [],
    }
    try {
      let incident: Incident
      if (demoMode) {
        if (demoIncidents.some((item) => item.incident_id === draft.incident_id)) {
          throw new Error('That incident ID already exists in the local fixtures. Choose a unique ID.')
        }
        incident = { ...draft, occurred_at: new Date().toISOString() }
      } else {
        try {
          await api.getIncident(draft.incident_id)
          throw new Error('That incident ID already exists. Choose a unique ID to avoid replacing its Hindsight record.')
        } catch (reason) {
          if (!(reason instanceof ApiError) || reason.status !== 404) throw reason
        }
        incident = await api.createIncident(draft)
      }
      onCreated(incident, demoMode)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Incident could not be created.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <div className="modal-card" role="dialog" aria-modal="true" aria-labelledby="create-incident-title">
        <div className="modal-heading"><div><div className="eyebrow">{demoMode ? 'LOCAL FIXTURE' : 'NEW RECORD'}</div><h2 id="create-incident-title">Create incident</h2></div><button className="icon-button" onClick={onClose} aria-label="Close dialog"><X size={19} /></button></div>
        {demoMode && <div className="demo-inline"><Sparkles size={15} />This record stays in Local Demo Mode and is not sent to the backend.</div>}
        {error && <InlineError message={error} />}
        <form className="form-grid" onSubmit={(event) => void submit(event)}>
          <FormField label="Incident ID"><input required minLength={2} maxLength={80} pattern="[A-Za-z0-9](?:[A-Za-z0-9._:]|-){1,79}" value={form.incident_id} onChange={(e) => update('incident_id', e.target.value)} placeholder="INC-PAY-2048" /></FormField>
          <FormField label="Affected service"><input required minLength={2} maxLength={100} value={form.service} onChange={(e) => update('service', e.target.value)} placeholder="payments-api" /></FormField>
          <FormField label="Incident title" full><input required minLength={3} maxLength={200} value={form.title} onChange={(e) => update('title', e.target.value)} placeholder="Payment requests timing out at peak load" /></FormField>
          <FormField label="Symptoms" full><textarea required minLength={5} maxLength={4000} rows={3} value={form.symptoms} onChange={(e) => update('symptoms', e.target.value)} placeholder="Describe observable signals, errors, and impact…" /></FormField>
          <FormField label="Related services"><input value={form.related_services} onChange={(e) => update('related_services', e.target.value)} placeholder="checkout, postgres" /><small>Comma-separated</small></FormField>
          <FormField label="Deployment / config changes"><input value={form.deployment_changes} onChange={(e) => update('deployment_changes', e.target.value)} placeholder="Pool limit changed" /><small>Comma-separated</small></FormField>
          <FormField label="Suspected cause"><input value={form.suspected_cause} onChange={(e) => update('suspected_cause', e.target.value)} placeholder="Unverified working theory" /></FormField>
          <FormField label="Confirmed cause" hint="Only if established"><input value={form.confirmed_root_cause} onChange={(e) => update('confirmed_root_cause', e.target.value)} placeholder="Leave blank if unconfirmed" /></FormField>
          <div className="form-actions full"><button type="button" className="button button-quiet" onClick={onClose}>Cancel</button><button type="submit" className="button button-primary" disabled={busy}>{busy ? <LoaderCircle className="spin" size={16} /> : <Plus size={16} />}{busy ? 'Saving…' : demoMode ? 'Add local fixture' : 'Create incident'}</button></div>
        </form>
      </div>
    </div>
  )
}

function FormField({
  label,
  children,
  full = false,
  hint,
}: {
  label: string
  children: ReactNode
  full?: boolean
  hint?: string
}) {
  return <label className={`form-field${full ? ' full' : ''}`}><span>{label}{hint && <em>{hint}</em>}</span>{children}</label>
}

function InvestigationWorkspace() {
  const location = useLocation()
  const { demoMode, setLatestReport, setLatestReportIsDemo } = useWorkspace()
  const routeState = location.state as {
    incident?: Incident
    incidentContext?: IncidentContext
    demoScenarioId?: string
  } | null
  const initialIncident = routeState?.incident
  const initialContext = routeState?.incidentContext
  const [selectedScenarioId, setSelectedScenarioId] = useState(
    routeState?.demoScenarioId ?? initialIncident?.incident_id ?? '',
  )
  const selectedDemoScenario = getDemoScenario(selectedScenarioId)
  const [form, setForm] = useState({
    title: initialContext?.title ?? initialIncident?.title ?? '',
    severity: initialContext?.severity ?? 'unknown',
    service: initialContext?.service ?? initialIncident?.service ?? '',
    symptoms: initialContext?.symptoms ?? initialIncident?.symptoms ?? '',
    related_services: (initialContext?.related_services ?? initialIncident?.related_services ?? []).join(', '),
    deployment_changes: (initialContext?.deployment_changes ?? initialIncident?.deployment_changes ?? []).join(', '),
    occurred_at: toDateTimeLocal(initialContext?.occurred_at ?? initialIncident?.occurred_at ?? new Date().toISOString()),
  })
  const [report, setReport] = useState<IntelligenceReport | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [completedAt, setCompletedAt] = useState('')
  const [reportIsFixture, setReportIsFixture] = useState(false)
  const [reportIsSeeded, setReportIsSeeded] = useState(false)
  const [pendingContext, setPendingContext] = useState<IncidentContext | null>(null)
  const [pendingIdempotencyKey, setPendingIdempotencyKey] = useState('')
  const [pendingIsDemo, setPendingIsDemo] = useState(false)
  const [savingRetry, setSavingRetry] = useState(false)
  const update = (key: keyof typeof form, value: string) => {
    setForm((current) => ({ ...current, [key]: value }))
    if (
      key === 'service' &&
      value.toLowerCase() !== selectedDemoScenario?.incident.service.toLowerCase()
    ) {
      setSelectedScenarioId('')
    }
  }
  const chooseDemoScenario = (incidentId: string) => {
    const scenario = getDemoScenario(incidentId)
    setSelectedScenarioId(incidentId)
    setReport(null)
    setError('')
    setCompletedAt('')
    if (!scenario) return
    setForm({
      title: scenario.incident.title,
      severity: scenario.severity.toLowerCase() as IncidentContext['severity'],
      service: scenario.incident.service,
      symptoms: scenario.incident.symptoms,
      related_services: scenario.incident.related_services.join(', '),
      deployment_changes: scenario.incident.deployment_changes.join(', '),
      occurred_at: toDateTimeLocal(scenario.incident.occurred_at),
    })
  }

  const makeIncidentContext = (): IncidentContext => ({
    incident_id: selectedDemoScenario?.incident.incident_id ?? initialContext?.incident_id ?? initialIncident?.incident_id ?? null,
    title: form.title.trim() || null,
    severity: form.severity as IncidentContext['severity'],
    service: form.service.trim(),
    symptoms: form.symptoms.trim(),
    related_services: splitList(form.related_services),
    occurred_at: new Date(form.occurred_at).toISOString(),
    suspected_cause: selectedDemoScenario?.incident.suspected_cause ?? initialContext?.suspected_cause ?? initialIncident?.suspected_cause ?? null,
    confirmed_root_cause: selectedDemoScenario?.incident.confirmed_root_cause ?? initialContext?.confirmed_root_cause ?? initialIncident?.confirmed_root_cause ?? null,
    deployment_changes: splitList(form.deployment_changes),
  })

  const execute = async (useLiveBackend: boolean) => {
    setBusy(true)
    setError('')
    setReport(null)
    const context = makeIncidentContext()
    const requestId = crypto.randomUUID()
    try {
      const fixture = demoMode && !useLiveBackend
      const result = fixture
        ? makeDemoReport(
            form.service.trim(),
            form.symptoms.trim(),
            'incident',
            selectedScenarioId,
          )
        : await api.analyze({
            service: form.service.trim(),
            symptoms: form.symptoms.trim(),
            related_services: splitList(form.related_services),
            deployment_changes: splitList(form.deployment_changes),
            incident_context: context,
            is_demo: demoMode && Boolean(selectedDemoScenario),
          }, requestId)
      setReport(result)
      setReportIsFixture(fixture)
      setReportIsSeeded(Boolean(selectedDemoScenario))
      setLatestReport(result)
      setLatestReportIsDemo(fixture)
      setCompletedAt(new Date().toISOString())
      setPendingContext(context)
      setPendingIdempotencyKey(requestId)
      setPendingIsDemo(demoMode && Boolean(selectedDemoScenario))
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Analysis could not be completed.')
    } finally {
      setBusy(false)
    }
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    void execute(!demoMode)
  }

  const retrySave = async () => {
    if (!report || !pendingContext || !pendingIdempotencyKey) return
    setSavingRetry(true)
    setError('')
    try {
      const saved = await api.createInvestigation({
        investigation_id: report.investigation_id ?? undefined,
        incident_context: pendingContext,
        report,
        is_demo: pendingIsDemo,
      }, pendingIdempotencyKey)
      setReport(saved.report)
      setLatestReport(saved.report)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not save this investigation.')
    } finally {
      setSavingRetry(false)
    }
  }

  return (
    <div className="stack-lg">
      <div className="investigation-layout">
        <Panel className="investigation-form-panel">
          <div className="panel-heading"><div><h3>Current incident signal</h3><p>Send observed facts, not a presumed diagnosis.</p></div><span className="step-number">01</span></div>
          {demoMode && (
            <div className="demo-inline">
              Local walkthroughs are fixture-only. You can also submit a seeded scenario to the live backend; it is saved as demo data.
            </div>
          )}
          {error && <InlineError message={error} />}
          <form className="stack-md" onSubmit={(event) => void submit(event)}>
            {demoMode && (
              <>
                <FormField label="Seeded demo scenario">
                  <select
                    value={selectedScenarioId}
                    onChange={(event) => chooseDemoScenario(event.target.value)}
                  >
                    <option value="">Choose one of five scenarios…</option>
                    {DEMO_SCENARIOS.map((scenario) => (
                      <option
                        key={scenario.incident.incident_id}
                        value={scenario.incident.incident_id}
                      >
                        {scenario.incident.title}
                      </option>
                    ))}
                  </select>
                </FormField>
                {selectedDemoScenario && (
                  <DemoScenarioBrief scenario={selectedDemoScenario} />
                )}
              </>
            )}
            <FormField label="Incident title"><input value={form.title} maxLength={200} onChange={(e) => update('title', e.target.value)} placeholder="Short incident summary" /></FormField>
            <div className="form-grid">
              <FormField label="Severity"><select value={form.severity} onChange={(e) => update('severity', e.target.value)}><option value="unknown">Not specified</option><option value="critical">Critical</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option></select></FormField>
              <FormField label="Incident detected at"><input type="datetime-local" required value={form.occurred_at} onChange={(e) => update('occurred_at', e.target.value)} /></FormField>
            </div>
            <FormField label="Affected service"><input required minLength={2} maxLength={100} value={form.service} onChange={(e) => update('service', e.target.value)} placeholder="payments-api" /></FormField>
            <FormField label="Symptoms"><textarea required minLength={5} maxLength={4000} rows={5} value={form.symptoms} onChange={(e) => update('symptoms', e.target.value)} placeholder="What are operators observing? Include errors, latency, scope, and timing." /></FormField>
            <FormField label="Related services"><input value={form.related_services} onChange={(e) => update('related_services', e.target.value)} placeholder="checkout, database" /><small>Comma-separated</small></FormField>
            <FormField label="Recent changes"><textarea rows={2} value={form.deployment_changes} onChange={(e) => update('deployment_changes', e.target.value)} placeholder="Deploys or configuration changes to correlate" /></FormField>
            <button className="button button-primary button-wide" type="submit" disabled={busy}>
              {busy ? <><LoaderCircle className="spin" size={17} /> Retrieving evidence and analyzing…</> : demoMode ? <><BookOpen size={17} /> Run seeded walkthrough</> : <><Search size={17} /> Run live investigation</>}
            </button>
            {demoMode && <button className="button button-secondary button-wide" type="button" disabled={busy || !selectedDemoScenario} onClick={() => void execute(true)}><Search size={16} /> Run seeded scenario with live Hindsight/Groq</button>}
            {busy && <div className="progress-note"><span className="loading-bar" />{demoMode && !report ? 'Running the selected local or live workflow…' : 'Hindsight retrieval and reflection can take several seconds.'}</div>}
          </form>
          <div className="investigation-assurance"><ShieldCheck size={16} /><span>Hypotheses stay unverified. No remediation is executed.</span></div>
        </Panel>
        <div className="analysis-results">
          {busy ? <Panel><LoadingBlock title="Building an evidence-backed view" detail="Retrieving relevant historical memories, reflecting on patterns, and validating the response." /></Panel>
            : report ? <>
                {report.persistence_status === 'failed' && <><InlineError message={report.persistence_error ?? 'Analysis completed but could not be saved.'} onRetry={() => void retrySave()} />{savingRetry && <LoadingLine label="Retrying persistent save…" />}</>}
                <ReportView report={report} completedAt={completedAt} demo={reportIsFixture} seededDemo={reportIsSeeded && !reportIsFixture} deploymentChanges={splitList(form.deployment_changes)} />
              </>
              : <Panel><EmptyState icon={Sparkles} title="Analysis will appear here">Submit an incident signal to retrieve similar incidents, investigation steps, and evidence boundaries.</EmptyState></Panel>}
        </div>
      </div>
    </div>
  )
}

function DemoScenarioBrief({ scenario }: { scenario: DemoScenario }) {
  return (
    <aside className="investigation-demo-brief">
      <span className="eyebrow">SEEDED SCENARIO · NOT A LIVE INCIDENT</span>
      <p>{scenario.description}</p>
      <dl>
        <div>
          <dt>Plausible cause · unverified</dt>
          <dd>{scenario.plausibleRootCause}</dd>
        </div>
        <div>
          <dt>Suggested response</dt>
          <dd>{scenario.recommendedRemediation}</dd>
        </div>
      </dl>
    </aside>
  )
}

function IncidentAnalytics({ incidents }: { incidents: Incident[] }) {
  const outcomeData = incidents.length
    ? [
        { name: 'Resolved', count: incidents.filter((item) => item.outcome === 'resolved').length },
        { name: 'Monitoring', count: incidents.filter((item) => item.outcome === 'monitoring').length },
        { name: 'Unresolved', count: incidents.filter((item) => item.outcome === 'unresolved').length },
      ]
    : []
  const trendData = incidents.length
    ? Array.from({ length: 7 }, (_, index) => {
        const day = new Date(CHART_REFERENCE_TIME - (6 - index) * 86_400_000)
        return {
          day: day.toLocaleDateString(undefined, { weekday: 'short' }),
          count: incidents.filter(
            (item) =>
              new Date(item.occurred_at).toDateString() === day.toDateString(),
          ).length,
        }
      })
    : []

  return (
    <div className="analytics-grid">
      <Panel>
        <div className="panel-heading">
          <div>
            <h3>Incident outcomes</h3>
            <p>Distribution across loaded incident records</p>
          </div>
        </div>
        {outcomeData.length ? (
          <div className="analytics-chart">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={outcomeData} margin={{ top: 8, right: 10, left: -18, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e4e3df" />
                <XAxis dataKey="name" tick={{ fill: '#78818b', fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fill: '#78818b', fontSize: 10 }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={{ background: '#fffefa', border: '1px solid #e4e3df', borderRadius: 12, color: '#14264a' }} />
                <Bar dataKey="count" name="Incidents" fill="#087f5b" radius={[7, 7, 0, 0]} isAnimationActive animationDuration={1200} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <EmptyState icon={Activity} title="No outcome data yet">
            Outcome metrics appear when incident records are returned.
          </EmptyState>
        )}
      </Panel>
      <Panel>
        <div className="panel-heading">
          <div>
            <h3>Incident activity</h3>
            <p>Records grouped by occurrence date · last 7 days</p>
          </div>
        </div>
        {trendData.length ? (
          <div className="analytics-chart">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={trendData} margin={{ top: 8, right: 10, left: -18, bottom: 0 }}>
                <defs>
                  <linearGradient id="incidentFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#087f5b" stopOpacity={0.28} />
                    <stop offset="100%" stopColor="#087f5b" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e4e3df" />
                <XAxis dataKey="day" tick={{ fill: '#78818b', fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fill: '#78818b', fontSize: 10 }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={{ background: '#fffefa', border: '1px solid #e4e3df', borderRadius: 12, color: '#14264a' }} />
                <Area type="monotone" dataKey="count" name="Incidents" stroke="#087f5b" strokeWidth={2.5} fill="url(#incidentFill)" activeDot={{ r: 4 }} isAnimationActive animationDuration={1500} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <EmptyState icon={Activity} title="No trend data yet">
            Incident activity will appear here when records are available.
          </EmptyState>
        )}
      </Panel>
      <div className="analytics-disclaimer">
        <ShieldAlert size={14} />
        Charts use loaded incident records only. Resolution duration cannot be calculated without structured resolution timestamps.
      </div>
    </div>
  )
}

function AgentActivity({ report }: { report: IntelligenceReport }) {
  const stages = [
    {name:'Investigation request accepted', detail:`Service: ${report.service}`, count:1},
    {name:'Historical similarity review', detail:`${report.similar_incidents.length} similar incident(s) returned`, count:report.similar_incidents.length},
    {name:'Memory retrieval', detail:`${report.retrieved_memories.length} memory record(s) returned`, count:report.retrieved_memories.length},
    {name:'Evidence and hypothesis synthesis', detail:`${report.root_cause_hypotheses.length} unverified hypothesis/hypotheses`, count:report.root_cause_hypotheses.length},
    {name:'Evidence gaps identified', detail:`${report.missing_evidence.length} missing evidence item(s)`, count:report.missing_evidence.length},
  ]
  return <Panel><div className="panel-heading"><div><h3>Investigation agent activity</h3><p>Stages reconstructed from the completed API response</p></div></div><div className="agent-stage-list">{stages.map((stage,i)=><article className="agent-stage" key={stage.name}><span className="agent-stage-icon"><CheckCircle2 size={15}/></span><div><strong>{stage.name}</strong><span>{stage.detail}</span></div><small>{i===0?'DONE':`${stage.count} item(s)`}</small></article>)}</div><div className="honesty-note"><ShieldAlert size={14}/>This is a response summary, not a live token-by-token agent trace. {report.note}</div></Panel>
}

function ReportView({ report, completedAt, demo = false, seededDemo = false, deploymentChanges = [] }: { report: IntelligenceReport; completedAt?: string; demo?: boolean; seededDemo?: boolean; deploymentChanges?: string[] }) {
  return (
    <div className="stack-md">
      {demo && <div className="demo-output-note"><strong>SEEDED WALKTHROUGH · NOT AI-GENERATED</strong><p>{report.note}</p></div>}
      {seededDemo && <div className="demo-output-note"><strong>SEEDED SCENARIO · LIVE BACKEND ANALYSIS</strong><p>The incident details are demo data. The analysis below came from the configured backend workflow and is stored as a demo investigation.</p></div>}
      <div className="report-meta"><div><span className="eyebrow">{report.analysis_type === 'what-if' ? 'EXPLORATORY SCENARIO' : 'INVESTIGATION RESULT'}</span><strong>{report.service}</strong></div><span>{completedAt ? `Run ${formatTime(completedAt)}` : demo ? 'Fixture snapshot' : 'Session result'}</span></div>
      {report.persistence_status === 'saved' && report.investigation_id && <div className="persisted-report-notice"><CheckCircle2 size={15} /><span>Saved to persistent investigation history.</span><Link to={`/investigations/${encodeURIComponent(report.investigation_id)}`}>Open saved report <ArrowRight size={13} /></Link></div>}
      {report.analysis_type === 'what-if' && <div className="exploratory-note"><FlaskConical size={15} />Exploratory scenario only. This is not a validated prediction.</div>}
      {!demo && <AgentActivity report={report} />}
      <DeploymentCorrelation report={report} changes={deploymentChanges} demo={demo} />

      <Panel className="report-panel">
        <PanelTitle icon={GitBranch} title="Similar incidents" subtitle="Locally relevant historical records" count={report.similar_incidents.length} />
        {report.similar_incidents.length ? <div className="similar-list">{report.similar_incidents.map((incident) => (
          <div className="similar-item" key={incident.incident_id}>
            <div className="similar-rank">{String(incident.rank).padStart(2, '0')}</div>
            <div className="similar-main"><strong>{incident.title}</strong><span>{incident.incident_id} · {incident.service} · {formatDate(incident.occurred_at)}</span><div className="reason-list">{incident.match_reasons.map((reason) => <span key={reason}>{reason}</span>)}</div></div>
            <OutcomeBadge outcome={incident.outcome} />
          </div>
        ))}</div> : <div className="empty-inline"><Network size={16} />No sufficiently relevant similar incidents were returned.</div>}
      </Panel>

      <Panel className="report-panel evidence-timeline-panel">
        <PanelTitle icon={Clock3} title="Evidence investigation timeline" subtitle="Historical memory timestamps returned for this analysis" count={report.retrieved_memories.filter((item) => item.occurred_at).length} />
        {report.retrieved_memories.some((item) => item.occurred_at) ? <div className="evidence-timeline">{[...report.retrieved_memories].filter((item) => item.occurred_at).sort((a,b) => (a.occurred_at || '').localeCompare(b.occurred_at || '')).map((item,index) => <article className="evidence-timeline-item" key={`${item.incident_id || item.service || 'memory'}-${index}`}><span className="evidence-timeline-dot"/><div><time>{formatDate(item.occurred_at || '')}</time><strong>{item.incident_id || item.service || 'Retrieved memory'}</strong><p>{item.text}</p><small>{item.memory_type}{item.outcome ? ` · ${item.outcome}` : ''}</small></div></article>)}</div> : <div className="empty-inline">No timestamped memory evidence was returned. The system will not invent event times.</div>}
      </Panel>

      <Panel className="report-panel">
        <PanelTitle icon={GitBranch} title="Recurring patterns" subtitle="Patterns returned by the analysis" count={report.recurring_patterns.length} />
        {report.recurring_patterns.length
          ? <ul className="pattern-list">{report.recurring_patterns.map((pattern, index) => <li key={`${index}-${pattern}`}><span>{String(index + 1).padStart(2, '0')}</span>{pattern}</li>)}</ul>
          : <div className="empty-inline">No recurring patterns were returned.</div>}
      </Panel>

      <Panel className="report-panel">
        <PanelTitle icon={Sparkles} title="Root-cause hypotheses" subtitle={demo ? 'No model-generated diagnosis in seeded mode' : 'Ranked leads · validate before acting'} count={report.root_cause_hypotheses.length} />
        {report.root_cause_hypotheses.length ? <div className="hypothesis-list">{report.root_cause_hypotheses.map((hypothesis) => (
          <article className="hypothesis-card" key={`${hypothesis.rank}-${hypothesis.cause}`}>
            <div className="hypothesis-number">{hypothesis.rank}</div>
            <div className="hypothesis-body">
              <div className="hypothesis-title-row"><strong>{hypothesis.cause}</strong><span className={`confidence ${hypothesis.confidence}`}>{hypothesis.confidence} confidence</span><span className="unverified-badge"><ShieldAlert size={12} /> UNVERIFIED</span></div>
              {hypothesis.rationale && <p>{hypothesis.rationale}</p>}
              <div className="supporting-row"><span>Supporting incident IDs</span>{hypothesis.supporting_incident_ids.length ? hypothesis.supporting_incident_ids.map((id) => <code key={id}>{id}</code>) : <em>No incident IDs cited</em>}</div>
            </div>
          </article>
        ))}</div> : <div className="empty-inline"><CircleHelp size={16} />No hypotheses were returned. Continue with observable evidence and the investigation steps below.</div>}
      </Panel>

      <div className="report-two-col">
        <Panel className="report-panel">
          <PanelTitle icon={CheckCircle2} title="Investigation steps" subtitle="Safe next checks" count={report.recommended_investigation_steps.length} />
          {report.recommended_investigation_steps.length ? <ol className="numbered-list">{report.recommended_investigation_steps.map((step, index) => <li key={`${index}-${step}`}><span>{String(index + 1).padStart(2, '0')}</span>{step}</li>)}</ol> : <div className="empty-inline">No steps returned.</div>}
        </Panel>
        <Panel className="report-panel">
          <PanelTitle icon={CircleHelp} title="Missing evidence" subtitle="Useful information to collect" count={report.missing_evidence.length} />
          {report.missing_evidence.length ? <ul className="bullet-list">{report.missing_evidence.map((item, index) => <li key={`${index}-${item}`}>{item}</li>)}</ul> : <div className="empty-inline">No missing evidence specified.</div>}
        </Panel>
      </div>

      <div className="report-two-col">
        <RecoveryActions title="Successful actions" icon={ArrowUpRight} items={report.successful_recovery_actions} />
        <RecoveryActions title="Unsuccessful actions" icon={ArrowDownRight} items={report.unsuccessful_recovery_actions} />
      </div>

      <Panel className="evidence-panel">
        <PanelTitle icon={Database} title="Retrieved memories" subtitle={demo ? 'Local fixture memories · not all are relevant support' : 'Hindsight recall results · not all are relevant support'} count={report.retrieved_memories.length} />
        {report.retrieved_memories.length ? <div className="memory-evidence-list">{report.retrieved_memories.map((memory, index) => (
          <div className="memory-evidence" key={`${index}-${memory.incident_id ?? 'memory'}`}>
            <div className="memory-type">{memory.memory_type}</div>
            <p>{memory.text}</p>
            <div className="memory-meta">{memory.incident_id && <code>{memory.incident_id}</code>}{memory.service && <span>{memory.service}</span>}{memory.occurred_at && <span>{formatDate(memory.occurred_at)}</span>}</div>
          </div>
        ))}</div> : <div className="empty-inline">No memories were returned by retrieval.</div>}
        <div className="evidence-distinction"><ShieldCheck size={14} />Retrieved memories are shown for transparency. Similar incidents and hypothesis citations are separately filtered.</div>
      </Panel>
    </div>
  )
}

function DeploymentCorrelation({ report, changes, demo }: { report: IntelligenceReport; changes: string[]; demo: boolean }) {
  const correlations = report.deployment_correlations ?? []
  const historicalMatches = report.similar_incidents.filter((incident) =>
    incident.deployment_changes.length > 0 &&
    incident.match_reasons.some((reason) => /deployment|configuration change/i.test(reason)),
  )
  const title = report.analysis_type === 'what-if' ? 'Proposed change context' : 'Deployment & configuration context'
  return (
    <Panel className="report-panel deployment-correlation">
      <PanelTitle icon={GitBranch} title={title} subtitle="Timestamped event overlap is a lead, not proof of causation" count={correlations.length + changes.length + historicalMatches.length} />
      {correlations.length > 0 && (
        <div className="deployment-correlation-list">
          {correlations.map((match) => (
            <article className="deployment-correlation-item" key={match.deployment.deployment_id}>
              <div className="deployment-correlation-heading">
                <div><strong>{match.deployment.service} · {match.deployment.version}</strong><span>{match.deployment.environment} · deployed {formatDate(match.deployment.occurred_at)} · {match.minutes_before_incident} min before incident</span></div>
                <div className="deployment-correlation-tags">
                  <span>{match.correlation_type === 'same_service' ? 'SAME SERVICE' : 'RELATED SERVICE'}</span>
                  {match.deployment.is_demo && <span className="demo-tag">SEEDED DEMO</span>}
                </div>
              </div>
              <p>{match.explanation}</p>
              {match.deployment.commit_id && <code>{match.deployment.commit_id}</code>}
              <small>{match.deployment.status} · Temporal overlap detected; requires further investigation.</small>
            </article>
          ))}
        </div>
      )}
      {changes.length > 0 && (
        <div className="deployment-context-group">
          <strong>{report.analysis_type === 'what-if' ? 'Proposed changes in this scenario' : 'Changes supplied for this investigation'}</strong>
          <ul>{changes.map((change, index) => <li key={`${index}-${change}`}>{change}</li>)}</ul>
        </div>
      )}
      {historicalMatches.length > 0 ? (
        <div className="deployment-history-list">
          {historicalMatches.map((incident) => (
            <article key={incident.incident_id} className="deployment-history-item">
              <div><strong>{incident.title}</strong><span>{incident.incident_id} · {incident.service} · incident recorded {formatDate(incident.occurred_at)}</span></div>
              <ul>{incident.deployment_changes.map((change, index) => <li key={`${index}-${change}`}>{change}</li>)}</ul>
              <div className="reason-list">{incident.match_reasons.filter((reason) => /deployment|configuration change/i.test(reason)).map((reason) => <span key={reason}>{reason}</span>)}</div>
              <small>The timestamp above is the incident record date; deployment event times are not available.</small>
            </article>
          ))}
        </div>
      ) : correlations.length === 0 && <div className="empty-inline">{changes.length ? 'No timestamped deployment event matched the affected services and configured correlation window.' : 'No matching deployment event was found in the configured correlation window.'}</div>}
      {(correlations.length > 0 || historicalMatches.length > 0) && <div className="honesty-note"><ShieldAlert size={14} />Temporal overlap is not causation. Validate the deploy, incident timeline, and service telemetry before drawing conclusions.</div>}
      {demo && <div className="honesty-note"><ShieldAlert size={14} />Seeded scenario context is illustrative and not a production deployment record.</div>}
    </Panel>
  )
}

function PanelTitle({
  icon: Icon,
  title,
  subtitle,
  count,
}: {
  icon: LucideIcon
  title: string
  subtitle: string
  count: number
}) {
  return <div className="panel-heading report-panel-title"><div className="panel-title-group"><div className="panel-title-icon"><Icon size={16} /></div><div><h3>{title}</h3><p>{subtitle}</p></div></div><span className="count-badge">{count}</span></div>
}

function RecoveryActions({
  title,
  icon: Icon,
  items,
}: {
  title: string
  icon: LucideIcon
  items: IntelligenceReport['successful_recovery_actions']
}) {
  return <Panel className="report-panel"><PanelTitle icon={Icon} title={title} subtitle="Historical actions only · not instructions" count={items.length} />{items.length ? <div className="action-evidence-list">{items.map((item, index) => <div className="action-evidence" key={`${index}-${item.incident_id}`}><div><strong>{item.action}</strong><span>{item.incident_id} · {item.service}</span></div><span className={`step-outcome ${item.outcome}`}>{item.outcome}</span></div>)}</div> : <div className="empty-inline">No classified historical actions returned.</div>}</Panel>
}

function OrganizationalMemory() {
  const { latestReport, latestReportIsDemo } = useWorkspace()
  if (!latestReport) return <Panel><EmptyState icon={Network} title="No relationship view yet">Run an investigation first. This screen only visualizes similar incidents returned by the backend; it does not infer extra links.<Link className="button button-primary" to="/investigate">Open investigation <ArrowRight size={15} /></Link></EmptyState></Panel>
  return (
    <div className="stack-lg">
      <div className="relationship-disclaimer"><Network size={17} /><div><strong>{latestReportIsDemo ? 'Local demo fixture relationships' : 'Backend-returned similarity links'}</strong><span>{latestReportIsDemo ? 'All sample links are illustrative fixture data, not actual Hindsight graph edges.' : 'Lines below mean the API returned these incidents in the similar_incidents list for the latest analysis. They are not a full memory graph.'}</span></div><Link className="quiet-link" to="/investigate">Run new analysis <ArrowRight size={14} /></Link></div>
      <KnowledgeGraph report={latestReport} demo={latestReportIsDemo} />
      <Panel>
        <PanelTitle icon={Database} title="Retrieved memory records" subtitle="Displayed separately from similarity relationships" count={latestReport.retrieved_memories.length} />
        {latestReport.retrieved_memories.length ? <div className="memory-evidence-list">{latestReport.retrieved_memories.map((memory, index) => <div className="memory-evidence" key={`${index}-${memory.incident_id}`}><div className="memory-type">{memory.memory_type}</div><p>{memory.text}</p><div className="memory-meta">{memory.incident_id && <code>{memory.incident_id}</code>}{memory.service && <span>{memory.service}</span>}</div></div>)}</div> : <EmptyState icon={Database} title="No retrieved records">No memory records were returned for this analysis.</EmptyState>}
      </Panel>
    </div>
  )
}

function KnowledgeGraph({ report, demo }: { report: IntelligenceReport; demo: boolean }) {
  const [focus, setFocus] = useState('current')
  const peers = report.similar_incidents.slice(0, 5)
  const peerIds = new Set(peers.map((incident) => incident.incident_id))
  const hypotheses = report.root_cause_hypotheses
    .filter((hypothesis) =>
      hypothesis.supporting_incident_ids.some((incidentId) => peerIds.has(incidentId)),
    )
    .slice(0, 4)
  const actions = [
    ...report.successful_recovery_actions,
    ...report.unsuccessful_recovery_actions,
  ]
    .filter((action) => peerIds.has(action.incident_id))
    .slice(0, 5)
  const graphNodes = [
    {
      id: 'current',
      label: report.service,
      type: 'current',
      x: 50,
      y: 48,
      detail: 'Current investigation anchor.',
    },
    ...peers.map((incident, index) => ({
      id: incident.incident_id,
      label: incident.service,
      type: 'incident',
      x: 15,
      y: peers.length === 1 ? 34 : 12 + index * (46 / (peers.length - 1)),
      detail: `${incident.title} · ${incident.match_reasons.join('; ')}`,
    })),
    ...hypotheses.map((hypothesis, index) => ({
      id: `cause-${hypothesis.rank}`,
      label: hypothesis.cause,
      type: 'cause',
      x: 85,
      y: 12 + index * 16,
      detail: `${hypothesis.confidence} confidence · ${hypothesis.rationale ?? 'No rationale returned.'}`,
    })),
    ...actions.map((action, index) => ({
      id: `action-${index}`,
      label: action.action,
      type: 'action',
      x: 30 + (index % 3) * 20,
      y: 88 + Math.floor(index / 3) * 9,
      detail: `${action.outcome} · ${action.incident_id} · ${action.service}`,
    })),
  ]
  const links: { from: string; to: string }[] = peers.map((incident) => ({
    from: 'current',
    to: incident.incident_id,
  }))
  for (const hypothesis of hypotheses) {
    for (const incidentId of hypothesis.supporting_incident_ids) {
      if (peerIds.has(incidentId)) {
        links.push({
          from: incidentId,
          to: `cause-${hypothesis.rank}`,
        })
      }
    }
  }
  actions.forEach((action, index) => {
    links.push({ from: action.incident_id, to: `action-${index}` })
  })

  const selected = graphNodes.find((node) => node.id === focus) ?? graphNodes[0]
  const nodeDescription =
    selected.type === 'current'
      ? 'Investigation anchor'
      : selected.type === 'incident'
        ? demo
          ? 'Shared service/dependency in seeded records'
          : 'Similar incident returned by analysis'
        : selected.type === 'cause'
          ? 'Hypothesis with cited incident IDs'
          : 'Classified recovery action tied to an incident'

  return (
    <Panel className="knowledge-graph-panel">
      <div className="panel-heading">
        <div>
          <h3>Evidence relationship graph</h3>
          <p>Inspect only relationships supported by this analysis response.</p>
        </div>
        <span className="subtle-badge">{demo ? 'SEEDED WALKTHROUGH' : 'ANALYSIS EVIDENCE'}</span>
      </div>
      {graphNodes.length > 1 ? (
        <div className="knowledge-graph-layout">
          <div className="knowledge-graph-stage">
            <svg viewBox="0 0 100 104" role="img" aria-label="Interactive evidence relationship graph">
              {links.map((link, index) => {
                const from = graphNodes.find((node) => node.id === link.from)
                const to = graphNodes.find((node) => node.id === link.to)
                return from && to ? (
                  <line
                    key={`${link.from}-${link.to}-${index}`}
                    x1={from.x}
                    y1={from.y}
                    x2={to.x}
                    y2={to.y}
                    className="knowledge-edge"
                  />
                ) : null
              })}
              {graphNodes.map((node) => (
                <g
                  key={node.id}
                  role="button"
                  tabIndex={0}
                  aria-label={`Inspect ${node.type}: ${node.label}`}
                  aria-pressed={focus === node.id}
                  className="knowledge-node"
                  onClick={() => setFocus(node.id)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault()
                      setFocus(node.id)
                    }
                  }}
                >
                  <circle
                    cx={node.x}
                    cy={node.y}
                    r={focus === node.id ? 5.5 : 4}
                    className={`knowledge-${node.type} ${focus === node.id ? 'focused' : ''}`}
                  />
                  <text x={node.x} y={node.y + 8} textAnchor="middle">
                    {node.label.length > 17 ? `${node.label.slice(0, 15)}…` : node.label}
                  </text>
                </g>
              ))}
            </svg>
            <div className="knowledge-legend">
              <span><i className="k-current" />Investigation</span>
              <span><i className="k-incident" />Similar incident</span>
              <span><i className="k-cause" />Hypothesis</span>
              <span><i className="k-action" />Recovery action</span>
            </div>
          </div>
          <aside className="knowledge-inspector" aria-live="polite">
            <span className="eyebrow">SELECTED EVIDENCE</span>
            <h4>{selected.label}</h4>
            <span className="knowledge-type">{selected.type}</span>
            <p>{selected.detail}</p>
            <small>{nodeDescription}</small>
          </aside>
        </div>
      ) : (
        <EmptyState icon={Network} title="No connected evidence returned">
          The graph stays empty until the analysis returns linked incidents, cited hypotheses, or classified actions.
        </EmptyState>
      )}
      <div className="honesty-note">
        <ShieldAlert size={14} />
        Lines represent returned similarity, cited incident IDs, or action-to-incident references. Retrieved memories are shown separately, not assumed to be related.
      </div>
    </Panel>
  )
}

function ScenarioImpactGraph({ report, relatedServices }: { report: IntelligenceReport; relatedServices: string[] }) {
  const services = [...new Set([report.service, ...relatedServices, ...report.similar_incidents.map((item) => item.service)].filter(Boolean))].slice(0, 9)
  const [selected, setSelected] = useState(report.service)
  const cx = 310, cy = 145
  const nodes = services.map((service, index) => {
    if (index === 0) return { service, x: cx, y: cy, kind: 'scenario target' }
    const angle = (Math.PI * 2 * (index - 1)) / Math.max(services.length - 1, 1) - Math.PI / 2
    const related = relatedServices.includes(service)
    return { service, x: cx + Math.cos(angle) * 205, y: cy + Math.sin(angle) * 105, kind: related ? 'user-declared dependency' : 'historical incident service' }
  })
  const active = nodes.find((node) => node.service === selected) || nodes[0]
  return <Panel className="scenario-impact-panel">
    <div className="panel-heading"><div><h3>Scenario impact map</h3><p>Explore which services are in scope and which appear in retrieved incident history</p></div><span className="subtle-badge">EXPLORATORY</span></div>
    <div className="scenario-graph-wrap"><svg viewBox="0 0 620 290" role="img" aria-label="Scenario impact map connecting the target service to related and historical services">
      {nodes.slice(1).map((node) => <line key={`edge-${node.service}`} x1={cx} y1={cy} x2={node.x} y2={node.y} className={node.kind === 'user-declared dependency' ? 'scenario-edge declared' : 'scenario-edge historical'} />)}
      {nodes.map((node,index) => <g key={node.service} className={`scenario-node ${selected === node.service ? 'selected' : ''}`} onClick={() => setSelected(node.service)} role="button" tabIndex={0} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') setSelected(node.service) }}><circle cx={node.x} cy={node.y} r={index === 0 ? 38 : 29}/><text x={node.x} y={node.y + 4} textAnchor="middle">{node.service.length > 13 ? `${node.service.slice(0,11)}…` : node.service}</text></g>)}
    </svg></div>
    <div className="scenario-graph-legend"><span><i className="declared"/>User-declared relationship</span><span><i className="historical"/>Service present in similar incidents</span></div>
    <div className="scenario-node-detail"><span>{active.kind}</span><strong>{active.service}</strong><p>{active.service === report.service ? 'This is the service directly affected by the proposed scenario.' : active.kind === 'user-declared dependency' ? 'This relationship came from the services you entered; it has not been independently verified.' : `This service appears in ${report.similar_incidents.filter((item) => item.service === active.service).length} retrieved similar incident(s). This is historical association, not proof of impact.`}</p></div>
    <div className="honesty-note"><ShieldAlert size={14}/>This map visualizes declared scope and historical associations only. It does not predict blast radius, traffic propagation, or production impact.</div>
  </Panel>
}

function WhatIfLab() {
  const { demoMode, setLatestReport, setLatestReportIsDemo } = useWorkspace()
  const [form, setForm] = useState({ service: '', scenario: '', related_services: '', deployment_changes: '' })
  const [report, setReport] = useState<IntelligenceReport | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const update = (key: keyof typeof form, value: string) => setForm((current) => ({ ...current, [key]: value }))
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setBusy(true)
    setError('')
    setReport(null)
    try {
      const result = demoMode
        ? makeDemoReport(form.service.trim(), form.scenario.trim(), 'what-if')
        : await api.whatIf({
            service: form.service.trim(),
            scenario: form.scenario.trim(),
            related_services: splitList(form.related_services),
            deployment_changes: splitList(form.deployment_changes),
          })
      setReport(result)
      setLatestReport(result)
      setLatestReportIsDemo(demoMode)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Scenario analysis failed.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="whatif-layout">
      <Panel className="whatif-form-panel">
        <div className="panel-heading"><div><h3>Explore a change scenario</h3><p>{demoMode ? 'Local fixture context only; the scenario is not sent or retained.' : 'Hindsight retrieves context; the scenario is not retained as an incident.'}</p></div><div className="scenario-icon"><FlaskConical size={18} /></div></div>
        {demoMode && <div className="demo-inline"><Sparkles size={15} />Local fixture preview; no API request or memory write occurs.</div>}
        {error && <InlineError message={error} />}
        <form className="stack-md" onSubmit={(event) => void submit(event)}>
          <FormField label="Affected service"><input required minLength={2} maxLength={100} value={form.service} onChange={(e) => update('service', e.target.value)} placeholder="payments-api" /></FormField>
          <FormField label="What are you considering?"><textarea required minLength={5} maxLength={4000} rows={5} value={form.scenario} onChange={(e) => update('scenario', e.target.value)} placeholder="What if the connection pool limit is reduced during peak traffic?" /></FormField>
          <FormField label="Related services"><input value={form.related_services} onChange={(e) => update('related_services', e.target.value)} placeholder="checkout, postgres" /></FormField>
          <FormField label="Proposed deployment / config changes"><textarea rows={2} value={form.deployment_changes} onChange={(e) => update('deployment_changes', e.target.value)} placeholder="Describe the planned change" /></FormField>
          <button type="submit" className="button button-primary button-wide" disabled={busy}>{busy ? <><LoaderCircle className="spin" size={17} /> Exploring scenario…</> : <><FlaskConical size={17} /> Run what-if analysis</>}</button>
        </form>
        <div className="whatif-warning"><AlertCircle size={15} />Exploratory decision support. Not a validated prediction or an instruction to change production.</div>
      </Panel>
      <div className="whatif-results">
        {busy ? <Panel><LoadingBlock title="Exploring historical context" detail="Retrieving relevant memories and preparing an exploratory analysis." /></Panel>
          : report ? <><ScenarioImpactGraph report={report} relatedServices={splitList(form.related_services)} /><ReportView report={report} demo={demoMode} deploymentChanges={splitList(form.deployment_changes)} /></>
            : <Panel><EmptyState icon={FlaskConical} title="Scenario analysis appears here">Compare a proposed change with relevant history, then review uncertainty and missing evidence before deciding.</EmptyState></Panel>}
      </div>
    </div>
  )
}

function DeploymentManager() {
  const [events, setEvents] = useState<DeploymentEvent[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [filters, setFilters] = useState({ service: '', environment: '', since: '', until: '' })
  const [form, setForm] = useState({
    service: '',
    environment: 'production',
    version: '',
    occurred_at: toDateTimeLocal(new Date().toISOString()),
    status: 'succeeded' as DeploymentEvent['status'],
    commit_id: '',
    description: '',
  })

  const reload = useCallback(() => {
    setLoading(true)
    const since = filters.since ? new Date(filters.since).toISOString() : undefined
    const until = filters.until ? new Date(filters.until).toISOString() : undefined
    void api.listDeployments({
      service: filters.service.trim() || undefined,
      environment: filters.environment.trim() || undefined,
      since,
      until,
      limit: 100,
    })
      .then((page) => {
        setEvents(page.items)
        setTotal(page.total)
        setLoadError('')
      })
      .catch((reason: unknown) => setLoadError(reason instanceof Error ? reason.message : 'Could not load deployment events.'))
      .finally(() => setLoading(false))
  }, [filters])
  useEffect(() => reload(), [reload])

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await api.createDeployment({
        service: form.service.trim(),
        environment: form.environment.trim(),
        version: form.version.trim(),
        occurred_at: new Date(form.occurred_at).toISOString(),
        status: form.status,
        commit_id: form.commit_id.trim() || null,
        description: form.description.trim() || null,
        metadata: {},
        is_demo: false,
      }, crypto.randomUUID())
      setNotice('Deployment event saved to persistent SQLite history.')
      setForm((current) => ({ ...current, version: '', commit_id: '', description: '' }))
      reload()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Deployment event could not be saved.')
    } finally {
      setBusy(false)
    }
  }

  const applyFilters = (event: FormEvent) => {
    event.preventDefault()
    reload()
  }

  return (
    <div className="deployments-layout">
      <Panel className="deployment-create-panel">
        <div className="panel-heading"><div><h3>Record deployment event</h3><p>Only add events you can verify; demo records are seeded separately.</p></div><span className="step-number">01</span></div>
        {error && <InlineError message={error} />}
        {notice && <Notice message={notice} />}
        <form className="stack-md" onSubmit={(event) => void submit(event)}>
          <FormField label="Service identifier"><input required minLength={2} maxLength={100} pattern="[A-Za-z0-9][A-Za-z0-9._:-]{1,99}" value={form.service} onChange={(event) => setForm({ ...form, service: event.target.value })} placeholder="payments-api" /></FormField>
          <div className="form-grid">
            <FormField label="Environment"><input required minLength={2} maxLength={80} value={form.environment} onChange={(event) => setForm({ ...form, environment: event.target.value })} placeholder="production" /></FormField>
            <FormField label="Version / release"><input required minLength={1} maxLength={160} value={form.version} onChange={(event) => setForm({ ...form, version: event.target.value })} placeholder="2026.12.19-3" /></FormField>
          </div>
          <div className="form-grid">
            <FormField label="Deployment timestamp"><input required type="datetime-local" value={form.occurred_at} onChange={(event) => setForm({ ...form, occurred_at: event.target.value })} /></FormField>
            <FormField label="Deployment status"><select value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value as DeploymentEvent['status'] })}><option value="succeeded">Succeeded</option><option value="failed">Failed</option><option value="rolled_back">Rolled back</option><option value="in_progress">In progress</option></select></FormField>
          </div>
          <FormField label="Commit identifier · optional"><input maxLength={128} value={form.commit_id} onChange={(event) => setForm({ ...form, commit_id: event.target.value })} placeholder="Known commit SHA or release reference" /></FormField>
          <FormField label="Description · optional"><textarea maxLength={2000} rows={3} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} placeholder="Verified scope or configuration notes" /></FormField>
          <button type="submit" className="button button-primary button-wide" disabled={busy}>{busy ? <><LoaderCircle className="spin" size={16} />Saving event…</> : <><Plus size={16} />Save deployment event</>}</button>
        </form>
        <div className="evidence-distinction"><ShieldCheck size={14} />Deployment overlap can guide investigation; it never establishes causation by itself.</div>
      </Panel>

      <Panel className="deployment-list-panel">
        <div className="panel-heading"><div><h3>Deployment timeline</h3><p>{loading ? 'Loading persistent records…' : `${events.length} shown · ${total} total`}</p></div><button type="button" className="button button-secondary" onClick={reload} disabled={loading}><RefreshCw size={14} />Refresh</button></div>
        <form className="deployment-filters" onSubmit={applyFilters}>
          <FormField label="Service"><input value={filters.service} onChange={(event) => setFilters({ ...filters, service: event.target.value })} placeholder="Any service" /></FormField>
          <FormField label="Environment"><input value={filters.environment} onChange={(event) => setFilters({ ...filters, environment: event.target.value })} placeholder="Any environment" /></FormField>
          <FormField label="From"><input type="datetime-local" value={filters.since} onChange={(event) => setFilters({ ...filters, since: event.target.value })} /></FormField>
          <FormField label="To"><input type="datetime-local" value={filters.until} onChange={(event) => setFilters({ ...filters, until: event.target.value })} /></FormField>
          <button type="submit" className="button button-primary"><Filter size={14} />Apply filters</button>
        </form>
        {loadError && <InlineError message={loadError} onRetry={reload} />}
        {loading ? <LoadingLine label="Loading deployment events…" />
          : events.length ? <div className="deployment-event-list">{events.map((item) => (
            <article className="deployment-event-card" key={item.deployment_id}>
              <div className="deployment-event-mark"><Rocket size={16} /></div>
              <div className="deployment-event-main">
                <div className="deployment-event-title"><strong>{item.service} · {item.version}</strong><span className={`deployment-state ${item.status}`}>{item.status.replace('_', ' ')}</span></div>
                <div className="deployment-event-meta"><span>{item.environment}</span><span>{formatTimestamp(item.occurred_at)}</span><code>{item.deployment_id}</code>{item.commit_id && <code>{item.commit_id}</code>}</div>
                {item.description && <p>{item.description}</p>}
              </div>
              {item.is_demo && <span className="demo-tag">SEEDED DEMO</span>}
            </article>
          ))}</div>
            : <EmptyState icon={Rocket} title="No deployment events match">Clear the filters or record a verified event. Seeded demo events are clearly labeled.</EmptyState>}
      </Panel>
    </div>
  )
}

function OutcomeReview() {
  const location = useLocation()
  const { demoMode, demoIncidents, demoOutcomes, setDemoOutcomes } = useWorkspace()
  const [apiIncidents, setApiIncidents] = useState<Incident[]>([])
  const [apiOutcomes, setApiOutcomes] = useState<ReviewedOutcome[]>([])
  const [apiInvestigations, setApiInvestigations] = useState<InvestigationRecord[]>([])
  const [incidentInvestigations, setIncidentInvestigations] = useState<InvestigationRecord[]>([])
  const [loadedLive, setLoadedLive] = useState(false)
  const [loadError, setLoadError] = useState('')
  const requestedIncidentId = new URLSearchParams(location.search).get('incident_id') ?? ''
  const requestedInvestigationId = new URLSearchParams(location.search).get('investigation_id') ?? ''
  const [selectedId, setSelectedId] = useState(requestedIncidentId)
  const [selectedInvestigationId, setSelectedInvestigationId] = useState(requestedInvestigationId)
  const [form, setForm] = useState({ reviewed_root_cause: '', resolution_action: '', outcome: 'successful' as 'successful' | 'unsuccessful', notes: '' })
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const incidents = demoMode ? demoIncidents : apiIncidents
  const incidentOptions = useMemo(() => {
    if (demoMode) return incidents.map((incident) => ({ id: incident.incident_id, title: incident.title }))
    const options = new Map(incidents.map((incident) => [incident.incident_id, incident.title]))
    for (const item of apiInvestigations) {
      if (item.incident_id) options.set(item.incident_id, item.incident_context?.title || `${item.report.service} investigation`)
    }
    return Array.from(options, ([id, title]) => ({ id, title }))
  }, [apiInvestigations, demoMode, incidents])
  const loading = !demoMode && !loadedLive
  useEffect(() => {
    if (demoMode) return
    Promise.all([api.listIncidents(), api.listOutcomes({ limit: 50 }), api.listInvestigations({ limit: 100 })])
      .then(([incidentPage, outcomePage, investigationPage]) => {
        setApiIncidents(incidentPage.items)
        setApiOutcomes(outcomePage.items)
        setApiInvestigations(investigationPage.items)
        setLoadError('')
        setSelectedId((current) => current || requestedIncidentId || incidentPage.items[0]?.incident_id || investigationPage.items.find((item) => item.incident_id)?.incident_id || '')
      })
      .catch((reason: unknown) => setLoadError(reason instanceof Error ? reason.message : 'Could not load outcome history.'))
      .finally(() => setLoadedLive(true))
  }, [demoMode, requestedIncidentId])

  useEffect(() => {
    if (demoMode || !selectedId) return
    void api.listIncidentInvestigations(selectedId)
      .then((page) => {
        setIncidentInvestigations(page.items)
        setSelectedInvestigationId((current) => page.items.some((item) => item.investigation_id === current) ? current : '')
      })
      .catch((reason: unknown) => {
        setLoadError(reason instanceof Error ? reason.message : 'Could not load linked investigations.')
      })
  }, [demoMode, selectedId])

  const saveOutcome = async () => {
    if (!selectedId) return
    setBusy(true)
    setError('')
    setNotice('')
    const body = {
      reviewed_root_cause: form.reviewed_root_cause.trim(),
      resolution_action: form.resolution_action.trim(),
      outcome: form.outcome,
      notes: form.notes.trim() || undefined,
      investigation_id: selectedInvestigationId || undefined,
    }
    try {
      const result: ReviewedOutcome = demoMode
        ? {
            outcome_id: `LOCAL-${Date.now()}`,
            incident_id: selectedId,
            ...body,
            notes: body.notes ?? null,
            investigation_id: selectedInvestigationId || null,
            created_at: new Date().toISOString(),
            hindsight_retention_status: 'pending',
          }
        : await api.recordOutcome(selectedId, body, idempotencyKey)
      if (demoMode) setDemoOutcomes([result, ...demoOutcomes])
      else {
        const page = await api.listOutcomes({ limit: 50 })
        setApiOutcomes(page.items)
        setIdempotencyKey(crypto.randomUUID())
      }
      setNotice(demoMode
        ? 'Saved to Local Demo Mode only. No Hindsight write occurred.'
        : `Review submitted (${result.outcome_id}); Hindsight retention status: ${result.hindsight_retention_status}.`)
      setForm({ reviewed_root_cause: '', resolution_action: '', outcome: 'successful', notes: '' })
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Outcome could not be recorded.')
    } finally {
      setBusy(false)
    }
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    void saveOutcome()
  }
  const visibleOutcomes = demoMode ? demoOutcomes : apiOutcomes

  return (
    <div className="outcome-layout">
      <Panel className="outcome-form-panel">
        <div className="human-review-callout"><div className="review-icon"><ShieldCheck size={19} /></div><div><strong>Human-reviewed learning event</strong><span>This records an engineer’s reviewed cause and action outcome separately from the original incident.</span></div></div>
        {demoMode && <div className="demo-inline"><Sparkles size={15} />Local-only review preview. No backend or Hindsight write occurs.</div>}
        {!demoMode && loadError && <InlineError message={loadError} />}
        {error && <InlineError message={error} onRetry={() => void saveOutcome()} />}
        {notice && <Notice message={notice} />}
        <form className="stack-md" onSubmit={(event) => void submit(event)}>
          <FormField label="Incident to review"><select required value={selectedId} onChange={(e) => { setSelectedId(e.target.value); setIdempotencyKey(crypto.randomUUID()) }} disabled={loading || !incidentOptions.length}><option value="">Select an incident…</option>{incidentOptions.map((incident) => <option key={incident.id} value={incident.id}>{incident.id} · {incident.title}</option>)}</select></FormField>
          {!demoMode && <FormField label="Investigation to associate · optional"><select value={selectedInvestigationId} onChange={(e) => { setSelectedInvestigationId(e.target.value); setIdempotencyKey(crypto.randomUUID()) }}><option value="">No specific investigation</option>{incidentInvestigations.map((item) => <option key={item.investigation_id} value={item.investigation_id}>{formatDate(item.created_at)} · {item.report.service} · {item.investigation_id.slice(0, 8)}</option>)}</select></FormField>}
          <FormField label="Reviewed root cause"><textarea required minLength={3} maxLength={2000} rows={3} value={form.reviewed_root_cause} onChange={(e) => { setForm({ ...form, reviewed_root_cause: e.target.value }); setIdempotencyKey(crypto.randomUUID()) }} placeholder="What did the engineer confirm after investigation?" /></FormField>
          <FormField label="Resolution action"><textarea required minLength={3} maxLength={1000} rows={3} value={form.resolution_action} onChange={(e) => { setForm({ ...form, resolution_action: e.target.value }); setIdempotencyKey(crypto.randomUUID()) }} placeholder="What action was taken?" /></FormField>
          <fieldset className="outcome-choice"><legend>Action outcome</legend><label className={form.outcome === 'successful' ? 'chosen success' : ''}><input type="radio" name="outcome" value="successful" checked={form.outcome === 'successful'} onChange={() => { setForm({ ...form, outcome: 'successful' }); setIdempotencyKey(crypto.randomUUID()) }} /><CheckCircle2 size={16} />Successful</label><label className={form.outcome === 'unsuccessful' ? 'chosen failed' : ''}><input type="radio" name="outcome" value="unsuccessful" checked={form.outcome === 'unsuccessful'} onChange={() => { setForm({ ...form, outcome: 'unsuccessful' }); setIdempotencyKey(crypto.randomUUID()) }} /><AlertCircle size={16} />Unsuccessful</label></fieldset>
          <FormField label="Review notes · optional"><textarea rows={2} maxLength={4000} value={form.notes} onChange={(e) => { setForm({ ...form, notes: e.target.value }); setIdempotencyKey(crypto.randomUUID()) }} placeholder="Context, validation, follow-up…" /></FormField>
          <button type="submit" className="button button-primary button-wide" disabled={busy || loading || !incidents.length}>{busy ? <><LoaderCircle className="spin" size={17} /> Recording review…</> : <><Send size={16} />{demoMode ? 'Save local demo review' : 'Record reviewed outcome'}</>}</button>
        </form>
        <div className="evidence-distinction"><Database size={14} />{demoMode ? 'This local preview is not written to SQLite or Hindsight.' : 'Live reviews are appended to SQLite and retained as a separate document in the existing Hindsight bank.'}</div>
      </Panel>
      <Panel className="review-history-panel">
        <div className="panel-heading"><div><h3>Recent reviewed outcomes</h3><p>{demoMode ? 'Fixture / local preview events' : 'Persistent records returned by the backend'}</p></div><span className="subtle-badge">{demoMode ? 'DEMO' : 'SQLITE + HINDSIGHT'}</span></div>
        {loadError && !loadedLive && <InlineError message={loadError} />}
        {visibleOutcomes.length ? <div className="review-list">{visibleOutcomes.map((item) => <ReviewCard key={item.outcome_id} outcome={item} demo={demoMode} />)}</div> : <EmptyState icon={BookOpen} title="No reviewed outcomes">A review appears here after a successful backend submission.</EmptyState>}
      </Panel>
    </div>
  )
}

function ReviewCard({ outcome, demo }: { outcome: ReviewedOutcome; demo: boolean }) {
  return <article className="review-card"><div className="review-card-top"><span className={`review-result ${outcome.outcome}`}>{demo ? 'LOCAL PREVIEW' : outcome.outcome}</span><span>{formatDate(outcome.created_at)}</span></div><strong>{outcome.reviewed_root_cause}</strong><p>{outcome.resolution_action}</p><div className="review-card-bottom"><code>{outcome.incident_id}</code>{!demo && <span className={`retention ${outcome.hindsight_retention_status}`}>{outcome.hindsight_retention_status === 'retained' ? <Check size={12} /> : <AlertCircle size={12} />}{outcome.hindsight_retention_status} in Hindsight</span>}{demo && <span className="demo-tag">FIXTURE / SESSION ONLY</span>}{outcome.investigation_id && <Link className="quiet-link" to={`/investigations/${encodeURIComponent(outcome.investigation_id)}`}>Open investigation <ArrowRight size={12} /></Link>}</div></article>
}

function LearningHistory() {
  const navigate = useNavigate()
  const { setDemoMode } = useWorkspace()
  const [records, setRecords] = useState<InvestigationRecord[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [filters, setFilters] = useState({ query: '', service: '', severity: '', status: '', since: '', until: '' })
  const [appliedFilters, setAppliedFilters] = useState(filters)
  const [offset, setOffset] = useState(0)
  const pageSize = 25
  const reload = useCallback(() => {
    setLoading(true)
    const since = appliedFilters.since ? new Date(appliedFilters.since).toISOString() : undefined
    const until = appliedFilters.until ? new Date(appliedFilters.until).toISOString() : undefined
    void api.listInvestigations({
      query: appliedFilters.query.trim() || undefined,
      service: appliedFilters.service.trim() || undefined,
      severity: appliedFilters.severity || undefined,
      status: appliedFilters.status || undefined,
      since,
      until,
      limit: pageSize,
      offset,
    })
      .then((page) => {
        setRecords(page.items)
        setTotal(page.total)
        setError('')
      })
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : 'Could not load persistent investigation history.'))
      .finally(() => setLoading(false))
  }, [appliedFilters, offset])
  useEffect(() => reload(), [reload])
  const applyFilters = (event: FormEvent) => {
    event.preventDefault()
    setOffset(0)
    setAppliedFilters(filters)
  }
  const clearFilters = () => {
    const cleared = { query: '', service: '', severity: '', status: '', since: '', until: '' }
    setFilters(cleared)
    setOffset(0)
    setAppliedFilters(cleared)
  }
  return (
    <div className="stack-lg">
      <div className="persistence-callout"><Database size={16} /><span>Investigation reports and linked outcomes are read from persistent backend storage.</span></div>
      <div className="metric-grid three">
        <MetricCard label="Saved investigations" value={loading ? '…' : error ? '—' : total} note="Persistent SQLite records" icon={Layers3} />
        <MetricCard label="Shown in this view" value={loading ? '…' : records.length} note="After applied filters" icon={Filter} accent="sage" />
        <MetricCard label="Recorded outcomes" value={loading ? '…' : records.reduce((count, item) => count + item.outcomes.length, 0)} note="Linked to saved investigations" icon={BookOpen} accent="teal" />
      </div>
      <Panel>
        <div className="panel-heading history-title-row"><div><h3>Investigation history</h3><p>{loading ? 'Loading persistent records…' : `${records.length} shown · ${total} total`}</p></div><div className="history-heading-actions"><button type="button" className="button button-secondary" onClick={reload} disabled={loading}><RefreshCw size={14} />Refresh</button><Link className="quiet-link" to="/investigate">New investigation <ArrowRight size={14} /></Link></div></div>
        <form className="history-filters" onSubmit={applyFilters}>
          <FormField label="Search"><input value={filters.query} onChange={(event) => setFilters({ ...filters, query: event.target.value })} placeholder="Incident, symptom, service…" /></FormField>
          <FormField label="Service"><input value={filters.service} onChange={(event) => setFilters({ ...filters, service: event.target.value })} placeholder="Any service" /></FormField>
          <FormField label="Severity"><select value={filters.severity} onChange={(event) => setFilters({ ...filters, severity: event.target.value })}><option value="">All severities</option><option value="critical">Critical</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option><option value="unknown">Not specified</option></select></FormField>
          <FormField label="Status"><select value={filters.status} onChange={(event) => setFilters({ ...filters, status: event.target.value })}><option value="">All statuses</option><option value="completed">Completed</option></select></FormField>
          <FormField label="From"><input type="datetime-local" value={filters.since} onChange={(event) => setFilters({ ...filters, since: event.target.value })} /></FormField>
          <FormField label="To"><input type="datetime-local" value={filters.until} onChange={(event) => setFilters({ ...filters, until: event.target.value })} /></FormField>
          <div className="history-filter-actions"><button type="submit" className="button button-primary"><Filter size={14} />Apply</button><button type="button" className="button button-secondary" onClick={clearFilters}>Clear</button></div>
        </form>
        {error && <InlineError message={error} onRetry={reload} />}
        {loading ? <LoadingLine label="Loading saved reports…" /> : records.length ? (
          <div className="investigation-history-list">
            {records.map((record) => {
              const context = record.incident_context
              const leadingHypothesis = record.report.root_cause_hypotheses[0]
              const rootCauseSummary = context?.confirmed_root_cause
                ? `Confirmed: ${context.confirmed_root_cause}`
                : leadingHypothesis
                  ? `Unverified: ${leadingHypothesis.cause}`
                  : 'No root-cause hypothesis returned'
              return <article className="investigation-history-card" key={record.investigation_id}>
                <div className="investigation-history-main">
                  <div className="investigation-history-meta"><span>{formatTimestamp(record.created_at)}</span><span className={`severity-label ${record.severity}`}>{record.severity}</span><span className="deployment-state completed">completed</span>{record.is_demo && <span className="demo-tag">SEEDED DEMO</span>}</div>
                  <h3>{context?.title || `${record.report.service} investigation`}</h3>
                  <div className="investigation-history-identifiers">{context?.incident_id && <code>{context.incident_id}</code>}<span>{record.report.service}</span><code>{record.investigation_id}</code></div>
                  <p className={leadingHypothesis && !context?.confirmed_root_cause ? 'unverified-summary' : ''}>{rootCauseSummary}</p>
                  <div className="investigation-history-outcomes">{record.outcomes.length ? record.outcomes.map((outcome) => <span key={outcome.outcome_id}>{outcome.outcome} resolution · Hindsight {outcome.hindsight_retention_status}</span>) : <span>No reviewed outcome recorded</span>}</div>
                </div>
                <div className="investigation-history-actions">
                  <Link className="button button-secondary" to={`/investigations/${encodeURIComponent(record.investigation_id)}`}>Open report <ArrowRight size={14} /></Link>
                  <button className="text-button" type="button" onClick={() => { if (record.is_demo) setDemoMode(true); navigate('/investigate', { state: { incidentContext: context, ...(record.is_demo && context?.incident_id ? { demoScenarioId: context.incident_id } : {}) } }) }}>Investigate again <RefreshCw size={13} /></button>
                </div>
              </article>
            })}
          </div>
        ) : <EmptyState icon={Clock3} title={error ? 'History unavailable' : 'No matching investigations'}>{error ? 'Retry the backend history request.' : 'Run a live investigation to populate persistent history.'}</EmptyState>}
        {!loading && total > pageSize && <div className="history-pagination"><span>Showing {offset + 1}–{Math.min(offset + records.length, total)} of {total}</span><div><button className="button button-secondary" type="button" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - pageSize))}>Previous</button><button className="button button-secondary" type="button" disabled={offset + pageSize >= total} onClick={() => setOffset(offset + pageSize)}>Next</button></div></div>}
      </Panel>
      <div className="history-footer"><span>History survives browser refresh and backend restart as long as SQLite storage is persistent.</span><Link className="quiet-link" to="/outcomes">Record a reviewed outcome <ArrowRight size={13} /></Link></div>
    </div>
  )
}

function InvestigationDetail() {
  const { investigationId = '' } = useParams()
  const { setDemoMode } = useWorkspace()
  const [record, setRecord] = useState<InvestigationRecord | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const load = useCallback(() => {
    setLoading(true)
    void api.getInvestigation(investigationId)
      .then((value) => {
        setRecord(value)
        setError('')
      })
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : 'Could not load the saved investigation.'))
      .finally(() => setLoading(false))
  }, [investigationId])
  useEffect(() => load(), [load])
  if (loading) return <Panel><LoadingBlock title="Loading saved investigation" detail="Retrieving the complete report and linked outcome records from the backend." /></Panel>
  if (error || !record) return <Panel><InlineError message={error || 'Investigation not found.'} onRetry={load} /><Link className="button button-secondary" to="/history">Return to history</Link></Panel>
  const context = record.incident_context
  const revisitState = { ...(context ? { incidentContext: context } : {}), ...(record.is_demo && context?.incident_id ? { demoScenarioId: context.incident_id } : {}) }
  return <div className="stack-lg">
    {record.is_demo && <div className="demo-inline"><Sparkles size={15} />Seeded demo investigation. The incident is synthetic; the stored analysis is the backend response.</div>}
    <Panel className="saved-investigation-summary">
      <div className="panel-heading"><div><h3>{context?.title || `${record.report.service} investigation`}</h3><p>{context?.incident_id || 'No incident ID supplied'} · {record.report.service}</p></div><span className="deployment-state completed">{record.status}</span></div>
      <div className="saved-investigation-meta"><span><strong>Severity</strong>{record.severity}</span><span><strong>Occurred</strong>{context ? formatTimestamp(context.occurred_at) : 'Not supplied'}</span><span><strong>Investigated</strong>{formatTimestamp(record.created_at)}</span><span><strong>Hypotheses</strong>{record.report.root_cause_hypotheses.length} unverified</span></div>
      {context?.symptoms && <DetailField label="Original symptoms">{context.symptoms}</DetailField>}
      {context?.related_services.length ? <DetailField label="Related services"><TagList items={context.related_services} /></DetailField> : null}
      <div className="detail-actions">
        <Link className="button button-primary" to="/investigate" state={revisitState} onClick={() => { if (record.is_demo) setDemoMode(true) }}>Investigate again <ArrowRight size={14} /></Link>
        {record.incident_id && <Link className="button button-secondary" to={`/outcomes?incident_id=${encodeURIComponent(record.incident_id)}&investigation_id=${encodeURIComponent(record.investigation_id)}`}>Record outcome <ArrowRight size={14} /></Link>}
      </div>
    </Panel>
    <ReportView report={record.report} completedAt={record.created_at} seededDemo={record.is_demo} deploymentChanges={context?.deployment_changes ?? []} />
    <Panel>
      <div className="panel-heading"><div><h3>Recorded resolution outcomes</h3><p>Outcome entries linked to this investigation</p></div><span className="count-badge">{record.outcomes.length}</span></div>
      {record.outcomes.length ? <div className="review-list">{record.outcomes.map((outcome) => <ReviewCard key={outcome.outcome_id} outcome={outcome} demo={false} />)}</div> : <EmptyState icon={BookOpen} title="No reviewed outcome linked">When the incident is resolved, record the confirmed cause and action outcome.</EmptyState>}
    </Panel>
  </div>
}

function OutcomeBadge({ outcome }: { outcome: Incident['outcome'] }) {
  const labels = { resolved: 'Resolved', unresolved: 'Unresolved', monitoring: 'Monitoring' }
  return <span className={`outcome-badge ${outcome}`}>{labels[outcome]}</span>
}

function TagList({ items }: { items: string[] }) {
  return <div className="tag-list">{items.map((item) => <span key={item}>{item}</span>)}</div>
}

function Notice({ message, onDismiss }: { message: string; onDismiss?: () => void }) {
  return <div className="success-notice"><CheckCircle2 size={17} /><span>{message}</span>{onDismiss && <button className="icon-button" onClick={onDismiss} aria-label="Dismiss"><X size={16} /></button>}</div>
}

function LoadingLine({ label }: { label: string }) {
  return <div className="loading-line"><LoaderCircle className="spin" size={17} />{label}</div>
}

function LoadingBlock({ title, detail }: { title: string; detail: string }) {
  return <div className="loading-block"><div className="loading-orbit"><LoaderCircle className="spin" size={23} /></div><strong>{title}</strong><p>{detail}</p><span className="loading-bar" /></div>
}

function NotFound() {
  return <Panel><EmptyState icon={CircleHelp} title="Page not found">That ECHO workspace route does not exist.<Link className="button button-primary" to="/">Return to command center</Link></EmptyState></Panel>
}

function splitList(value: string) {
  return value.split(',').map((item) => item.trim()).filter(Boolean)
}

function formatDate(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.valueOf()) ? value : date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
}

function formatTimestamp(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.valueOf())
    ? value
    : date.toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

function formatTime(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.valueOf()) ? value : date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
}

function toDateTimeLocal(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.valueOf())) return ''
  const offset = date.getTimezoneOffset() * 60_000
  return new Date(date.valueOf() - offset).toISOString().slice(0, 16)
}

export default App
