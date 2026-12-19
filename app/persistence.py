import json
import os
import sqlite3
import threading
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any
from uuid import uuid4

from app.schemas import (
    DeploymentCorrelation,
    DeploymentEvent,
    DeploymentIn,
    IncidentOutcomeRecord,
    InvestigationCreate,
    InvestigationRecord,
)


DEFAULT_DATABASE_PATH = (
    Path(__file__).resolve().parents[1] / "data" / "recall_x.sqlite3"
)

DEMO_DEPLOYMENTS = (
    {
        "deployment_id": "DEMO-DEP-PAY-1042",
        "service": "payments-api",
        "environment": "production",
        "version": "2026.12.19-3",
        "occurred_at": "2026-12-19T07:15:00+00:00",
        "status": "succeeded",
        "description": "Seeded payment API release before the demo latency scenario.",
        "metadata": {"scenario_id": "DEMO-PAY-1042"},
    },
    {
        "deployment_id": "DEMO-DEP-DB-0381",
        "service": "postgres-primary",
        "environment": "production",
        "version": "pool-config-2026.12.18",
        "occurred_at": "2026-12-18T15:52:00+00:00",
        "status": "succeeded",
        "description": "Seeded database configuration change before the demo pool scenario.",
        "metadata": {"scenario_id": "DEMO-DB-0381"},
    },
    {
        "deployment_id": "DEMO-DEP-AUTH-2206",
        "service": "edge-gateway",
        "environment": "production",
        "version": "2026.12.17-2",
        "occurred_at": "2026-12-17T10:34:00+00:00",
        "status": "succeeded",
        "description": "Seeded gateway rollout before the demo signing-key scenario.",
        "metadata": {"scenario_id": "DEMO-AUTH-2206"},
    },
    {
        "deployment_id": "DEMO-DEP-MEM-0714",
        "service": "profile-worker",
        "environment": "production",
        "version": "2026.12.16-1",
        "occurred_at": "2026-12-16T19:04:00+00:00",
        "status": "succeeded",
        "description": "Seeded worker release before the demo memory-growth scenario.",
        "metadata": {"scenario_id": "DEMO-MEM-0714"},
    },
    {
        "deployment_id": "DEMO-DEP-INV-0318",
        "service": "warehouse-workers",
        "environment": "production",
        "version": "concurrency-24",
        "occurred_at": "2026-12-15T13:25:00+00:00",
        "status": "succeeded",
        "description": "Seeded worker concurrency change before the demo inventory scenario.",
        "metadata": {"scenario_id": "DEMO-INV-0318"},
    },
)


class IdempotencyConflictError(ValueError):
    pass


