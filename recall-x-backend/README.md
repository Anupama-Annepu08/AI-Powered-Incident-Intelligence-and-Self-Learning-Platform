# ECHO backend

RECALL-X is a FastAPI service for storing production incidents in an existing
Hindsight Cloud memory bank, retrieving historical evidence, and producing
cautious incident and what-if analyses. Root-cause suggestions remain
unverified hypotheses unless an incident record explicitly includes a confirmed
root cause.

## Architecture

- `app/main.py` exposes the REST API and maps Hindsight configuration and
  upstream failures to explicit HTTP errors.
- `app/schemas.py` validates incident records, classifies recovery actions, and
  defines analysis response shapes.
- `app/services/incident_service.py` implements incident CRUD operations.
- `app/persistence.py` stores completed investigations, deployment events, and
  reviewed outcomes in a shared SQLite database at `data/recall_x.sqlite3`;
  schema changes are additive and existing outcome rows are preserved.
- `app/outcome_store.py` preserves the previous outcome-store interface while
  using the shared persistent store.
- `app/services/intelligence_service.py` combines Hindsight recall evidence with
  structured reflect output, filters citations to retrieved incident IDs, and
  separates successful from unsuccessful recovery actions.
- `app/groq_reasoner.py` optionally runs secondary reasoning over bounded,
  relevant Hindsight evidence and validates the result with `ReflectAnalysis`.
- `app/memory.py` adapts the installed `hindsight-client` SDK. Each incident is
  retained with a stable document ID and serialized metadata for exact listing.
  Writes first read the configured bank; the backend never calls `create_bank`.

The Hindsight Python SDK performs authenticated HTTPS requests to
`https://api.hindsight.ai`. The SDK sends `HINDSIGHT_API_KEY` as a Bearer token.
The bank is identified by `HINDSIGHT_BANK_ID`. Retain stores records, recall
retrieves evidence, and reflect returns a structured synthesis. Listing and
fetching incidents use Hindsight's memory-unit listing API and the incident
metadata retained with each memory; `/analyze` and `/what-if` use both recall
and reflect.

When `GROQ_API_KEY` is configured, `/analyze` and `/what-if` send the bounded
Hindsight evidence prompt and Hindsight's validated reflection to Groq for
secondary reasoning. Groq is not a memory store: Hindsight remains responsible
for retain, recall, reflect, and historical incident retrieval. Groq responses
are parsed and validated against the existing Pydantic reflection schema;
supporting IDs are still filtered to relevant retrieved incidents, and API
hypotheses remain unverified. If Groq is unconfigured, unavailable, or returns
invalid output, the validated Hindsight reflection is used unchanged.

## Prerequisites

- Windows 10/11 and PowerShell 5.1
- Python 3.11 or newer
- Your existing Hindsight Cloud API key and bank ID

No Docker, WSL, or new Hindsight bank is needed.

## Install

From the `recall-x-backend` directory:

```powershell
py -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
python -m pip install -r requirements.txt
```

If PowerShell blocks activation, allow it for the current process only:

```powershell
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
.\.venv\Scripts\Activate.ps1
```

## Environment configuration

Create `.env` only if you do not already have one, then edit it with the
credentials and ID for your **existing** bank:

```powershell
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
notepad .env
```

Set these values without quotes:

```dotenv
HINDSIGHT_API_KEY=your_actual_cloud_api_key
HINDSIGHT_BASE_URL=https://api.hindsight.ai
HINDSIGHT_BANK_ID=your_actual_existing_bank_id
HINDSIGHT_TIMEOUT_SECONDS=30
HINDSIGHT_REFLECT_TIMEOUT_SECONDS=90
GROQ_API_KEY=your_groq_api_key
GROQ_MODEL=openai/gpt-oss-120b
```

