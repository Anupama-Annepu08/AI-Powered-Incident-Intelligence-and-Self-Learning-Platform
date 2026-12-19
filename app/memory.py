import json
from collections.abc import Callable
from datetime import datetime
from typing import Any, TypeVar

from aiohttp import ClientError
from hindsight_client import Hindsight
from hindsight_client_api.exceptions import ApiException
from pydantic import ValidationError
from urllib3.exceptions import HTTPError

from app.config import Settings, get_settings
from app.schemas import (
    IncidentIn,
    IncidentOutcomeRecord,
    IncidentPage,
    ReflectAnalysis,
)

T = TypeVar("T")
PAGE_SIZE = 100
MAX_MEMORY_UNITS_TO_SCAN = 10_000
INCIDENT_METADATA_KEY = "recall_x_incident_json"


class HindsightError(RuntimeError):
    pass


class HindsightConfigurationError(HindsightError):
    pass


class HindsightOperationError(HindsightError):
    pass


class MemoryFact:
    def __init__(self, *, text: str, memory_type: str, metadata: dict[str, Any]):
        self.text = text
        self.memory_type = memory_type
        self.metadata = metadata


class MemoryReflection:
    def __init__(self, *, structured_output: dict[str, Any] | None):
        self.structured_output = structured_output


def incident_from_memory_metadata(metadata: dict[str, Any]) -> IncidentIn | None:
    encoded_incident = metadata.get(INCIDENT_METADATA_KEY)
    if not isinstance(encoded_incident, str):
        return None
    try:
        return IncidentIn.model_validate_json(encoded_incident)
    except ValidationError as exc:
        raise HindsightOperationError(
            "Hindsight returned an incident with invalid stored metadata."
        ) from exc


