import {
  createContext,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { DEMO_INCIDENTS, DEMO_OUTCOMES } from './demo'
import type { Incident, IntelligenceReport, ReviewedOutcome } from './types'

interface WorkspaceState {
  demoMode: boolean
  setDemoMode: (enabled: boolean) => void
  demoIncidents: Incident[]
  setDemoIncidents: (incidents: Incident[]) => void
  demoOutcomes: ReviewedOutcome[]
  setDemoOutcomes: (outcomes: ReviewedOutcome[]) => void
  latestReport: IntelligenceReport | null
  setLatestReport: (report: IntelligenceReport | null) => void
  latestReportIsDemo: boolean
  setLatestReportIsDemo: (value: boolean) => void
}

const WorkspaceContext = createContext<WorkspaceState | null>(null)

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [demoMode, setDemoMode] = useState(false)
  const [demoIncidents, setDemoIncidents] = useState(DEMO_INCIDENTS)
  const [demoOutcomes, setDemoOutcomes] = useState(DEMO_OUTCOMES)
  const [latestReport, setLatestReport] = useState<IntelligenceReport | null>(
    null,
  )
  const [latestReportIsDemo, setLatestReportIsDemo] = useState(false)

  const value = useMemo<WorkspaceState>(
    () => ({
      demoMode,
      setDemoMode,
      demoIncidents,
      setDemoIncidents,
      demoOutcomes,
      setDemoOutcomes,
      latestReport,
      setLatestReport,
      latestReportIsDemo,
      setLatestReportIsDemo,
    }),
    [
      demoMode,
      demoIncidents,
      demoOutcomes,
      latestReport,
      latestReportIsDemo,
    ],
  )

  return (
    <WorkspaceContext.Provider value={value}>
      {children}
    </WorkspaceContext.Provider>
  )
}

export function useWorkspace() {
  const value = useContext(WorkspaceContext)
  if (!value) throw new Error('useWorkspace must be used within WorkspaceProvider')
  return value
}
