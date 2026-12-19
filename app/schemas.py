from __future__ import annotations

import json
from datetime import datetime, timezone
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator


class ResolutionStep(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")

    action: str = Field(min_length=3, max_length=1000)
    outcome: Literal["successful", "unsuccessful", "unknown"] = "unknown"


class IncidentIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")

    incident_id: str = Field(
        min_length=2,
        max_length=80,
        pattern=r"^[A-Za-z0-9][A-Za-z0-9._:-]{1,79}$",
    )
    title: str = Field(min_length=3, max_length=200)
    service: str = Field(min_length=2, max_length=100)
    related_services: list[str] = Field(default_factory=list, max_length=50)
    symptoms: str = Field(min_length=5, max_length=4000)
    suspected_cause: str | None = Field(default=None, max_length=2000)
    confirmed_root_cause: str | None = Field(default=None, max_length=2000)
    deployment_changes: list[str] = Field(default_factory=list, max_length=50)
    resolution: str | None = Field(
        default=None,
        max_length=4000,
        description="Legacy free-text resolution notes; not treated as a successful action.",
    )
    resolution_steps: list[ResolutionStep] = Field(default_factory=list, max_length=100)
    outcome: Literal["resolved", "unresolved", "monitoring"] = "unresolved"
    occurred_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

    @field_validator("occurred_at")
    @classmethod
    def require_timezone(cls, value: datetime) -> datetime:
        if value.tzinfo is None or value.utcoffset() is None:
            raise ValueError("occurred_at must include a timezone.")
        return value.astimezone(timezone.utc)

    @field_validator("related_services", "deployment_changes")
    @classmethod
    def reject_blank_items(cls, values: list[str]) -> list[str]:
        if any(not value.strip() for value in values):
            raise ValueError("List entries must not be blank.")
        return [value.strip() for value in values]


class AnalyzeIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")

    service: str = Field(min_length=2, max_length=100)
    symptoms: str = Field(min_length=5, max_length=4000)
    related_services: list[str] = Field(default_factory=list, max_length=50)
    deployment_changes: list[str] = Field(default_factory=list, max_length=50)
    incident_context: IncidentContext | None = None
    is_demo: bool = False


class WhatIfIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")

    service: str = Field(min_length=2, max_length=100)
    scenario: str = Field(min_length=5, max_length=4000)
    related_services: list[str] = Field(default_factory=list, max_length=50)
    deployment_changes: list[str] = Field(default_factory=list, max_length=50)


class IncidentPage(BaseModel):
    items: list[IncidentIn]
    total: int
    limit: int
    offset: int


class IncidentOutcomeIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")

    reviewed_root_cause: str = Field(min_length=3, max_length=2000)
    resolution_action: str = Field(min_length=3, max_length=1000)
    outcome: Literal["successful", "unsuccessful"]
    notes: str | None = Field(default=None, max_length=4000)
    investigation_id: str | None = Field(default=None, min_length=16, max_length=80)


class IncidentOutcomeRecord(BaseModel):
    outcome_id: str
    incident_id: str
    investigation_id: str | None = None
    reviewed_root_cause: str
    resolution_action: str
    outcome: Literal["successful", "unsuccessful"]
    notes: str | None
    created_at: datetime
    hindsight_retention_status: Literal["pending", "retained", "failed"]


class RootCauseHypothesis(BaseModel):
    rank: int = Field(ge=1)
    cause: str
    confidence: Literal["low", "medium", "high"]
    status: Literal["unverified"] = "unverified"
    rationale: str | None
    supporting_incident_ids: list[str] = Field(default_factory=list)


class ReflectHypothesis(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")

    cause: str = Field(min_length=1)
    confidence: Literal["low", "medium", "high"] = Field(
        description="Must be exactly low, medium, or high."
    )
    rationale: str | None = Field(
        description="Evidence-based rationale, or null when none is supported."
    )
    supporting_incident_ids: list[str] = Field(
        description="Retrieved incident IDs supporting this hypothesis; [] if none."
    )

    @field_validator("cause")
    @classmethod
    def require_nonblank_cause(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("cause must not be blank.")
        return value


class ReflectAnalysis(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")

    similar_incident_ids: list[str] = Field(
        description="Retrieved incident IDs that are similar; [] if none."
    )
    recurring_patterns: list[str] = Field(
        description="Patterns supported by retrieved evidence; [] if none."
    )
    root_cause_hypotheses: list[ReflectHypothesis] = Field(
        description="Unverified cause hypotheses; [] if evidence supports none."
    )
    investigation_steps: list[str] = Field(
        description="Safe, non-destructive investigation steps; [] if none."
    )
    missing_evidence: list[str] = Field(
        description="Evidence needed to assess the incident; [] if none."
    )


class MemoryEvidence(BaseModel):
    memory_type: str
    text: str
    incident_id: str | None = None
    service: str | None = None
    outcome: str | None = None
    occurred_at: datetime | None = None


class SimilarIncident(BaseModel):
    rank: int
    incident_id: str
    title: str
    service: str
    related_services: list[str]
    symptoms: str
    suspected_cause: str | None
    confirmed_root_cause: str | None
    deployment_changes: list[str]
    resolution: str | None
    resolution_steps: list[ResolutionStep]
    outcome: Literal["resolved", "unresolved", "monitoring"]
    occurred_at: datetime
    match_reasons: list[str]


class RecoveryActionEvidence(BaseModel):
    incident_id: str
    service: str
    action: str
    outcome: Literal["successful", "unsuccessful"]


class IncidentContext(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")

    incident_id: str | None = Field(
        default=None,
        min_length=2,
        max_length=80,
        pattern=r"^[A-Za-z0-9][A-Za-z0-9._:-]{1,79}$",
    )
    title: str | None = Field(default=None, min_length=3, max_length=200)
    severity: Literal["critical", "high", "medium", "low", "unknown"] = "unknown"
    service: str = Field(
        min_length=2,
        max_length=100,
        pattern=r"^[A-Za-z0-9][A-Za-z0-9._:-]{1,99}$",
    )
    related_services: list[str] = Field(default_factory=list, max_length=50)
    symptoms: str = Field(min_length=5, max_length=4000)
    occurred_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    suspected_cause: str | None = Field(default=None, max_length=2000)
    confirmed_root_cause: str | None = Field(default=None, max_length=2000)
    deployment_changes: list[str] = Field(default_factory=list, max_length=50)

    @field_validator("occurred_at")
    @classmethod
    def require_timezone(cls, value: datetime) -> datetime:
        if value.tzinfo is None or value.utcoffset() is None:
            raise ValueError("occurred_at must include a timezone.")
        return value.astimezone(timezone.utc)

    @field_validator("related_services", "deployment_changes")
    @classmethod
    def reject_blank_items(cls, values: list[str]) -> list[str]:
        if any(not value.strip() for value in values):
            raise ValueError("List entries must not be blank.")
        return [value.strip() for value in values]


class DeploymentIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")

    deployment_id: str | None = Field(default=None, min_length=2, max_length=100)
    service: str = Field(
        min_length=2,
        max_length=100,
        pattern=r"^[A-Za-z0-9][A-Za-z0-9._:-]{1,99}$",
    )
    environment: str = Field(
        min_length=2,
        max_length=80,
        pattern=r"^[A-Za-z0-9][A-Za-z0-9._:-]{1,79}$",
    )
    version: str = Field(min_length=1, max_length=160)
    occurred_at: datetime
    status: Literal["succeeded", "failed", "rolled_back", "in_progress"]
    commit_id: str | None = Field(default=None, max_length=128)
    description: str | None = Field(default=None, max_length=2000)
    metadata: dict[str, object] = Field(default_factory=dict)
    is_demo: bool = False

    @field_validator("occurred_at")
    @classmethod
    def require_timezone(cls, value: datetime) -> datetime:
        if value.tzinfo is None or value.utcoffset() is None:
            raise ValueError("occurred_at must include a timezone.")
        return value.astimezone(timezone.utc)

    @field_validator("metadata")
    @classmethod
    def require_json_metadata(cls, value: dict[str, object]) -> dict[str, object]:
        try:
            json.dumps(value, allow_nan=False)
        except (TypeError, ValueError) as exc:
            raise ValueError("metadata must contain only finite JSON values.") from exc
        return value


class DeploymentEvent(DeploymentIn):
    deployment_id: str
    created_at: datetime


class DeploymentCorrelation(BaseModel):
    deployment: DeploymentEvent
    incident_occurred_at: datetime
    minutes_before_incident: int = Field(ge=0)
    correlation_type: Literal["same_service", "related_service"]
    explanation: str
    window_hours: float = Field(gt=0)


class DeploymentPage(BaseModel):
    items: list[DeploymentEvent]
    total: int
    limit: int
    offset: int


class IntelligenceReport(BaseModel):
    analysis_type: Literal["incident", "what-if"]
    service: str
    scenario: str | None = None
    similar_incidents: list[SimilarIncident]
    recurring_patterns: list[str]
    root_cause_hypotheses: list[RootCauseHypothesis]
    recommended_investigation_steps: list[str]
    successful_recovery_actions: list[RecoveryActionEvidence]
    unsuccessful_recovery_actions: list[RecoveryActionEvidence]
    missing_evidence: list[str]
    retrieved_memories: list[MemoryEvidence]
    note: str = (
        "Root-cause entries are unverified hypotheses. Validate them against incident "
        "evidence before acting. No prediction accuracy is claimed."
    )
    investigation_id: str | None = None
    persistence_status: Literal["saved", "failed", "not_applicable"] = "not_applicable"
    persistence_error: str | None = None
    deployment_correlations: list[DeploymentCorrelation] = Field(default_factory=list)


class InvestigationCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    investigation_id: str | None = Field(default=None, min_length=16, max_length=80)
    incident_context: IncidentContext | None = None
    report: IntelligenceReport
    is_demo: bool = False


class InvestigationRecord(BaseModel):
    investigation_id: str
    client_request_id: str | None
    incident_id: str | None
    severity: str
    status: Literal["completed"]
    is_demo: bool
    incident_context: IncidentContext | None
    report: IntelligenceReport
    outcomes: list[IncidentOutcomeRecord] = Field(default_factory=list)
    created_at: datetime


class InvestigationPage(BaseModel):
    items: list[InvestigationRecord]
    total: int
    limit: int
    offset: int


class OutcomePage(BaseModel):
    items: list[IncidentOutcomeRecord]
    total: int
    limit: int
    offset: int
