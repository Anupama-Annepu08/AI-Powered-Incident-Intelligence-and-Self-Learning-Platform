# ECHO — incident intelligence

**Self-learning production incident intelligence — grounded in reviewed operational history.**

ECHO helps engineers investigate production incidents using historical evidence from an existing Hindsight Cloud bank. It retrieves related memories, highlights recurring patterns, presents ranked root-cause hypotheses as **unverified**, and records engineer-reviewed outcomes so future investigations can learn from them.

The application is a decision-support tool. It does not execute remediation, claim prediction accuracy, or treat every retrieved memory as relevant evidence.

## What is included

- **Command center** — backend status, incident metrics, service distribution, recent records, and current-session activity.
- **Incident explorer** — search and inspect incident records; submit a new structured incident.
- **Investigation workspace** — run `/analyze` and examine similar incidents, patterns, unverified hypotheses, safe checks, recovery evidence, missing evidence, and retrieved memories as distinct evidence types.
- **Organizational memory** — show only similarity links actually returned by the latest analysis. Retrieved memories that are not similar incidents remain separate.
- **What-if lab** — exploratory scenario analysis through `/what-if`; scenarios are not retained as incidents.
- **Outcome review** — submit an engineer-reviewed cause and successful/unsuccessful action to the append-only backend outcome workflow.
- **Investigation history** — search/filter persisted analysis reports, revisit their evidence, and inspect linked engineer-reviewed outcomes.
- **Deployment intelligence** — record timestamped releases, inspect deployment history, and surface service/time-window overlaps during incident analysis. A temporal correlation is not proof of causation.
- **Local Demo Mode** — explicitly labeled frontend fixtures for a walkthrough without contacting the backend. Demo records and analysis are not Hindsight memories.

## Architecture

```mermaid
flowchart LR
  Engineer[Engineer] --> UI[React + TypeScript frontend]
  UI -->|REST / JSON| API[FastAPI backend]
  API -->|retain / list / recall / reflect| H[Existing Hindsight Cloud bank]
  API -->|investigations, outcomes, deployments| SQLite[(Persistent SQLite store)]
  API -->|optional bounded evidence reasoning| Groq[Groq API]
  H -->|retrieved and reflected evidence| API
  API -->|validated report with provenance| UI
```

### Memory and reasoning boundaries

- **Hindsight is the persistent memory system.** The backend uses retain for incident and reviewed-outcome documents, recall for historical evidence, reflect for structured synthesis, and Hindsight-backed retrieval for incident records. It connects to the configured existing bank; it does not create one.
- **Groq is optional secondary reasoning, not memory.** With `GROQ_API_KEY` set, bounded Hindsight evidence and the validated Hindsight reflection are passed server-side to the configured model. Output is schema-validated; citations are constrained to relevant retrieved incidents and hypotheses remain unverified. Missing configuration, API errors, or invalid Groq output preserve the Hindsight analysis path.
- **Outcome review is append-only.** Reviewed outcomes are stored in SQLite and retained as separate Hindsight documents. A failed retention is reported as a failure, not a successful learning event.
- **What-if is non-persistent.** It may retrieve and reason over existing evidence but does not add a hypothetical incident to memory.
- **Evidence remains distinguishable.** Similar incidents, recovery actions, hypothesis citations, and all retrieved memories are separate response fields. An unrelated retrieved memory may be visible for transparency without being presented as supporting evidence.

## Prerequisites

- Windows 10/11 with PowerShell 5.1
- Python 3.11 or newer
- Node.js and npm
- Access to your already-created Hindsight Cloud bank
- Optional Groq API key for secondary reasoning

No Docker, WSL, or new Hindsight bank is required.

## Setup and start

### 1. Configure and run the backend

Open PowerShell:

```powershell
cd .\recall-x-backend
py -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
python -m pip install -r requirements.txt
```

If PowerShell blocks activation, run `Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass` in that terminal, then activate again.

Create `.\.env` manually only if it does not already exist. Preserve an existing configuration and enter credentials locally; never paste credentials into source code, chat, or this README. Required Hindsight settings are `HINDSIGHT_API_KEY`, `HINDSIGHT_BANK_ID` (the ID of your existing bank), and `HINDSIGHT_BASE_URL`. Optional Groq settings are:

```dotenv
GROQ_API_KEY=<your-local-groq-api-key>
GROQ_MODEL=openai/gpt-oss-120b
```

