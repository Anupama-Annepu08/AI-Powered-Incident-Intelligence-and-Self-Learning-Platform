import logging
import sqlite3
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from typing import Annotated
from uuid import uuid4

from fastapi import Depends, FastAPI, Header, HTTPException, Path as APIPath, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.config import Settings, get_settings
from app.groq_reasoner import check_groq_connection
from app.memory import (
    HindsightConfigurationError,
    HindsightMemory,
    HindsightOperationError,
)
from app.outcome_store import ReviewedOutcomeStore
from app.persistence import IdempotencyConflictError
from app.schemas import (
    AnalyzeIn,
    DeploymentCorrelation,
    DeploymentEvent,
    DeploymentIn,
    DeploymentPage,
    IncidentContext,
    IncidentIn,
    IncidentOutcomeIn,
    IncidentOutcomeRecord,
    IntelligenceReport,
    InvestigationCreate,
    InvestigationPage,
    InvestigationRecord,
    OutcomePage,
    WhatIfIn,
)
from app.services.incident_service import IncidentService
from app.services.intelligence_service import IntelligenceService

logger = logging.getLogger(__name__)


def _utc_query_value(value: datetime | None, field: str) -> datetime | None:
    if value is None:
        return None
    if value.tzinfo is None or value.utcoffset() is None:
        raise HTTPException(
            status_code=422, detail=f"{field} must include a timezone."
        )
    return value.astimezone(timezone.utc)


def _correlate_report(
    report: IntelligenceReport,
    store: ReviewedOutcomeStore,
    *,
    service: str,
    related_services: list[str],
    occurred_at: datetime,
    window_hours: float,
    include_demo: bool = False,
) -> IntelligenceReport:
    correlations = store.correlate_deployments(
        service=service,
        related_services=related_services,
        incident_at=occurred_at,
        window_hours=window_hours,
        include_demo=include_demo,
    )
    return report.model_copy(update={"deployment_correlations": correlations})


