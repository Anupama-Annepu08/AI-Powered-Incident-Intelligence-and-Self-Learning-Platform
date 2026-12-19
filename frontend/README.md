# ECHO frontend

Responsive React + TypeScript + Vite frontend for the ECHO incident intelligence backend. It uses React Router, Recharts, and Lucide icons.

## Run locally on Windows

In PowerShell, start the backend in one terminal as described in the [root setup guide](../README.md#setup-and-start). In a second terminal:

```powershell
cd C:\Users\lenovo\Documents\RECALL-X\frontend
npm install
$env:VITE_API_BASE_URL = "http://127.0.0.1:8000"
npm run dev -- --port 5174
```

Open [http://localhost:5174](http://localhost:5174). Build and type-check with:

```powershell
npm run build
```

The client defaults to `http://127.0.0.1:8000`. To override it, create `frontend\.env.local` containing only the public API origin:

```dotenv
VITE_API_BASE_URL=http://127.0.0.1:8000
```

The PowerShell override shown above is session-only and takes precedence over an existing `.env.local`; no environment file needs to be changed.

Never put Hindsight or Groq credentials in frontend environment variables. Every `VITE_*` setting is public in the browser bundle.

## Screens

- Command Center — actual backend health/list responses in live mode; empty states when unavailable or empty.
- Incident Explorer — list/search, detail fetch, and incident creation.
- Investigation Workspace — `/analyze`, evidence provenance, unverified hypotheses, and failure/loading states.
- Organizational Memory — only similarity relationships from the latest analysis; not a full graph API.
- What-if Lab — `/what-if`, labeled exploratory and non-persistent.
- Outcome Review — engineer-reviewed outcome submission; local-only behavior is clearly labeled in demo mode.
- Investigation History — persistent reports with search, severity/service/status/date filters, pagination, report detail, and re-investigation actions.
- Outcome Review — persistent outcome history and engineer-reviewed outcome submission linked to an investigation when available.
- Deployments — create, filter, and review persistent deployment events; demo events are labeled and correlations are not causal claims.

## Local Demo Preview

Toggle **Local Demo Preview** in the sidebar or top bar. The banner remains visible across pages. Incident records, report data, and sample links come from `src/demo.ts`; they are not Hindsight memories, and UI actions are not sent to the backend. Demo records and analysis are intentionally marked with `DEMO` labels and IDs.

Turning preview off enables live API calls. The backend must be running and configured. The frontend displays HTTP 422/502 and network failures rather than fabricating successful API results.

## Known limitations

- Investigation and deployment history use the backend SQLite database. Set `ECHO_DATABASE_PATH` to durable storage for deployments; ephemeral storage will lose records.
- The backend has no full relationship-graph endpoint. The memory view only shows similarity links returned by the latest analysis response.
- `/health` reports Hindsight configuration but does not check Cloud connectivity.
- The client does not provide authentication, authorization, or tenant isolation; do not expose it to untrusted users without an access-control layer.

See the [root README](../README.md) for architecture, endpoint contracts, Hindsight/Groq behavior, security, and the demo script.
