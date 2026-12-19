import json
import sqlite3
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app
from app.memory import MemoryFact, MemoryReflection
from app.outcome_store import ReviewedOutcomeStore
from app.persistence import DEMO_DEPLOYMENTS, PersistentStore
from app.schemas import (
    DeploymentIn,
    IncidentContext,
    IncidentIn,
    IntelligenceReport,
    InvestigationCreate,
)


class AnalysisMemory:
    is_configured = True

    def __init__(self):
        self.incidents: dict[str, IncidentIn] = {}
        self.retained_outcomes = []
        self.fail_retention = False

    def recall_incidents(self, query: str) -> list[MemoryFact]:
        return []

    def reflect(self, query: str, response_schema: dict) -> MemoryReflection:
        return MemoryReflection(
            structured_output={
                "similar_incident_ids": [],
                "recurring_patterns": [],
                "root_cause_hypotheses": [],
                "investigation_steps": ["Inspect service health and request errors."],
                "missing_evidence": ["Current service telemetry."],
            }
        )

    def get_incident(self, incident_id: str) -> IncidentIn | None:
        return self.incidents.get(incident_id)

    def retain_reviewed_outcome(
        self,
        record,
        *,
        service: str,
        occurred_at: datetime,
        investigation_id: str | None = None,
    ) -> None:
        if self.fail_retention:
            from app.memory import HindsightOperationError

            raise HindsightOperationError("Synthetic test failure.")
        self.retained_outcomes.append((record, service, occurred_at, investigation_id))


def report_payload() -> IntelligenceReport:
    return IntelligenceReport(
        analysis_type="incident",
        service="payments-api",
        similar_incidents=[],
        recurring_patterns=[],
        root_cause_hypotheses=[],
        recommended_investigation_steps=["Inspect service health and request errors."],
        successful_recovery_actions=[],
        unsuccessful_recovery_actions=[],
        missing_evidence=["Current service telemetry."],
        retrieved_memories=[],
    )


def context_payload(
    *,
    incident_id: str | None = "INC-PERSIST-001",
    service: str = "payments-api",
    occurred_at: datetime | None = None,
) -> IncidentContext:
    return IncidentContext(
        incident_id=incident_id,
        title="Payment requests timing out",
        severity="high",
        service=service,
        related_services=["checkout", "postgres-primary"],
        symptoms="Payment requests exceed the gateway timeout.",
        occurred_at=occurred_at or datetime.now(timezone.utc),
        deployment_changes=["Connection pool setting unchanged"],
    )