`.env` is excluded from Git. Do not put credentials in `.env.example`, source
files, logs, or issue reports. The Groq model defaults to
`openai/gpt-oss-120b` if `GROQ_MODEL` is unset; Groq remains disabled unless
`GROQ_API_KEY` is configured. Relevant incident text is sent to Groq only when
that key is configured. The service does not print API keys or create a bank.
A missing Hindsight key or bank ID produces HTTP 503; an unavailable Cloud service
or unknown bank produces an explicit upstream error.
Hindsight reflection uses its own bounded timeout (90 seconds by default) and
one SDK attempt, so a Cloud-supplied `Retry-After` delay cannot extend the
request indefinitely. Other SDK calls retain the SDK's default retry policy.
Set a positive `HINDSIGHT_REFLECT_TIMEOUT_SECONDS` value to adjust the cap.

## Run

```powershell
python -m uvicorn app.main:app --reload
```

Open `http://127.0.0.1:8000/docs` for the interactive API documentation.
`GET /health` checks application health and reports whether configuration is
present; it deliberately does not claim that a live Cloud connection has been
tested.

## API

- `GET /health` — application and configuration status.
- `POST /incidents` — validate and retain an incident. Reusing an incident ID
  replaces the corresponding Hindsight document, avoiding duplicate memories.
- `GET /incidents?query=checkout&limit=50&offset=0` — list incident records,
  optionally filtered by text.
- `GET /incidents/{incident_id}` — retrieve a stored record by its exact ID.
- `POST /incidents/{incident_id}/outcomes` — append an engineer-reviewed cause
  and successful/unsuccessful resolution action to SQLite and retain it as a
  separate document in the existing Hindsight bank.
- `GET /outcomes` — list persisted reviewed outcomes, optionally filtered by
  incident or investigation.
- `POST /analyze` — retrieve related historical evidence and generate ranked,
  explicitly unverified hypotheses, safe investigation steps, and missing
  evidence; persist the completed report in SQLite.
- `POST /what-if` — analyze a hypothetical scenario without retaining it as a
  real incident.
- `POST /investigations` — persist a supplied report and incident context;
  supports idempotent retry with `Idempotency-Key`.
- `GET /investigations` — search and page through saved reports and linked
  outcomes. Supports query, service, severity, status, and timestamp filters.
- `GET /investigations/{investigation_id}` — retrieve one complete saved report.
- `GET /incidents/{incident_id}/investigations` — list reports associated with
  an incident.
- `POST /deployments`, `GET /deployments`, and
  `GET /deployments/{deployment_id}` — persist and query timestamped
  deployment events; creation supports `Idempotency-Key`.

Example `POST /incidents`:

```json
{
  "incident_id": "INC-001",
  "title": "Checkout timeouts during traffic spike",
  "service": "checkout",
  "related_services": ["payments", "orders"],
  "symptoms": "Checkout requests timed out and the database connection pool reached its configured limit.",
  "suspected_cause": "Database connection pool exhaustion",
  "confirmed_root_cause": null,
  "deployment_changes": ["Connection pool setting unchanged"],
  "resolution_steps": [
    {
      "action": "Check pool saturation and database connection limits",
      "outcome": "successful"
    },
    {
      "action": "Restart checkout workers",
      "outcome": "unsuccessful"
    }
  ],
  "outcome": "resolved",
  "occurred_at": "2026-12-17T10:00:00Z"
}
```

Example `POST /analyze`:

```json
{
  "service": "payments",
  "symptoms": "Payment requests are timing out and checkout completion is falling.",
  "related_services": ["checkout", "orders"],
  "deployment_changes": []
}
```

Example `POST /what-if`:

```json
{
  "service": "checkout",
  "scenario": "What if the connection pool size is reduced during peak traffic?",
  "related_services": ["payments", "orders"],
  "deployment_changes": ["Reduce the checkout database pool size"]
}
```

Resolution actions are classified only when their outcomes are explicitly
provided as `successful` or `unsuccessful`; legacy free-text `resolution` notes
are not assumed to have worked. `confirmed_root_cause` is kept distinct from
`suspected_cause`. Returned hypotheses are never marked confirmed by the
intelligence service. Recommendations are decision support, not automated
remediation. The project makes no prediction-accuracy claim without evaluation
data. When a final resolution or confirmed cause becomes available, submit the
updated record with the same incident ID; Hindsight replaces that incident's
document instead of adding a duplicate.