class PersistentStore:
    def __init__(self, path: str | Path | None = None):
        configured_path = path or os.getenv("ECHO_DATABASE_PATH")
        resolved_path = str(configured_path or DEFAULT_DATABASE_PATH)
        if resolved_path != ":memory:":
            database_path = Path(resolved_path)
            if not database_path.is_absolute():
                database_path = Path(__file__).resolve().parents[1] / database_path
            database_path.parent.mkdir(parents=True, exist_ok=True)
            resolved_path = str(database_path)

        self._connection = sqlite3.connect(
            resolved_path, check_same_thread=False, timeout=15
        )
        self._connection.row_factory = sqlite3.Row
        self._lock = threading.RLock()
        with self._lock:
            self._connection.execute("PRAGMA foreign_keys = ON")
            self._connection.execute("PRAGMA busy_timeout = 15000")
            self._initialize_schema()

    def _initialize_schema(self) -> None:
        self._connection.executescript(
            """
            CREATE TABLE IF NOT EXISTS reviewed_incident_outcomes (
                outcome_id TEXT PRIMARY KEY,
                incident_id TEXT NOT NULL,
                reviewed_root_cause TEXT NOT NULL,
                resolution_action TEXT NOT NULL,
                outcome TEXT NOT NULL
                    CHECK (outcome IN ('successful', 'unsuccessful')),
                notes TEXT,
                created_at TEXT NOT NULL,
                hindsight_retention_status TEXT NOT NULL
                    CHECK (hindsight_retention_status IN ('pending', 'retained', 'failed'))
            );
            CREATE TABLE IF NOT EXISTS investigations (
                investigation_id TEXT PRIMARY KEY,
                client_request_id TEXT UNIQUE,
                incident_id TEXT,
                severity TEXT NOT NULL DEFAULT 'unknown',
                status TEXT NOT NULL CHECK (status IN ('completed')),
                is_demo INTEGER NOT NULL DEFAULT 0,
                incident_json TEXT NOT NULL,
                report_json TEXT NOT NULL,
                created_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_investigations_incident
                ON investigations (incident_id, created_at DESC);
            CREATE INDEX IF NOT EXISTS idx_investigations_service
                ON investigations (severity, status, created_at DESC);
            CREATE TABLE IF NOT EXISTS deployment_events (
                deployment_id TEXT PRIMARY KEY,
                idempotency_key TEXT UNIQUE,
                service TEXT NOT NULL COLLATE NOCASE,
                environment TEXT NOT NULL COLLATE NOCASE,
                version TEXT NOT NULL,
                occurred_at TEXT NOT NULL,
                status TEXT NOT NULL CHECK (
                    status IN ('succeeded', 'failed', 'rolled_back', 'in_progress')
                ),
                commit_id TEXT,
                description TEXT,
                metadata_json TEXT NOT NULL DEFAULT '{}',
                is_demo INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL,
                UNIQUE (service, environment, version, occurred_at)
            );
            CREATE INDEX IF NOT EXISTS idx_deployments_service_time
                ON deployment_events (service, occurred_at DESC);
            CREATE INDEX IF NOT EXISTS idx_deployments_environment_time
                ON deployment_events (environment, occurred_at DESC);
            """
        )
        self._add_column_if_missing(
            "reviewed_incident_outcomes", "investigation_id", "TEXT"
        )
        self._add_column_if_missing(
            "reviewed_incident_outcomes", "idempotency_key", "TEXT"
        )
        self._connection.executescript(
            """
            CREATE UNIQUE INDEX IF NOT EXISTS idx_outcomes_idempotency
                ON reviewed_incident_outcomes (idempotency_key)
                WHERE idempotency_key IS NOT NULL;
            CREATE INDEX IF NOT EXISTS idx_outcomes_incident
                ON reviewed_incident_outcomes (incident_id, created_at DESC);
            CREATE INDEX IF NOT EXISTS idx_outcomes_investigation
                ON reviewed_incident_outcomes (investigation_id, created_at DESC);
            """
        )

    def _add_column_if_missing(self, table: str, column: str, declaration: str) -> None:
        existing = {
            row["name"]
            for row in self._connection.execute(f"PRAGMA table_info({table})")
        }
        if column not in existing:
            self._connection.execute(
                f"ALTER TABLE {table} ADD COLUMN {column} {declaration}"
            )

    @staticmethod
    def _dump(value: Any) -> str:
        return json.dumps(value, ensure_ascii=False, allow_nan=False, separators=(",", ":"))

    def seed_demo_deployments(self) -> None:
        now = datetime.now(timezone.utc).isoformat()
        with self._lock, self._connection:
            for event in DEMO_DEPLOYMENTS:
                self._connection.execute(
                    """
                    INSERT OR IGNORE INTO deployment_events (
                        deployment_id, idempotency_key, service, environment, version,
                        occurred_at, status, commit_id, description, metadata_json,
                        is_demo, created_at
                    ) VALUES (?, NULL, ?, ?, ?, ?, ?, NULL, ?, ?, 1, ?)
                    """,
                    (
                        event["deployment_id"],
                        event["service"],
                        event["environment"],
                        event["version"],
                        event["occurred_at"],
                        event["status"],
                        event["description"],
                        self._dump(event["metadata"]),
                        now,
                    ),
                )

    def create_investigation(
        self,
        payload: InvestigationCreate,
        *,
        client_request_id: str | None,
    ) -> InvestigationRecord:
        investigation_id = payload.investigation_id or str(uuid4())
        incident_id = payload.incident_context.incident_id if payload.incident_context else None
        severity = (
            payload.incident_context.severity
            if payload.incident_context and payload.incident_context.severity
            else "unknown"
        )
        report = payload.report.model_copy(
            update={
                "investigation_id": investigation_id,
                "persistence_status": "saved",
                "persistence_error": None,
            }
        )
        record = InvestigationRecord(
            investigation_id=investigation_id,
            client_request_id=client_request_id,
            incident_id=incident_id,
            severity=severity,
            status="completed",
            is_demo=payload.is_demo,
            incident_context=payload.incident_context,
            report=report,
            outcomes=[],
            created_at=datetime.now(timezone.utc),
        )
        with self._lock, self._connection:
            existing = None
            if client_request_id:
                existing = self._connection.execute(
                    "SELECT * FROM investigations WHERE client_request_id = ?",
                    (client_request_id,),
                ).fetchone()
            if existing is None:
                existing = self._connection.execute(
                    "SELECT * FROM investigations WHERE investigation_id = ?",
                    (investigation_id,),
                ).fetchone()
            if existing is not None:
                if (
                    existing["incident_id"] != incident_id
                    or existing["report_json"]
                    != self._dump(report.model_dump(mode="json"))
                ):
                    raise IdempotencyConflictError(
                        "This idempotency key is already associated with a different investigation."
                    )
                return self._investigation_from_row(existing)
            self._connection.execute(
                """
                INSERT INTO investigations (
                    investigation_id, client_request_id, incident_id, severity,
                    status, is_demo, incident_json, report_json, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    record.investigation_id,
                    client_request_id,
                    record.incident_id,
                    record.severity,
                    record.status,
                    int(record.is_demo),
                    self._dump(
                        payload.incident_context.model_dump(mode="json")
                        if payload.incident_context
                        else {}
                    ),
                    self._dump(report.model_dump(mode="json")),
                    record.created_at.isoformat(),
                ),
            )
        return record

    def get_investigation(self, investigation_id: str) -> InvestigationRecord | None:
        with self._lock:
            row = self._connection.execute(
                "SELECT * FROM investigations WHERE investigation_id = ?",
                (investigation_id,),
            ).fetchone()
            if row is None:
                return None
            outcomes = self._list_outcome_rows(
                "investigation_id = ?", (investigation_id,)
            )
        return self._investigation_from_row(row, outcomes=outcomes)

    def get_investigation_by_request_id(
        self, client_request_id: str
    ) -> InvestigationRecord | None:
        with self._lock:
            row = self._connection.execute(
                "SELECT * FROM investigations WHERE client_request_id = ?",
                (client_request_id,),
            ).fetchone()
            if row is None:
                return None
            outcomes = self._list_outcome_rows(
                "investigation_id = ?", (row["investigation_id"],)
            )
        return self._investigation_from_row(row, outcomes=outcomes)

    def list_investigations(
        self,
        *,
        query: str | None = None,
        service: str | None = None,
        severity: str | None = None,
        status: str | None = None,
        since: datetime | None = None,
        until: datetime | None = None,
        limit: int = 50,
        offset: int = 0,
        incident_id: str | None = None,
    ) -> tuple[list[InvestigationRecord], int]:
        clauses: list[str] = []
        parameters: list[object] = []
        if incident_id:
            clauses.append("incident_id = ?")
            parameters.append(incident_id)
        if service:
            clauses.append("lower(json_extract(incident_json, '$.service')) = lower(?)")
            parameters.append(service)
        if severity:
            clauses.append("severity = ?")
            parameters.append(severity)
        if status:
            clauses.append("status = ?")
            parameters.append(status)
        if since:
            clauses.append("created_at >= ?")
            parameters.append(since.astimezone(timezone.utc).isoformat())
        if until:
            clauses.append("created_at <= ?")
            parameters.append(until.astimezone(timezone.utc).isoformat())
        if query:
            search = f"%{query.strip().lower()}%"
            clauses.append(
                "(lower(incident_id) LIKE ? OR lower(json_extract(incident_json, '$.title')) LIKE ? "
                "OR lower(json_extract(incident_json, '$.service')) LIKE ? "
                "OR lower(json_extract(incident_json, '$.symptoms')) LIKE ?)"
            )
            parameters.extend([search] * 4)
        where_sql = f" WHERE {' AND '.join(clauses)}" if clauses else ""
        with self._lock:
            total = self._connection.execute(
                f"SELECT COUNT(*) FROM investigations{where_sql}", parameters
            ).fetchone()[0]
            rows = self._connection.execute(
                f"SELECT * FROM investigations{where_sql} "
                "ORDER BY created_at DESC LIMIT ? OFFSET ?",
                (*parameters, limit, offset),
            ).fetchall()
            results = []
            for row in rows:
                outcomes = self._list_outcome_rows(
                    "investigation_id = ?", (row["investigation_id"],)
                )
                results.append(self._investigation_from_row(row, outcomes=outcomes))
        return results, total

    def create_deployment(
        self,
        payload: DeploymentIn,
        *,
        idempotency_key: str | None = None,
    ) -> DeploymentEvent:
        deployment_id = payload.deployment_id or str(uuid4())
        event = DeploymentEvent(
            **payload.model_dump(exclude={"deployment_id"}),
            deployment_id=deployment_id,
            created_at=datetime.now(timezone.utc),
        )
        with self._lock, self._connection:
            existing = None
            if idempotency_key:
                existing = self._connection.execute(
                    "SELECT * FROM deployment_events WHERE idempotency_key = ?",
                    (idempotency_key,),
                ).fetchone()
            if existing is None:
                existing = self._connection.execute(
                    """
                    SELECT * FROM deployment_events
                    WHERE service = ? COLLATE NOCASE AND environment = ? COLLATE NOCASE
                      AND version = ? AND occurred_at = ?
                    """,
                    (
                        payload.service,
                        payload.environment,
                        payload.version,
                        payload.occurred_at.astimezone(timezone.utc).isoformat(),
                    ),
                ).fetchone()
            if existing is not None:
                existing_event = self._deployment_from_row(existing)
                if existing_event.model_dump(
                    exclude={"deployment_id", "created_at"}
                ) != event.model_dump(
                    exclude={"deployment_id", "created_at"}
                ):
                    raise IdempotencyConflictError(
                        "This deployment key or event identity already exists with different details."
                    )
                return existing_event
            self._connection.execute(
                """
                INSERT INTO deployment_events (
                    deployment_id, idempotency_key, service, environment, version,
                    occurred_at, status, commit_id, description, metadata_json,
                    is_demo, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    deployment_id,
                    idempotency_key,
                    payload.service,
                    payload.environment,
                    payload.version,
                    payload.occurred_at.astimezone(timezone.utc).isoformat(),
                    payload.status,
                    payload.commit_id,
                    payload.description,
                    self._dump(payload.metadata),
                    int(payload.is_demo),
                    event.created_at.isoformat(),
                ),
            )
        return event

    def get_deployment(self, deployment_id: str) -> DeploymentEvent | None:
        with self._lock:
            row = self._connection.execute(
                "SELECT * FROM deployment_events WHERE deployment_id = ?",
                (deployment_id,),
            ).fetchone()
        return self._deployment_from_row(row) if row else None

    def list_deployments(
        self,
        *,
        service: str | None = None,
        environment: str | None = None,
        since: datetime | None = None,
        until: datetime | None = None,
        limit: int = 50,
        offset: int = 0,
    ) -> tuple[list[DeploymentEvent], int]:
        clauses: list[str] = []
        parameters: list[object] = []
        for column, value in (("service", service), ("environment", environment)):
            if value:
                clauses.append(f"{column} = ? COLLATE NOCASE")
                parameters.append(value)
        if since:
            clauses.append("occurred_at >= ?")
            parameters.append(since.astimezone(timezone.utc).isoformat())
        if until:
            clauses.append("occurred_at <= ?")
            parameters.append(until.astimezone(timezone.utc).isoformat())
        where_sql = f" WHERE {' AND '.join(clauses)}" if clauses else ""
        with self._lock:
            total = self._connection.execute(
                f"SELECT COUNT(*) FROM deployment_events{where_sql}", parameters
            ).fetchone()[0]
            rows = self._connection.execute(
                f"SELECT * FROM deployment_events{where_sql} "
                "ORDER BY occurred_at DESC LIMIT ? OFFSET ?",
                (*parameters, limit, offset),
            ).fetchall()
        return [self._deployment_from_row(row) for row in rows], total

    def correlate_deployments(
        self,
        *,
        service: str,
        related_services: list[str],
        incident_at: datetime,
        window_hours: float,
        include_demo: bool = False,
    ) -> list[DeploymentCorrelation]:
        affected = {service.casefold(), *(item.casefold() for item in related_services)}
        lower_bound = incident_at.astimezone(timezone.utc) - timedelta(hours=window_hours)
        upper_bound = incident_at.astimezone(timezone.utc)
        demo_clause = "" if include_demo else "AND is_demo = 0"
        placeholders = ",".join("?" for _ in affected)
        with self._lock:
            rows = self._connection.execute(
                f"""
                SELECT * FROM deployment_events
                WHERE lower(service) IN ({placeholders})
                  AND occurred_at >= ? AND occurred_at <= ?
                  AND status != 'in_progress'
                  {demo_clause}
                ORDER BY occurred_at DESC
                """,
                (
                    *sorted(affected),
                    lower_bound.isoformat(),
                    upper_bound.isoformat(),
                ),
            ).fetchall()
        correlations = []
        for row in rows:
            event = self._deployment_from_row(row)
            minutes_before = int(
                (upper_bound - event.occurred_at.astimezone(timezone.utc)).total_seconds()
                // 60
            )
            direct = event.service.casefold() == service.casefold()
            strength = "same_service" if direct else "related_service"
            explanation = (
                f"{'Same affected service' if direct else 'Related affected service'} "
                f"deployment occurred {minutes_before} minutes before the incident, "
                f"within the configured {window_hours:g}-hour window. Temporal overlap "
                "is a lead for investigation, not evidence of causation."
            )
            correlations.append(
                DeploymentCorrelation(
                    deployment=event,
                    incident_occurred_at=upper_bound,
                    minutes_before_incident=minutes_before,
                    correlation_type=strength,
                    explanation=explanation,
                    window_hours=window_hours,
                )
            )
        return correlations

    def create_outcome(
        self,
        record: IncidentOutcomeRecord,
        *,
        idempotency_key: str | None = None,
    ) -> IncidentOutcomeRecord:
        with self._lock, self._connection:
            if idempotency_key:
                existing = self._connection.execute(
                    "SELECT * FROM reviewed_incident_outcomes WHERE idempotency_key = ?",
                    (idempotency_key,),
                ).fetchone()
                if existing:
                    same_payload = (
                        existing["incident_id"] == record.incident_id
                        and existing["reviewed_root_cause"] == record.reviewed_root_cause
                        and existing["resolution_action"] == record.resolution_action
                        and existing["outcome"] == record.outcome
                        and existing["notes"] == record.notes
                        and existing["investigation_id"] == record.investigation_id
                    )
                    if not same_payload:
                        raise IdempotencyConflictError(
                            "This outcome idempotency key is already associated with different details."
                        )
                    return self._outcome_from_row(existing)
            if record.investigation_id:
                investigation = self._connection.execute(
                    "SELECT incident_id FROM investigations WHERE investigation_id = ?",
                    (record.investigation_id,),
                ).fetchone()
                if investigation is None or investigation["incident_id"] != record.incident_id:
                    raise IdempotencyConflictError(
                        "The selected investigation does not belong to this incident."
                    )
            self._connection.execute(
                """
                INSERT INTO reviewed_incident_outcomes (
                    outcome_id, incident_id, reviewed_root_cause,
                    resolution_action, outcome, notes, created_at,
                    hindsight_retention_status, idempotency_key, investigation_id
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    record.outcome_id,
                    record.incident_id,
                    record.reviewed_root_cause,
                    record.resolution_action,
                    record.outcome,
                    record.notes,
                    record.created_at.isoformat(),
                    record.hindsight_retention_status,
                    idempotency_key,
                    record.investigation_id,
                ),
            )
        return record

    def set_hindsight_retention_status(self, outcome_id: str, status: str) -> None:
        if status not in {"retained", "failed"}:
            raise ValueError("Invalid Hindsight retention status.")
        with self._lock, self._connection:
            cursor = self._connection.execute(
                """
                UPDATE reviewed_incident_outcomes
                SET hindsight_retention_status = ?
                WHERE outcome_id = ?
                """,
                (status, outcome_id),
            )
            if cursor.rowcount != 1:
                raise LookupError("Reviewed outcome record was not found.")

    def get_outcome(self, outcome_id: str) -> IncidentOutcomeRecord | None:
        rows = self._list_outcome_rows("outcome_id = ?", (outcome_id,))
        return rows[0] if rows else None

    def list_outcomes(
        self,
        *,
        incident_id: str | None = None,
        investigation_id: str | None = None,
        limit: int = 50,
        offset: int = 0,
    ) -> tuple[list[IncidentOutcomeRecord], int]:
        clauses: list[str] = []
        parameters: list[str] = []
        if incident_id:
            clauses.append("incident_id = ?")
            parameters.append(incident_id)
        if investigation_id:
            clauses.append("investigation_id = ?")
            parameters.append(investigation_id)
        where_sql = f" WHERE {' AND '.join(clauses)}" if clauses else ""
        with self._lock:
            total = self._connection.execute(
                f"SELECT COUNT(*) FROM reviewed_incident_outcomes{where_sql}",
                parameters,
            ).fetchone()[0]
            rows = self._connection.execute(
                f"SELECT * FROM reviewed_incident_outcomes{where_sql} "
                "ORDER BY created_at DESC LIMIT ? OFFSET ?",
                (*parameters, limit, offset),
            ).fetchall()
        return [self._outcome_from_row(row) for row in rows], total

    def _list_outcome_rows(
        self, where: str, parameters: tuple[object, ...]
    ) -> list[IncidentOutcomeRecord]:
        rows = self._connection.execute(
            f"SELECT * FROM reviewed_incident_outcomes WHERE {where} "
            "ORDER BY created_at DESC",
            parameters,
        ).fetchall()
        return [self._outcome_from_row(row) for row in rows]

    @staticmethod
    def _outcome_from_row(row: sqlite3.Row) -> IncidentOutcomeRecord:
        return IncidentOutcomeRecord.model_validate(dict(row))

    def _investigation_from_row(
        self,
        row: sqlite3.Row,
        *,
        outcomes: list[IncidentOutcomeRecord] | None = None,
    ) -> InvestigationRecord:
        incident_data = json.loads(row["incident_json"])
        report_data = json.loads(row["report_json"])
        return InvestigationRecord(
            investigation_id=row["investigation_id"],
            client_request_id=row["client_request_id"],
            incident_id=row["incident_id"],
            severity=row["severity"],
            status=row["status"],
            is_demo=bool(row["is_demo"]),
            incident_context=incident_data or None,
            report=report_data,
            outcomes=outcomes if outcomes is not None else [],
            created_at=row["created_at"],
        )

    @staticmethod
    def _deployment_from_row(row: sqlite3.Row) -> DeploymentEvent:
        return DeploymentEvent(
            deployment_id=row["deployment_id"],
            service=row["service"],
            environment=row["environment"],
            version=row["version"],
            occurred_at=row["occurred_at"],
            status=row["status"],
            commit_id=row["commit_id"],
            description=row["description"],
            metadata=json.loads(row["metadata_json"]),
            is_demo=bool(row["is_demo"]),
            created_at=row["created_at"],
        )

    def close(self) -> None:
        with self._lock:
            self._connection.close()