class PersistentApiTests(unittest.TestCase):
    def setUp(self):
        self.memory = AnalysisMemory()
        self.store = ReviewedOutcomeStore(":memory:")
        self.settings = Settings(
            hindsight_api_key="test-key",
            hindsight_base_url="https://api.hindsight.ai",
            hindsight_bank_id="existing-test-bank",
        )
        self.context = TestClient(create_app(self.settings, self.memory, self.store))
        self.client = self.context.__enter__()

    def tearDown(self):
        self.context.__exit__(None, None, None)
        self.store.close()

    def _deployment(
        self,
        deployment_id: str,
        *,
        service: str = "payments-api",
        occurred_at: datetime | None = None,
        is_demo: bool = False,
    ) -> DeploymentIn:
        return DeploymentIn(
            deployment_id=deployment_id,
            service=service,
            environment="production",
            version=f"release-{deployment_id}",
            occurred_at=occurred_at or datetime.now(timezone.utc) - timedelta(minutes=15),
            status="succeeded",
            is_demo=is_demo,
        )

    def test_analysis_is_saved_and_retrievable_after_store_reopen(self):
        with tempfile.TemporaryDirectory() as temporary_directory:
            database = Path(temporary_directory) / "echo.sqlite3"
            first = PersistentStore(database)
            investigation = first.create_investigation(
                InvestigationCreate(
                    incident_context=context_payload(),
                    report=report_payload(),
                ),
                client_request_id="analysis-request-001",
            )
            first.close()

            reopened = PersistentStore(database)
            try:
                retrieved = reopened.get_investigation(investigation.investigation_id)
                self.assertIsNotNone(retrieved)
                self.assertEqual(retrieved.report.service, "payments-api")
                self.assertEqual(retrieved.incident_id, "INC-PERSIST-001")
                self.assertEqual(retrieved.report.persistence_status, "saved")
                page, total = reopened.list_investigations(service="payments-api")
                self.assertEqual(total, 1)
                self.assertEqual(page[0].investigation_id, investigation.investigation_id)
            finally:
                reopened.close()

    def test_analyze_endpoint_persists_report_and_reuses_idempotency_key(self):
        body = {
            "service": "payments-api",
            "symptoms": "Payment requests exceed the gateway timeout.",
            "related_services": ["checkout"],
            "deployment_changes": [],
            "incident_context": context_payload().model_dump(mode="json"),
        }
        first = self.client.post(
            "/analyze", json=body, headers={"Idempotency-Key": "analysis-key-001"}
        )
        self.assertEqual(first.status_code, 200)
        self.assertEqual(first.json()["persistence_status"], "saved")
        investigation_id = first.json()["investigation_id"]

        page = self.client.get("/investigations?service=payments-api")
        self.assertEqual(page.status_code, 200)
        self.assertEqual(page.json()["total"], 1)
        self.assertEqual(page.json()["items"][0]["investigation_id"], investigation_id)

        repeated = self.client.get(f"/investigations/{investigation_id}")
        self.assertEqual(repeated.status_code, 200)
        self.assertEqual(repeated.json()["report"]["service"], "payments-api")

    def test_investigation_idempotency_rejects_reuse_with_different_report(self):
        payload = InvestigationCreate(
            incident_context=context_payload(),
            report=report_payload(),
        )
        self.store.create_investigation(payload, client_request_id="same-key-001")
        changed_report = report_payload().model_copy(update={"service": "checkout"})
        with self.assertRaisesRegex(ValueError, "different investigation"):
            self.store.create_investigation(
                payload.model_copy(update={"report": changed_report}),
                client_request_id="same-key-001",
            )

    def test_incident_investigation_filter_and_date_service_filters(self):
        context = context_payload()
        saved = self.store.create_investigation(
            InvestigationCreate(incident_context=context, report=report_payload()),
            client_request_id=None,
        )
        by_incident = self.client.get(
            f"/incidents/{context.incident_id}/investigations"
        )
        self.assertEqual(by_incident.status_code, 200)
        self.assertEqual(by_incident.json()["items"][0]["investigation_id"], saved.investigation_id)
        self.assertEqual(
            self.client.get("/investigations?service=unknown-service").json()["total"],
            0,
        )
        self.assertEqual(
            self.client.get("/investigations?severity=high").json()["total"], 1
        )

    def test_deployment_event_creation_filtering_and_retrieval(self):
        payload = self._deployment("DEP-API-001")
        created = self.client.post(
            "/deployments",
            json=payload.model_dump(mode="json"),
            headers={"Idempotency-Key": "deployment-key-001"},
        )
        self.assertEqual(created.status_code, 201)
        deployment_id = created.json()["deployment_id"]
        retrieved = self.client.get(f"/deployments/{deployment_id}")
        self.assertEqual(retrieved.status_code, 200)
        self.assertEqual(retrieved.json()["service"], "payments-api")
        filtered = self.client.get("/deployments?service=payments-api&environment=production")
        self.assertGreaterEqual(filtered.json()["total"], 1)
        self.assertEqual(self.client.get("/deployments?service=unrelated").json()["total"], 0)

    def test_deployment_validation_rejects_naive_timestamp(self):
        body = {
            "service": "payments-api",
            "environment": "production",
            "version": "release-1",
            "occurred_at": "2026-12-19T10:00:00",
            "status": "succeeded",
        }
        self.assertEqual(self.client.post("/deployments", json=body).status_code, 422)

    def test_deployment_correlation_respects_service_window_and_direction(self):
        incident_time = datetime(2026, 12, 19, 10, 0, tzinfo=timezone.utc)
        self.store.create_deployment(
            self._deployment(
                "DEP-DIRECT",
                service="payments-api",
                occurred_at=incident_time - timedelta(minutes=12),
            )
        )
        self.store.create_deployment(
            self._deployment(
                "DEP-RELATED",
                service="postgres-primary",
                occurred_at=incident_time - timedelta(hours=2),
            )
        )
        self.store.create_deployment(
            self._deployment(
                "DEP-TOO-OLD",
                service="payments-api",
                occurred_at=incident_time - timedelta(hours=25),
            )
        )
        self.store.create_deployment(
            self._deployment(
                "DEP-FUTURE",
                service="payments-api",
                occurred_at=incident_time + timedelta(minutes=1),
            )
        )
        matches = self.store.correlate_deployments(
            service="payments-api",
            related_services=["postgres-primary"],
            incident_at=incident_time,
            window_hours=24,
        )
        self.assertEqual({match.deployment.deployment_id for match in matches}, {"DEP-DIRECT", "DEP-RELATED"})
        direct = next(match for match in matches if match.deployment.deployment_id == "DEP-DIRECT")
        self.assertEqual(direct.minutes_before_incident, 12)
        self.assertEqual(direct.correlation_type, "same_service")
        self.assertIn("not evidence of causation", direct.explanation)

    def test_demo_deployment_seeds_are_labeled_and_idempotent(self):
        self.store.seed_demo_deployments()
        self.store.seed_demo_deployments()
        items, total = self.store.list_deployments()
        demos = [item for item in items if item.is_demo]
        self.assertEqual(len(DEMO_DEPLOYMENTS), 5)
        self.assertEqual(len(demos), 5)
        self.assertEqual(total, 5)
        self.assertTrue(all(item.deployment_id.startswith("DEMO-") for item in demos))

    def test_outcome_persistence_is_linked_and_idempotent(self):
        incident = IncidentIn(
            incident_id="INC-PERSIST-001",
            title="Payment requests timing out",
            service="payments-api",
            symptoms="Payment requests exceed the gateway timeout.",
        )
        self.memory.incidents[incident.incident_id] = incident
        investigation = self.store.create_investigation(
            InvestigationCreate(
                incident_context=context_payload(),
                report=report_payload(),
            ),
            client_request_id=None,
        )
        body = {
            "reviewed_root_cause": "The connection pool reached its configured limit.",
            "resolution_action": "Reduced retries and corrected pool capacity.",
            "outcome": "successful",
            "investigation_id": investigation.investigation_id,
        }
        headers = {"Idempotency-Key": "outcome-request-001"}
        first = self.client.post(
            f"/incidents/{incident.incident_id}/outcomes",
            json=body,
            headers=headers,
        )
        again = self.client.post(
            f"/incidents/{incident.incident_id}/outcomes",
            json=body,
            headers=headers,
        )
        self.assertEqual(first.status_code, 201)
        self.assertEqual(again.status_code, 201)
        self.assertEqual(first.json()["outcome_id"], again.json()["outcome_id"])
        self.assertEqual(len(self.memory.retained_outcomes), 1)
        self.assertEqual(
            self.client.get("/outcomes?incident_id=INC-PERSIST-001").json()["total"],
            1,
        )
        history = self.client.get(
            f"/investigations/{investigation.investigation_id}"
        ).json()
        self.assertEqual(len(history["outcomes"]), 1)

    def test_outcome_retry_uses_the_same_record_after_hindsight_failure(self):
        incident = IncidentIn(
            incident_id="INC-RETRY-001",
            title="Checkout requests timing out",
            service="checkout",
            symptoms="Checkout requests time out during peak traffic.",
        )
        self.memory.incidents[incident.incident_id] = incident
        body = {
            "reviewed_root_cause": "Connection pool capacity was insufficient.",
            "resolution_action": "Adjusted pool capacity and retry limits.",
            "outcome": "successful",
        }
        headers = {"Idempotency-Key": "outcome-retry-001"}
        self.memory.fail_retention = True
        failed = self.client.post(
            f"/incidents/{incident.incident_id}/outcomes",
            json=body,
            headers=headers,
        )
        self.assertEqual(failed.status_code, 502)
        self.assertEqual(
            self.store.list_outcomes(incident_id=incident.incident_id)[0][0]
            .hindsight_retention_status,
            "failed",
        )
        self.memory.fail_retention = False
        retried = self.client.post(
            f"/incidents/{incident.incident_id}/outcomes",
            json=body,
            headers=headers,
        )
        self.assertEqual(retried.status_code, 201)
        self.assertEqual(retried.json()["hindsight_retention_status"], "retained")
        self.assertEqual(self.store.list_outcomes(incident_id=incident.incident_id)[1], 1)

    def test_what_if_does_not_create_incident_or_investigation(self):
        response = self.client.post(
            "/what-if",
            json={
                "service": "payments-api",
                "scenario": "What if the connection pool limit were reduced?",
                "related_services": [],
                "deployment_changes": [],
            },
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["analysis_type"], "what-if")
        self.assertEqual(self.client.get("/investigations").json()["total"], 0)
        self.assertEqual(self.memory.incidents, {})

    def test_old_outcome_schema_is_upgraded_without_losing_rows(self):
        with tempfile.TemporaryDirectory() as temporary_directory:
            database = Path(temporary_directory) / "legacy.sqlite3"
            connection = sqlite3.connect(database)
            connection.execute(
                """
                CREATE TABLE reviewed_incident_outcomes (
                    outcome_id TEXT PRIMARY KEY,
                    incident_id TEXT NOT NULL,
                    reviewed_root_cause TEXT NOT NULL,
                    resolution_action TEXT NOT NULL,
                    outcome TEXT NOT NULL,
                    notes TEXT,
                    created_at TEXT NOT NULL,
                    hindsight_retention_status TEXT NOT NULL
                )
                """
            )
            connection.execute(
                """
                INSERT INTO reviewed_incident_outcomes VALUES
                ('legacy-001', 'INC-LEGACY', 'Cause confirmed', 'Action taken',
                 'successful', NULL, '2026-12-19T00:00:00+00:00', 'retained')
                """
            )
            connection.commit()
            connection.close()

            upgraded = PersistentStore(database)
            try:
                record = upgraded.get_outcome("legacy-001")
                self.assertIsNotNone(record)
                self.assertEqual(record.incident_id, "INC-LEGACY")
                self.assertIsNone(record.investigation_id)
            finally:
                upgraded.close()


if __name__ == "__main__":
    unittest.main()