The backend defaults to `openai/gpt-oss-120b` if `GROQ_MODEL` is unset. `GET /health` reports whether Hindsight settings exist; it explicitly does **not** make a live Cloud connectivity check.

Start the backend in this terminal:

```powershell
python -m uvicorn app.main:app --reload
```

API docs: [http://127.0.0.1:8000/docs](http://127.0.0.1:8000/docs)

### 2. Run the frontend

In a second PowerShell terminal:

```powershell
cd .\frontend
npm install
$env:VITE_API_BASE_URL = "http://127.0.0.1:8000"
npm run dev -- --port 5174
```

Open [http://localhost:5174](http://localhost:5174). In this project checkout, port 5173 may already be occupied by an existing Vite server. By default, the browser client calls `http://127.0.0.1:8000`. To use another backend URL, create `frontend\.env.local` with this public URL only:

```dotenv
VITE_API_BASE_URL=http://127.0.0.1:8000
```

The PowerShell environment override applies only to that terminal and takes precedence over `.env.local`, so an existing local file can remain untouched. Never put Hindsight or Groq credentials in frontend variables; `VITE_*` values are shipped to browsers.

## API reference

| Method and route | Purpose | Request fields |
|---|---|---|
| `GET /health` | Application status and whether Hindsight configuration is present; no Cloud probe | — |
| `POST /incidents` | Validate and retain an incident in the existing bank | `incident_id`, `title`, `service`, `symptoms`; optional `related_services`, `suspected_cause`, `confirmed_root_cause`, `deployment_changes`, `resolution`, `resolution_steps`, `outcome`, `occurred_at` |
| `GET /incidents?query=&limit=&offset=` | Search and page through stored incidents | Optional query parameters |
| `GET /incidents/{incident_id}` | Retrieve one exact incident record | Path incident ID |
| `POST /analyze` | Retrieve relevant evidence and build an incident investigation report | `service`, `symptoms`; optional `related_services`, `deployment_changes` |
| `POST /what-if` | Explore a hypothetical scenario without retaining it as an incident | `service`, `scenario`; optional `related_services`, `deployment_changes` |
| `POST /incidents/{incident_id}/outcomes` | Append a reviewed outcome to SQLite and retain it as a distinct memory | `reviewed_root_cause`, `resolution_action`, `outcome` (`successful` or `unsuccessful`), optional `notes` |
| `GET /outcomes` | List persistent reviewed outcomes, optionally filtered by incident/investigation | Optional `incident_id`, `investigation_id`, `limit`, `offset` |
| `POST /investigations` | Persist an analysis report with its supplied incident context | `incident_context`, `report`, `is_demo`; supports `Idempotency-Key` |
| `GET /investigations` | Search/filter and page through saved investigation reports and linked outcomes | Optional `query`, `service`, `severity`, `status`, `since`, `until`, `limit`, `offset` |
| `GET /investigations/{investigation_id}` | Retrieve a saved report and linked outcomes | Path investigation ID |
| `GET /incidents/{incident_id}/investigations` | List reports associated with an incident | Path incident ID |
| `GET /deployments` | Filter and page through saved deployment events | Optional `service`, `environment`, `since`, `until`, `limit`, `offset` |
| `POST /deployments` | Persist a timestamped deployment event | Service, environment, version, timestamp, status; supports `Idempotency-Key` |
| `GET /deployments/{deployment_id}` | Retrieve one deployment event | Path deployment ID |

Analysis responses include `similar_incidents`, `recurring_patterns`, `root_cause_hypotheses`, `recommended_investigation_steps`, successful and unsuccessful recovery-action evidence, `missing_evidence`, and `retrieved_memories`. Root-cause hypotheses have an explicit `unverified` status.

Successful `/analyze` reports are persisted automatically. If that SQLite write fails, the response exposes a persistence error and the frontend offers an idempotent retry. Deployment correlations are limited to affected services and the configured preceding time window; they are contextual evidence only, not causal claims. The knowledge view is based on analysis results and is not a full Hindsight graph.

## Demo walkthrough (about 2–3 minutes)

1. Open the Command Center and confirm the API integration status. `/health` alone reports process/configuration; use **Verify Hindsight + Groq** for a real connection check.
2. Open **Investigation**, select a clearly labeled seeded scenario, then choose the live-backend action. This sends synthetic incident details to the configured analysis workflow; the saved record remains marked as demo.
3. Review the report's retrieved memories, evidence, unverified hypotheses, and any deployment overlaps. Do not infer causation from timing alone.
4. Open **Investigation history**, filter the saved record, open the complete report, then use **Investigate again** or **Record outcome**.
5. In **Outcome Review**, associate the report, record the engineer-confirmed cause and action, and confirm the returned Hindsight retention status before describing it as learned.
6. Open **Deployments** to inspect seeded events (marked as demo) or enter a verified deployment event.
7. Open **What-if analysis** and note that its output is hypothetical and is not persisted as an incident.
8. The local fixture-only walkthrough is also available in **Local Demo Preview**; it makes no API calls and must not be presented as AI-generated.

## Tests and checks

Frontend production build and type check:

```powershell
cd .\frontend
npm run build
```

Backend local unit/API tests (does not run the persistent Cloud integration test):

```powershell
cd .\recall-x-backend
.\.venv\Scripts\Activate.ps1
python -m unittest discover -s tests -v
```

The opt-in Hindsight integration test writes a canary record to the configured bank and is not needed for a frontend build. Do not run it unless you intend to write to that bank.

## Deployment notes

The project does not include a Docker image, hosting manifest, or managed database. For a production deployment, build the frontend with `npm run build` and serve `frontend\dist` over HTTPS; run the FastAPI backend behind a TLS-terminating reverse proxy. Set `VITE_API_BASE_URL` at frontend build time to the public API origin and set `ECHO_ALLOWED_ORIGINS` on the backend to the exact frontend origin(s), comma-separated. Never publish provider credentials to frontend variables.

Set `ECHO_DATABASE_PATH` to a durable writable volume before starting the API. This SQLite database contains investigation reports, deployment events, and reviewed outcomes; ephemeral hosting storage will lose them. Back up the database and restrict filesystem access. `DEPLOYMENT_CORRELATION_WINDOW_HOURS` controls the preceding correlation window (24 hours by default). Keep `.env` local, and verify Hindsight/Groq with the actual integration check after deployment. No authentication or user/tenant isolation is currently provided, so do not expose this API to untrusted users without adding an appropriate access-control layer.

## Security and honest-use notes

- Root `.gitignore` and the frontend ignore file exclude `.env` and `.env.*`. Keep credentials local; never place secrets in `VITE_*` variables.
- Use only the Hindsight bank ID you already own. The backend does not create a bank.
- Do not share production incident details with Groq unless your organization permits sending that data to the configured provider.
- Do not treat hypotheses as confirmed causes or recommendations as automated remediation.
- No prediction-accuracy claim is made; no evaluation dataset/benchmark is included.
- Local Demo Mode is a visual/product walkthrough, not a backend or Cloud integration test.

## Hackathon submission checklist

- [ ] Configure the existing Hindsight bank credentials locally without committing `.env`.
- [ ] Start the backend and verify `GET /health`.
- [ ] Run an actual `POST /analyze` request before describing Cloud analysis as live.
- [ ] Use a reviewed incident/outcome for evidence-grounded live results.
- [ ] Run `npm run build` and the local backend unit tests.
- [ ] Confirm the UI distinguishes similar incidents, retrieved memories, and unverified hypotheses.
- [ ] Keep all demo fixtures visibly labeled and do not claim prediction accuracy.
- [ ] Record the demo narration above; no video file is generated by this project.

## Project status and limitations

The frontend is a React/Vite client for the existing incident routes and the new persistent investigation, outcome, and deployment workflows. Provider-backed behavior depends on local credentials and provider availability. This documentation does not assert a deployment, current provider connectivity, benchmark accuracy, or a successful Cloud request.


## External integration verification

The Command Center includes **Verify Hindsight + Groq**. It calls `GET /health/integrations`, which authenticates against the configured existing Hindsight bank and performs a minimal Groq inference using the configured `GROQ_MODEL`. The response reports only connection status and safe diagnostic text; it never returns API keys. A configured key alone is not displayed as a verified connection.

Keep your real credentials in `recall-x-backend/.env` on your machine. The distributed `recall-x-backend/.env.example` contains placeholders only and must never contain real API keys. Do not share or commit `.env`.

The What-if Lab now includes an interactive scenario-scope map. Its links are explicitly separated into user-declared related services and services appearing in retrieved similar incidents. This is an evidence-navigation aid, not a blast-radius prediction. Investigation reports also show a timestamped memory-evidence timeline only where Hindsight returns timestamps; missing timestamps are not fabricated.
