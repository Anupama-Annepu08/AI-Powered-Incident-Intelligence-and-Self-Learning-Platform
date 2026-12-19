from datetime import datetime, timezone
from uuid import uuid4

from app.memory import HindsightMemory, HindsightOperationError
from app.outcome_store import ReviewedOutcomeStore
from app.schemas import IncidentIn, IncidentOutcomeIn, IncidentOutcomeRecord, IncidentPage


class IncidentService:
    def create(self, memory: HindsightMemory, incident: IncidentIn) -> IncidentIn:
        memory.retain_incident(incident)
        return incident

    def list(
        self,
        memory: HindsightMemory,
        *,
        query: str | None,
        limit: int,
        offset: int,
    ) -> IncidentPage:
        return memory.list_incidents(query=query, limit=limit, offset=offset)

    def get(self, memory: HindsightMemory, incident_id: str) -> IncidentIn | None:
        return memory.get_incident(incident_id)

    def record_outcome(
        self,
        memory: HindsightMemory,
        outcome_store: ReviewedOutcomeStore,
        incident_id: str,
        reviewed_outcome: IncidentOutcomeIn,
        *,
        idempotency_key: str | None = None,
    ) -> IncidentOutcomeRecord | None:
        incident = memory.get_incident(incident_id)
        investigation = (
            outcome_store.get_investigation(reviewed_outcome.investigation_id)
            if reviewed_outcome.investigation_id
            else None
        )
        investigation_context = (
            investigation.incident_context
            if investigation and investigation.incident_id == incident_id
            else None
        )
        if incident is None and investigation_context is None:
            return None

        record = IncidentOutcomeRecord(
            outcome_id=str(uuid4()),
            incident_id=incident_id,
            investigation_id=reviewed_outcome.investigation_id,
            reviewed_root_cause=reviewed_outcome.reviewed_root_cause,
            resolution_action=reviewed_outcome.resolution_action,
            outcome=reviewed_outcome.outcome,
            notes=reviewed_outcome.notes,
            created_at=datetime.now(timezone.utc),
            hindsight_retention_status="pending",
        )
        record = outcome_store.create(record, idempotency_key=idempotency_key)
        if record.hindsight_retention_status == "retained":
            return record
        try:
            if record.investigation_id:
                memory.retain_reviewed_outcome(
                    record,
                    service=(
                        incident.service
                        if incident
                        else investigation_context.service
                    ),
                    occurred_at=(
                        incident.occurred_at
                        if incident
                        else investigation_context.occurred_at
                    ),
                    investigation_id=record.investigation_id,
                )
            else:
                memory.retain_reviewed_outcome(
                    record,
                    service=incident.service if incident else investigation_context.service,
                    occurred_at=(
                        incident.occurred_at if incident else investigation_context.occurred_at
                    ),
                )
        except HindsightOperationError:
            outcome_store.set_hindsight_retention_status(record.outcome_id, "failed")
            raise
        outcome_store.set_hindsight_retention_status(record.outcome_id, "retained")
        return record.model_copy(update={"hindsight_retention_status": "retained"})