Engineer-reviewed outcomes use a separate append-only workflow and do not
silently rewrite the original incident or its confirmed-cause field. Each
review gets a unique outcome ID, is first stored locally with a pending status,
then retained under a separate document ID in the existing Hindsight bank.
Successful retention is returned as HTTP 201. If Hindsight retention fails,
the local record is preserved with a failed retention status and the API returns
HTTP 502; it does not report a false success. The shared SQLite file also stores
analysis reports and deployment records. Its path defaults to `data/recall_x.sqlite3`
and can be changed with `ECHO_DATABASE_PATH`. Back up this database if records
must survive machine loss. For production, use a persistent writable volume.

Successful `/analyze` reports are persisted automatically. If that write fails,
the response includes an explicit persistence failure and retry guidance; the
analysis is not presented as saved. `/what-if` remains exploratory and is never
saved as an incident or investigation. Seeded deployment events are marked as
demo records and excluded from real-incident deployment correlations.
Correlations only identify deployments on affected services before an incident
and within `DEPLOYMENT_CORRELATION_WINDOW_HOURS` (24 by default); they indicate
temporal overlap, not causation.

Set `ECHO_ALLOWED_ORIGINS` to a comma-separated list of exact frontend origins
when deploying the API. The defaults allow localhost and 127.0.0.1 on port 5173.
The backend currently has no authentication or tenant isolation; put it behind
an access-control layer before exposing it to untrusted users.

## Tests

Run the unit and API tests without connecting to Cloud:

```powershell
python -m unittest discover -s tests -v
```

An opt-in integration test writes a clearly marked, uniquely identified
canary incident to the configured existing bank, then exercises listing,
recall, and structured reflect. The canary remains in that bank:

```powershell
$env:RECALL_X_RUN_INTEGRATION = "1"
python -m unittest tests.test_hindsight_integration -v
Remove-Item Env:RECALL_X_RUN_INTEGRATION
```

Only run the integration test after verifying that `.env` points to the
intended existing bank and contains a valid Cloud API key. It never creates a
bank.

## Memory and evidence model

Each retained incident includes its ID, title, affected and related services,
symptoms, suspected and confirmed causes, deployment changes, classified
recovery steps, outcome, and occurrence time. Hindsight metadata preserves the
exact structured record while its retain pipeline extracts searchable facts.
Stable document IDs make repeated submissions idempotent.

Analysis first recalls relevant memories, then asks Hindsight reflect for a
structured synthesis. The API includes the retrieved memory evidence and only
accepts supporting incident IDs that appeared in that evidence. Suspected
causes remain hypotheses; successful and unsuccessful actions come only from
explicitly classified historical steps or engineer-reviewed outcome records
associated with locally relevant incidents. What-if requests are not retained.
Hindsight recall remains the source of historical memories, while
`similar_incidents` are locally reranked using exact service/dependency matches
and meaningful symptom, deployment, and technical-term overlap. A relevance
threshold prevents a reflect suggestion or one generic word from qualifying an
incident by itself; `retrieved_memories` may therefore include memories that
are not returned as similar incidents. Recovery actions are taken only from
incidents that pass the same relevance threshold. Recurring patterns are kept
only when their meaningful terms occur in at least two relevant incidents,
and hypothesis citations are restricted to relevant incident IDs supplied as
reflection evidence. Recovery actions remain historical evidence, not
instructions that an action will apply to the current incident.
If Hindsight returns malformed structured output, `/analyze` returns HTTP 502;
the server log records sanitized field paths and Pydantic messages without
logging the response values.

For compatibility with Hindsight responses that serialize hypothesis fields
as strings beginning with `cause:`, the service parses the serialized fields
and validates them against the same strict hypothesis schema used for object
responses. Confidence, rationale, and supporting IDs are not inferred;
supporting IDs are still filtered to relevant incident evidence and hypotheses
remain unverified. Unstructured or malformed strings fail validation instead
of being returned as raw causes.