def create_app(
    settings: Settings | None = None,
    memory: HindsightMemory | None = None,
    outcome_store: ReviewedOutcomeStore | None = None,
) -> FastAPI:
    app_settings = settings or get_settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        app.state.settings = app_settings
        app.state.memory = memory or HindsightMemory(app_settings)
        app.state.store = outcome_store or ReviewedOutcomeStore(
            app_settings.database_path
        )
        app.state.outcome_store = app.state.store
        app.state.store.seed_demo_deployments()
        try:
            yield
        finally:
            if outcome_store is None:
                app.state.store.close()

    application = FastAPI(
        title="ECHO API",
        description="Persistent-memory incident intelligence backend",
        version="3.0.0",
        lifespan=lifespan,
    )
    application.add_middleware(
        CORSMiddleware,
        allow_origins=list(app_settings.cors_allowed_origins),
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @application.exception_handler(HindsightConfigurationError)
    async def handle_hindsight_configuration_error(
        request: Request, exc: HindsightConfigurationError
    ) -> JSONResponse:
        return JSONResponse(status_code=503, content={"detail": str(exc)})

    @application.exception_handler(HindsightOperationError)
    async def handle_hindsight_operation_error(
        request: Request, exc: HindsightOperationError
    ) -> JSONResponse:
        return JSONResponse(status_code=502, content={"detail": str(exc)})

    @application.exception_handler(IdempotencyConflictError)
    async def handle_idempotency_conflict(
        request: Request, exc: IdempotencyConflictError
    ) -> JSONResponse:
        return JSONResponse(status_code=409, content={"detail": str(exc)})

    @application.exception_handler(sqlite3.Error)
    async def handle_persistence_error(
        request: Request, exc: sqlite3.Error
    ) -> JSONResponse:
        logger.exception("SQLite persistence request failed.")
        return JSONResponse(
            status_code=503,
            content={"detail": "Persistent storage is unavailable; retry the request."},
        )

    def get_memory(request: Request) -> HindsightMemory:
        return request.app.state.memory

    def get_store(request: Request) -> ReviewedOutcomeStore:
        return request.app.state.store

    @application.get("/health")
    def health(request: Request) -> dict[str, object]:
        current_settings: Settings = request.app.state.settings
        return {
            "status": "ok",
            "service": "echo-api",
            "hindsight_configured": current_settings.hindsight_configured,
            "groq_configured": current_settings.groq_configured,
            "hindsight_connection": "not_checked",
            "persistence": "sqlite",
        }

    @application.get("/health/integrations")
    def integration_health(request: Request) -> dict[str, object]:
        current_settings: Settings = request.app.state.settings
        memory_backend: HindsightMemory = request.app.state.memory

        if not current_settings.hindsight_configured:
            hindsight = {
                "status": "not_configured",
                "detail": "Set HINDSIGHT_API_KEY and HINDSIGHT_BANK_ID.",
            }
        else:
            try:
                memory_backend.check_connection()
                hindsight = {
                    "status": "connected",
                    "detail": "Existing Hindsight bank authenticated successfully.",
                }
            except HindsightConfigurationError as exc:
                hindsight = {"status": "not_configured", "detail": str(exc)}
            except HindsightOperationError as exc:
                hindsight = {"status": "error", "detail": str(exc)}

        groq_status, groq_detail = check_groq_connection(current_settings)
        return {
            "hindsight": hindsight,
            "groq": {
                "status": groq_status,
                "detail": groq_detail,
                "model": current_settings.groq_model,
            },
        }

    @application.post("/incidents", response_model=IncidentIn, status_code=201)
    def add_incident(
        incident: IncidentIn,
        memory_backend: Annotated[HindsightMemory, Depends(get_memory)],
    ) -> IncidentIn:
        return IncidentService().create(memory_backend, incident)

    @application.get("/incidents")
    def list_incidents(
        memory_backend: Annotated[HindsightMemory, Depends(get_memory)],
        query: Annotated[str | None, Query(min_length=1, max_length=300)] = None,
        limit: Annotated[int, Query(ge=1, le=100)] = 50,
        offset: Annotated[int, Query(ge=0)] = 0,
    ) -> dict[str, object]:
        page = IncidentService().list(
            memory_backend, query=query, limit=limit, offset=offset
        )
        return page.model_dump(mode="json")

    @application.get("/incidents/{incident_id}", response_model=IncidentIn)
    def get_incident(
        incident_id: str,
        memory_backend: Annotated[HindsightMemory, Depends(get_memory)],
    ) -> IncidentIn:
        incident = IncidentService().get(memory_backend, incident_id)
        if incident is None:
            raise HTTPException(status_code=404, detail="Incident not found.")
        return incident

    @application.post(
        "/incidents/{incident_id}/outcomes",
        response_model=IncidentOutcomeRecord,
        status_code=201,
    )
    def record_incident_outcome(
        incident_id: Annotated[
            str,
            APIPath(
                min_length=2,
                max_length=80,
                pattern=r"^[A-Za-z0-9][A-Za-z0-9._:-]{1,79}$",
            ),
        ],
        reviewed_outcome: IncidentOutcomeIn,
        memory_backend: Annotated[HindsightMemory, Depends(get_memory)],
        store: Annotated[ReviewedOutcomeStore, Depends(get_store)],
        idempotency_key: Annotated[
            str | None, Header(alias="Idempotency-Key", min_length=8, max_length=200)
        ] = None,
    ) -> IncidentOutcomeRecord:
        record = IncidentService().record_outcome(
            memory_backend,
            store,
            incident_id,
            reviewed_outcome,
            idempotency_key=idempotency_key,
        )
        if record is None:
            raise HTTPException(status_code=404, detail="Incident not found.")
        return record

    @application.get("/outcomes", response_model=OutcomePage)
    def list_outcomes(
        store: Annotated[ReviewedOutcomeStore, Depends(get_store)],
        incident_id: Annotated[str | None, Query(min_length=2, max_length=80)] = None,
        investigation_id: Annotated[str | None, Query(min_length=16, max_length=80)] = None,
        limit: Annotated[int, Query(ge=1, le=100)] = 50,
        offset: Annotated[int, Query(ge=0)] = 0,
    ) -> OutcomePage:
        items, total = store.list_outcomes(
            incident_id=incident_id,
            investigation_id=investigation_id,
            limit=limit,
            offset=offset,
        )
        return OutcomePage(items=items, total=total, limit=limit, offset=offset)

    @application.post("/analyze", response_model=IntelligenceReport)
    def analyze_incident(
        request_data: AnalyzeIn,
        memory_backend: Annotated[HindsightMemory, Depends(get_memory)],
        store: Annotated[ReviewedOutcomeStore, Depends(get_store)],
        current_settings: Annotated[Settings, Depends(lambda: app_settings)],
        idempotency_key: Annotated[
            str | None, Header(alias="Idempotency-Key", min_length=8, max_length=200)
        ] = None,
    ) -> IntelligenceReport:
        if idempotency_key:
            existing = store.get_investigation_by_request_id(idempotency_key)
            if existing is not None:
                context = existing.incident_context
                matches_request = (
                    context is not None
                    and existing.report.service == request_data.service
                    and context.service == request_data.service
                    and context.symptoms == request_data.symptoms
                    and context.related_services == request_data.related_services
                    and context.deployment_changes == request_data.deployment_changes
                    and existing.is_demo == request_data.is_demo
                )
                if not matches_request:
                    raise IdempotencyConflictError(
                        "This analysis key is already associated with a different request."
                    )
                return existing.report

        report = IntelligenceService(current_settings).analyze(
            memory_backend, request_data
        )
        context = request_data.incident_context or IncidentContext(
            service=request_data.service,
            symptoms=request_data.symptoms,
            related_services=request_data.related_services,
            deployment_changes=request_data.deployment_changes,
        )
        report = _correlate_report(
            report,
            store,
            service=request_data.service,
            related_services=context.related_services,
            occurred_at=context.occurred_at,
            window_hours=current_settings.deployment_correlation_window_hours,
            include_demo=request_data.is_demo,
        )
        investigation_id = str(uuid4())
        report = report.model_copy(
            update={
                "investigation_id": investigation_id,
                "persistence_status": "saved",
                "persistence_error": None,
            }
        )
        try:
            saved = store.create_investigation(
                InvestigationCreate(
                    investigation_id=investigation_id,
                    incident_context=context,
                    report=report,
                    is_demo=request_data.is_demo,
                ),
                client_request_id=idempotency_key,
            )
        except sqlite3.Error:
            logger.exception("Analysis completed but could not be persisted.")
            return report.model_copy(
                update={
                    "persistence_status": "failed",
                    "persistence_error": (
                        "Analysis completed, but persistent history could not be "
                        "saved. Retry saving this report."
                    ),
                }
            )
        return saved.report

    @application.post(
        "/investigations",
        response_model=InvestigationRecord,
        status_code=201,
    )
    def save_investigation(
        payload: InvestigationCreate,
        store: Annotated[ReviewedOutcomeStore, Depends(get_store)],
        idempotency_key: Annotated[
            str | None, Header(alias="Idempotency-Key", min_length=8, max_length=200)
        ] = None,
    ) -> InvestigationRecord:
        return store.create_investigation(
            payload, client_request_id=idempotency_key
        )

    @application.get("/investigations", response_model=InvestigationPage)
    def list_investigations(
        store: Annotated[ReviewedOutcomeStore, Depends(get_store)],
        query: Annotated[str | None, Query(min_length=1, max_length=300)] = None,
        service: Annotated[str | None, Query(min_length=2, max_length=100)] = None,
        severity: Annotated[
            str | None, Query(pattern="^(critical|high|medium|low|unknown)$")
        ] = None,
        status: Annotated[str | None, Query(pattern="^completed$")] = None,
        since: datetime | None = None,
        until: datetime | None = None,
        incident_id: Annotated[str | None, Query(min_length=2, max_length=80)] = None,
        limit: Annotated[int, Query(ge=1, le=100)] = 50,
        offset: Annotated[int, Query(ge=0)] = 0,
    ) -> InvestigationPage:
        items, total = store.list_investigations(
            query=query,
            service=service,
            severity=severity,
            status=status,
            since=_utc_query_value(since, "since"),
            until=_utc_query_value(until, "until"),
            incident_id=incident_id,
            limit=limit,
            offset=offset,
        )
        return InvestigationPage(items=items, total=total, limit=limit, offset=offset)

    @application.get(
        "/incidents/{incident_id}/investigations",
        response_model=InvestigationPage,
    )
    def list_incident_investigations(
        incident_id: Annotated[str, APIPath(min_length=2, max_length=80)],
        store: Annotated[ReviewedOutcomeStore, Depends(get_store)],
        limit: Annotated[int, Query(ge=1, le=100)] = 50,
        offset: Annotated[int, Query(ge=0)] = 0,
    ) -> InvestigationPage:
        items, total = store.list_investigations(
            incident_id=incident_id, limit=limit, offset=offset
        )
        return InvestigationPage(items=items, total=total, limit=limit, offset=offset)

    @application.get(
        "/investigations/{investigation_id}",
        response_model=InvestigationRecord,
    )
    def get_investigation(
        investigation_id: Annotated[str, APIPath(min_length=16, max_length=80)],
        store: Annotated[ReviewedOutcomeStore, Depends(get_store)],
    ) -> InvestigationRecord:
        investigation = store.get_investigation(investigation_id)
        if investigation is None:
            raise HTTPException(status_code=404, detail="Investigation not found.")
        return investigation

    @application.post("/deployments", response_model=DeploymentEvent, status_code=201)
    def create_deployment(
        deployment: DeploymentIn,
        store: Annotated[ReviewedOutcomeStore, Depends(get_store)],
        idempotency_key: Annotated[
            str | None, Header(alias="Idempotency-Key", min_length=8, max_length=200)
        ] = None,
    ) -> DeploymentEvent:
        return store.create_deployment(
            deployment, idempotency_key=idempotency_key
        )

    @application.get("/deployments", response_model=DeploymentPage)
    def list_deployments(
        store: Annotated[ReviewedOutcomeStore, Depends(get_store)],
        service: Annotated[str | None, Query(min_length=2, max_length=100)] = None,
        environment: Annotated[str | None, Query(min_length=2, max_length=80)] = None,
        since: datetime | None = None,
        until: datetime | None = None,
        limit: Annotated[int, Query(ge=1, le=100)] = 50,
        offset: Annotated[int, Query(ge=0)] = 0,
    ) -> DeploymentPage:
        items, total = store.list_deployments(
            service=service,
            environment=environment,
            since=_utc_query_value(since, "since"),
            until=_utc_query_value(until, "until"),
            limit=limit,
            offset=offset,
        )
        return DeploymentPage(items=items, total=total, limit=limit, offset=offset)

    @application.get("/deployments/{deployment_id}", response_model=DeploymentEvent)
    def get_deployment(
        deployment_id: Annotated[str, APIPath(min_length=2, max_length=100)],
        store: Annotated[ReviewedOutcomeStore, Depends(get_store)],
    ) -> DeploymentEvent:
        deployment = store.get_deployment(deployment_id)
        if deployment is None:
            raise HTTPException(status_code=404, detail="Deployment event not found.")
        return deployment

    @application.get(
        "/incidents/{incident_id}/deployment-correlations",
        response_model=list[DeploymentCorrelation],
    )
    def get_incident_deployment_correlations(
        incident_id: Annotated[str, APIPath(min_length=2, max_length=80)],
        memory_backend: Annotated[HindsightMemory, Depends(get_memory)],
        store: Annotated[ReviewedOutcomeStore, Depends(get_store)],
        current_settings: Annotated[Settings, Depends(lambda: app_settings)],
    ) -> list[DeploymentCorrelation]:
        incident = memory_backend.get_incident(incident_id)
        if incident is None:
            raise HTTPException(status_code=404, detail="Incident not found.")
        return store.correlate_deployments(
            service=incident.service,
            related_services=incident.related_services,
            incident_at=incident.occurred_at,
            window_hours=current_settings.deployment_correlation_window_hours,
        )

    @application.post("/what-if", response_model=IntelligenceReport)
    def analyze_what_if(
        request_data: WhatIfIn,
        memory_backend: Annotated[HindsightMemory, Depends(get_memory)],
        store: Annotated[ReviewedOutcomeStore, Depends(get_store)],
        current_settings: Annotated[Settings, Depends(lambda: app_settings)],
    ) -> IntelligenceReport:
        report = IntelligenceService(current_settings).what_if(
            memory_backend, request_data
        )
        return _correlate_report(
            report,
            store,
            service=request_data.service,
            related_services=request_data.related_services,
            occurred_at=datetime.now(timezone.utc),
            window_hours=current_settings.deployment_correlation_window_hours,
        )

    return application


app = create_app()