class HindsightMemory:
    def __init__(self, settings: Settings | None = None):
        self.settings = settings or get_settings()

    @property
    def is_configured(self) -> bool:
        return self.settings.hindsight_configured

    def _new_client(
        self, *, timeout_seconds: float | None = None, max_attempts: int | None = None
    ) -> Hindsight:
        if not self.settings.hindsight_api_key:
            raise HindsightConfigurationError(
                "HINDSIGHT_API_KEY is not configured. Add it to the local .env file."
            )
        if not self.settings.hindsight_bank_id:
            raise HindsightConfigurationError(
                "HINDSIGHT_BANK_ID is not configured. Set the ID of your existing bank."
            )
        client_options: dict[str, Any] = {
            "base_url": self.settings.hindsight_base_url,
            "api_key": self.settings.hindsight_api_key,
            "timeout": (
                timeout_seconds
                if timeout_seconds is not None
                else self.settings.hindsight_timeout_seconds
            ),
        }
        if max_attempts is not None:
            client_options["max_attempts"] = max_attempts
        return Hindsight(**client_options)

    def _execute(
        self,
        operation: str,
        callback: Callable[[Hindsight], T],
        *,
        timeout_seconds: float | None = None,
        max_attempts: int | None = None,
    ) -> T:
        client = self._new_client(
            timeout_seconds=timeout_seconds, max_attempts=max_attempts
        )
        try:
            return callback(client)
        except ApiException as exc:
            if exc.status == 404:
                raise HindsightOperationError(
                    "The configured Hindsight bank was not found. Verify "
                    "HINDSIGHT_BANK_ID; no new bank was created."
                ) from exc
            raise HindsightOperationError(
                f"Hindsight {operation} request failed with HTTP {exc.status}. "
                "Check Cloud availability, bank access, and reflection configuration."
            ) from exc
        except TimeoutError as exc:
            timeout = (
                timeout_seconds
                if timeout_seconds is not None
                else self.settings.hindsight_timeout_seconds
            )
            raise HindsightOperationError(
                f"Hindsight {operation} timed out after {timeout:g} seconds. "
                "The operation failed and no analysis was returned; retry later "
                "or adjust HINDSIGHT_REFLECT_TIMEOUT_SECONDS if Cloud is healthy."
            ) from exc
        except ClientError as exc:
            raise HindsightOperationError(
                f"Hindsight {operation} connection failed or the server disconnected. "
                "Check Hindsight Cloud status and retry; no result was returned."
            ) from exc
        except (HTTPError, OSError) as exc:
            raise HindsightOperationError(
                f"Could not reach Hindsight during {operation}. Check the Cloud URL "
                "and network connection; no result was returned."
            ) from exc
        finally:
            client.close()

    def check_connection(self) -> None:
        self._execute(
            "connection check",
            lambda client: client.get_bank_config(
                bank_id=self.settings.hindsight_bank_id
            ),
        )

    def retain_incident(self, incident: IncidentIn) -> None:
        def retain(client: Hindsight) -> None:
            # Hindsight can create a bank on writes, so confirm this ID exists first.
            client.get_bank_config(bank_id=self.settings.hindsight_bank_id)
            result = client.retain(
                bank_id=self.settings.hindsight_bank_id,
                content=self._render_incident(incident),
                timestamp=incident.occurred_at,
                context="RECALL-X production incident record",
                document_id=f"recall-x-incident-{incident.incident_id}",
                metadata={
                    "recall_x_type": "incident",
                    "incident_id": incident.incident_id,
                    "service": incident.service,
                    "outcome": incident.outcome,
                    "occurred_at": incident.occurred_at.isoformat(),
                    INCIDENT_METADATA_KEY: incident.model_dump_json(),
                },
            )
            if not result.success:
                raise HindsightOperationError(
                    "Hindsight did not confirm that the incident was retained."
                )

        self._execute("retain", retain)

    def retain_reviewed_outcome(
        self,
        record: IncidentOutcomeRecord,
        *,
        service: str,
        occurred_at: datetime,
        investigation_id: str | None = None,
    ) -> None:
        content = (
            f"Engineer-reviewed outcome for incident {record.incident_id}\n"
            f"Affected service: {service}\n"
            f"Reviewed root cause: {record.reviewed_root_cause}\n"
            f"Resolution action: {record.resolution_action}\n"
            f"Action outcome: {record.outcome}\n"
            f"Review notes: {record.notes or 'None provided'}\n"
            "This is an engineer-reviewed outcome, separate from the original "
            "incident record."
        )

        def retain(client: Hindsight) -> None:
            client.get_bank_config(bank_id=self.settings.hindsight_bank_id)
            result = client.retain(
                bank_id=self.settings.hindsight_bank_id,
                content=content,
                timestamp=record.created_at,
                context="RECALL-X engineer-reviewed incident outcome",
                document_id=f"recall-x-outcome-{record.outcome_id}",
                metadata={
                    "recall_x_type": "reviewed_outcome",
                    "outcome_id": record.outcome_id,
                    "incident_id": record.incident_id,
                    "investigation_id": investigation_id,
                    "service": service,
                    "reviewed_root_cause": record.reviewed_root_cause,
                    "action": record.resolution_action,
                    "outcome": record.outcome,
                    "notes": record.notes,
                    "reviewed_at": record.created_at.isoformat(),
                    "incident_occurred_at": occurred_at.isoformat(),
                },
            )
            if not result.success:
                raise HindsightOperationError(
                    "Hindsight did not confirm that the reviewed outcome was retained."
                )

        self._execute("retain reviewed outcome", retain)

    def list_incidents(
        self, *, query: str | None = None, limit: int = 50, offset: int = 0
    ) -> IncidentPage:
        def list_records(client: Hindsight) -> IncidentPage:
            first_page = client.list_memories(
                bank_id=self.settings.hindsight_bank_id,
                search_query=query,
                limit=PAGE_SIZE,
                offset=0,
            )
            total_memory_units = first_page.total
            if total_memory_units > MAX_MEMORY_UNITS_TO_SCAN:
                raise HindsightOperationError(
                    "The matched Hindsight result set exceeds the safe listing "
                    "limit. Narrow the query and try again."
                )

            memory_items = list(first_page.items)
            current_offset = len(first_page.items)
            while current_offset < total_memory_units:
                page = client.list_memories(
                    bank_id=self.settings.hindsight_bank_id,
                    search_query=query,
                    limit=PAGE_SIZE,
                    offset=current_offset,
                )
                if not page.items:
                    raise HindsightOperationError(
                        "Hindsight returned an incomplete memory listing."
                    )
                memory_items.extend(page.items)
                current_offset += len(page.items)

            incidents: dict[str, IncidentIn] = {}
            for item in memory_items:
                metadata = item.metadata or {}
                if metadata.get("recall_x_type") != "incident":
                    continue
                incident = incident_from_memory_metadata(metadata)
                if incident is not None:
                    incidents.setdefault(incident.incident_id, incident)

            ordered = sorted(
                incidents.values(),
                key=lambda item: (item.occurred_at, item.incident_id),
                reverse=True,
            )
            return IncidentPage(
                items=ordered[offset : offset + limit],
                total=len(ordered),
                limit=limit,
                offset=offset,
            )

        return self._execute("list incidents", list_records)

    def get_incident(self, incident_id: str) -> IncidentIn | None:
        page = self.list_incidents(query=incident_id, limit=PAGE_SIZE, offset=0)
        return next(
            (incident for incident in page.items if incident.incident_id == incident_id),
            None,
        )

    def recall_incidents(self, query: str) -> list[MemoryFact]:
        def recall(client: Hindsight) -> list[MemoryFact]:
            response = client.recall(
                bank_id=self.settings.hindsight_bank_id,
                query=query,
                types=["world", "experience", "observation"],
                budget="high",
                max_tokens=5000,
            )
            return [
                MemoryFact(
                    text=item.text,
                    memory_type=item.type,
                    metadata=item.metadata or {},
                )
                for item in response.results
            ]

        return self._execute("recall", recall)

    def reflect(
        self, query: str, response_schema: dict[str, Any]
    ) -> MemoryReflection:
        def reflect_with_memory(client: Hindsight) -> MemoryReflection:
            response = client.reflect(
                bank_id=self.settings.hindsight_bank_id,
                query=query,
                budget="mid",
                max_tokens=1200,
                response_schema=response_schema,
                include_facts=True,
            )
            if response.structured_output_error:
                raise HindsightOperationError(
                    "Hindsight reflection completed but structured output generation "
                    "failed. Check the bank's model configuration and retry."
                )
            return MemoryReflection(
                structured_output=response.structured_output,
            )

        return self._execute(
            "reflect",
            reflect_with_memory,
            timeout_seconds=self.settings.hindsight_reflect_timeout_seconds,
            max_attempts=1,
        )

    @staticmethod
    def _render_incident(incident: IncidentIn) -> str:
        confirmed_cause = incident.confirmed_root_cause or "Not confirmed"
        suspected_cause = incident.suspected_cause or "Not provided"
        related_services = ", ".join(incident.related_services) or "None listed"
        changes = "\n".join(f"- {change}" for change in incident.deployment_changes)
        if not changes:
            changes = "- None reported"
        steps = "\n".join(
            f"- [{step.outcome}] {step.action}" for step in incident.resolution_steps
        )
        if not steps:
            steps = "- No outcome-classified recovery steps recorded"
        resolution = incident.resolution or "No free-text resolution notes"
        return (
            f"Incident ID: {incident.incident_id}\n"
            f"Title: {incident.title}\n"
            f"Affected service: {incident.service}\n"
            f"Related services: {related_services}\n"
            f"Symptoms: {incident.symptoms}\n"
            f"Confirmed root cause: {confirmed_cause}\n"
            f"Unverified suspected cause: {suspected_cause}\n"
            f"Deployment or configuration changes:\n{changes}\n"
            f"Recovery steps and recorded outcomes:\n{steps}\n"
            f"Unclassified resolution notes: {resolution}\n"
            f"Incident outcome: {incident.outcome}\n"
            f"Occurred at: {incident.occurred_at.isoformat()}\n"
            "Treat suspected causes as hypotheses, not confirmed facts. "
            "Only the explicitly confirmed root-cause field is a confirmed cause."
        )
