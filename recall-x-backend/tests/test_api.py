import json
import unittest
from datetime import datetime, timezone
import os
from types import SimpleNamespace
from unittest.mock import Mock, patch

from aiohttp import ServerDisconnectedError
from fastapi.testclient import TestClient
from groq import APIError
from hindsight_client_api.exceptions import ApiException
from hindsight_client_api.models.reflect_request import ReflectRequest

from app.config import DEFAULT_GROQ_MODEL, Settings, _timeout_setting, get_settings
from app.main import create_app
from app.memory import (
    HindsightMemory,
    HindsightOperationError,
    MemoryFact,
    MemoryReflection,
)
from app.outcome_store import ReviewedOutcomeStore
from app.schemas import (
    IncidentIn,
    IncidentOutcomeRecord,
    IncidentPage,
    ReflectAnalysis,
)
from app.services.intelligence_service import IntelligenceService


class FakeMemory:
    is_configured = True

    def __init__(self):
        self.incidents: dict[str, IncidentIn] = {}
        self.retained: list[IncidentIn] = []
        self.retained_outcomes = []
        self.outcome_failure: Exception | None = None
        self.fail_with: Exception | None = None
        self.reflect_failure: Exception | None = None
        self.reflection_result: dict | None = None
        self.has_reflection_result = False
        self.reflect_calls = 0
        self.reflection_queries: list[str] = []

    def retain_incident(self, incident: IncidentIn) -> None:
        if self.fail_with:
            raise self.fail_with
        self.retained.append(incident)
        self.incidents[incident.incident_id] = incident

    def list_incidents(
        self, *, query: str | None = None, limit: int = 50, offset: int = 0
    ) -> IncidentPage:
        incidents = list(self.incidents.values())
        if query:
            needle = query.casefold()
            incidents = [
                incident
                for incident in incidents
                if needle
                in " ".join(
                    (
                        incident.incident_id,
                        incident.title,
                        incident.service,
                        incident.symptoms,
                    )
                ).casefold()
            ]
        return IncidentPage(
            items=incidents[offset : offset + limit],
            total=len(incidents),
            limit=limit,
            offset=offset,
        )

    def get_incident(self, incident_id: str) -> IncidentIn | None:
        return self.incidents.get(incident_id)

    def retain_reviewed_outcome(
        self, record, *, service: str, occurred_at, investigation_id=None
    ) -> None:
        if self.outcome_failure:
            raise self.outcome_failure
        self.retained_outcomes.append((record, service, occurred_at))

    def recall_incidents(self, query: str) -> list[MemoryFact]:
        incident_facts = [
            MemoryFact(
                text=f"Historical incident {incident.incident_id}: {incident.symptoms}",
                memory_type="experience",
                metadata={
                    "incident_id": incident.incident_id,
                    "service": incident.service,
                    "outcome": incident.outcome,
                    "occurred_at": incident.occurred_at.isoformat(),
                    "recall_x_type": "incident",
                    "recall_x_incident_json": incident.model_dump_json(),
                },
            )
            for incident in self.incidents.values()
        ]
        outcome_facts = [
            MemoryFact(
                text=(
                    f"Engineer-reviewed root cause: {record.reviewed_root_cause}. "
                    f"Resolution action: {record.resolution_action}. "
                    f"Outcome: {record.outcome}."
                ),
                memory_type="experience",
                metadata={
                    "recall_x_type": "reviewed_outcome",
                    "incident_id": record.incident_id,
                    "service": service,
                    "action": record.resolution_action,
                    "outcome": record.outcome,
                    "reviewed_root_cause": record.reviewed_root_cause,
                    "occurred_at": record.created_at.isoformat(),
                },
            )
            for record, service, _ in self.retained_outcomes
        ]
        return incident_facts + outcome_facts

    def reflect(self, query: str, response_schema: dict) -> MemoryReflection:
        self.reflect_calls += 1
        self.reflection_queries.append(query)
        if self.reflect_failure:
            raise self.reflect_failure
        if self.has_reflection_result:
            return MemoryReflection(structured_output=self.reflection_result)
        incident_ids = list(self.incidents)
        return MemoryReflection(
            structured_output={
                "similar_incident_ids": incident_ids + ["NON-EXISTENT"],
                "recurring_patterns": ["Connection pool saturation preceded timeouts."],
                "root_cause_hypotheses": [
                    {
                        "cause": "Connection pool exhaustion",
                        "confidence": "medium",
                        "rationale": "A related historical incident recorded this symptom.",
                        "supporting_incident_ids": incident_ids + ["NON-EXISTENT"],
                    }
                ],
                "investigation_steps": ["Inspect pool saturation and database limits."],
                "missing_evidence": ["Current connection pool metrics."],
            },
        )


def example_incident(**overrides) -> dict:
    payload = {
        "incident_id": "INC-001",
        "title": "Checkout requests timed out",
        "service": "checkout",
        "related_services": ["payments"],
        "symptoms": "Checkout requests timed out during peak traffic.",
        "suspected_cause": "Connection pool exhaustion",
        "confirmed_root_cause": None,
        "deployment_changes": ["No recent deployment"],
        "resolution_steps": [
            {"action": "Inspect pool saturation", "outcome": "successful"},
            {"action": "Restart workers", "outcome": "unsuccessful"},
        ],
        "outcome": "resolved",
        "occurred_at": datetime(2026, 12, 17, tzinfo=timezone.utc).isoformat(),
    }
    payload.update(overrides)
    return payload


class ApiTests(unittest.TestCase):
    def setUp(self):
        self.memory = FakeMemory()
        self.outcome_store = ReviewedOutcomeStore(":memory:")
        self.settings = Settings(
            hindsight_api_key="test-key",
            hindsight_base_url="https://api.hindsight.ai",
            hindsight_bank_id="existing-test-bank",
        )
        self.client_context = TestClient(
            create_app(self.settings, self.memory, self.outcome_store)
        )
        self.client = self.client_context.__enter__()

    def tearDown(self):
        self.client_context.__exit__(None, None, None)
        self.outcome_store.close()

    def _groq_settings(self, *, api_key="mock-groq-key", model="openai/gpt-oss-120b"):
        return Settings(
            hindsight_api_key="test-key",
            hindsight_base_url="https://api.hindsight.ai",
            hindsight_bank_id="existing-test-bank",
            groq_api_key=api_key,
            groq_model=model,
        )

    def test_groq_model_configuration_defaults_and_environment_override(self):
        self.assertEqual(DEFAULT_GROQ_MODEL, "openai/gpt-oss-120b")
        with patch.dict(
            os.environ,
            {
                "HINDSIGHT_API_KEY": "",
                "HINDSIGHT_BANK_ID": "",
                "GROQ_API_KEY": "test-key-not-real",
                "GROQ_MODEL": "openai/gpt-oss-120b",
            },
            clear=True,
        ):
            get_settings.cache_clear()
            try:
                configured = get_settings()
            finally:
                get_settings.cache_clear()

        self.assertTrue(configured.groq_configured)
        self.assertEqual(configured.groq_model, "openai/gpt-oss-120b")
        self.assertNotIn("test-key-not-real", repr(configured))

    @staticmethod
    def _groq_completion(content: str):
        return SimpleNamespace(
            choices=[
                SimpleNamespace(
                    message=SimpleNamespace(content=content),
                )
            ]
        )

    def test_groq_reasoning_uses_hindsight_evidence_and_preserves_provenance(self):
        self.client.post("/incidents", json=example_incident())
        groq_analysis = {
            "similar_incident_ids": ["INC-001", "INC-NOT-RETRIEVED"],
            "recurring_patterns": [],
            "root_cause_hypotheses": [
                {
                    "cause": "Connection pool exhaustion",
                    "confidence": "medium",
                    "rationale": "The retrieved incident records pool saturation.",
                    "supporting_incident_ids": ["INC-001", "INC-NOT-RETRIEVED"],
                }
            ],
            "investigation_steps": ["Inspect current pool saturation metrics."],
            "missing_evidence": ["Current database connection limits."],
        }
        sdk_client = Mock()
        sdk_client.chat.completions.create.return_value = self._groq_completion(
            json.dumps(groq_analysis)
        )
        settings = self._groq_settings()
        test_app = create_app(settings, self.memory, self.outcome_store)

        with patch("groq.Groq", return_value=sdk_client) as groq_constructor:
            with TestClient(test_app) as groq_client:
                response = groq_client.post(
                    "/analyze",
                    json={
                        "service": "checkout",
                        "symptoms": "Checkout requests timed out.",
                    },
                )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.memory.reflect_calls, 1)
        self.assertIn("INC-001", self.memory.reflection_queries[0])
        report = response.json()
        self.assertEqual(
            report["root_cause_hypotheses"][0]["supporting_incident_ids"],
            ["INC-001"],
        )
        self.assertEqual(
            report["root_cause_hypotheses"][0]["confidence"], "medium"
        )
        self.assertEqual(
            report["root_cause_hypotheses"][0]["status"], "unverified"
        )
        self.assertEqual(
            report["recommended_investigation_steps"],
            ["Inspect current pool saturation metrics."],
        )
        self.assertEqual(
            report["missing_evidence"], ["Current database connection limits."]
        )
        groq_constructor.assert_called_once_with(
            api_key="mock-groq-key",
            timeout=30.0,
            max_retries=0,
        )
        call = sdk_client.chat.completions.create.call_args.kwargs
        self.assertEqual(call["model"], "openai/gpt-oss-120b")
        self.assertEqual(call["response_format"], {"type": "json_object"})
        self.assertIn("Historical incident INC-001", call["messages"][1]["content"])
        self.assertIn(
            "Hindsight's validated structured reflection",
            call["messages"][1]["content"],
        )
        sdk_client.close.assert_called_once()

    def test_missing_groq_configuration_uses_hindsight_without_calling_groq(self):
        self.client.post("/incidents", json=example_incident())
        app = create_app(
            self._groq_settings(api_key=""),
            self.memory,
            self.outcome_store,
        )

        with patch("groq.Groq") as groq_constructor:
            with TestClient(app) as groq_client:
                response = groq_client.post(
                    "/analyze",
                    json={
                        "service": "checkout",
                        "symptoms": "Checkout requests timed out.",
                    },
                )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.memory.reflect_calls, 1)
        groq_constructor.assert_not_called()
        self.assertEqual(
            response.json()["root_cause_hypotheses"][0]["cause"],
            "Connection pool exhaustion",
        )

    def test_groq_api_error_falls_back_to_hindsight_reflection(self):
        self.client.post("/incidents", json=example_incident())
        sdk_client = Mock()
        sdk_client.chat.completions.create.side_effect = APIError(
            "upstream unavailable",
            request=Mock(),
            body=None,
        )
        app = create_app(self._groq_settings(), self.memory, self.outcome_store)

        with patch("groq.Groq", return_value=sdk_client):
            with TestClient(app) as groq_client:
                response = groq_client.post(
                    "/analyze",
                    json={
                        "service": "checkout",
                        "symptoms": "Checkout requests timed out.",
                    },
                )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.memory.reflect_calls, 1)
        self.assertEqual(
            response.json()["root_cause_hypotheses"][0]["cause"],
            "Connection pool exhaustion",
        )
        sdk_client.close.assert_called_once()

    def test_malformed_groq_output_falls_back_to_hindsight(self):
        self.client.post("/incidents", json=example_incident())
        sdk_client = Mock()
        sdk_client.chat.completions.create.return_value = self._groq_completion(
            '{"root_cause_hypotheses": ['
        )
        app = create_app(self._groq_settings(), self.memory, self.outcome_store)

        with self.assertLogs("app.groq_reasoner", level="WARNING") as captured:
            with patch("groq.Groq", return_value=sdk_client):
                with TestClient(app) as groq_client:
                    response = groq_client.post(
                        "/analyze",
                        json={
                            "service": "checkout",
                            "symptoms": "Checkout requests timed out.",
                        },
                    )

        self.assertEqual(response.status_code, 200)
        self.assertIn("malformed JSON", "\n".join(captured.output))
        self.assertEqual(
            response.json()["root_cause_hypotheses"][0]["cause"],
            "Connection pool exhaustion",
        )

    def test_schema_invalid_groq_output_falls_back_without_leaking_content(self):
        self.client.post("/incidents", json=example_incident())
        private_reason = "PRIVATE-GROQ-OUTPUT-CANARY"
        malformed = {
            "similar_incident_ids": [],
            "recurring_patterns": [],
            "root_cause_hypotheses": [
                {
                    "cause": "Unverified hypothesis",
                    "confidence": "certain",
                    "rationale": private_reason,
                    "supporting_incident_ids": [],
                }
            ],
            "investigation_steps": [],
            "missing_evidence": [],
        }
        sdk_client = Mock()
        sdk_client.chat.completions.create.return_value = self._groq_completion(
            json.dumps(malformed)
        )
        app = create_app(self._groq_settings(), self.memory, self.outcome_store)

        with self.assertLogs("app.groq_reasoner", level="WARNING") as captured:
            with patch("groq.Groq", return_value=sdk_client):
                with TestClient(app) as groq_client:
                    response = groq_client.post(
                        "/analyze",
                        json={
                            "service": "checkout",
                            "symptoms": "Checkout requests timed out.",
                        },
                    )

        self.assertEqual(response.status_code, 200)
        self.assertIn("field_paths=", "\n".join(captured.output))
        self.assertNotIn(private_reason, "\n".join(captured.output))
        self.assertNotIn(private_reason, response.text)
        self.assertEqual(
            response.json()["root_cause_hypotheses"][0]["cause"],
            "Connection pool exhaustion",
        )

    def test_reflection_timeout_environment_value_must_be_positive(self):
        with patch.dict(os.environ, {"HINDSIGHT_REFLECT_TIMEOUT_SECONDS": "45"}):
            self.assertEqual(
                _timeout_setting("HINDSIGHT_REFLECT_TIMEOUT_SECONDS", 90.0),
                45.0,
            )
        for invalid_value in ("0", "-1", "nan", "inf", "not-a-number"):
            with self.subTest(value=invalid_value):
                with patch.dict(
                    os.environ,
                    {"HINDSIGHT_REFLECT_TIMEOUT_SECONDS": invalid_value},
                ):
                    with self.assertRaisesRegex(ValueError, "positive number"):
                        _timeout_setting("HINDSIGHT_REFLECT_TIMEOUT_SECONDS", 90.0)

    def test_health_endpoint_reports_configuration_without_claiming_connection(self):
        response = self.client.get("/health")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["status"], "ok")
        self.assertTrue(response.json()["hindsight_configured"])
        self.assertEqual(response.json()["hindsight_connection"], "not_checked")

    @patch("app.main.check_groq_connection", return_value=("connected", "Groq test inference succeeded."))
    def test_integration_health_checks_existing_hindsight_bank_and_groq(self, groq_check):
        self.memory.check_connection = Mock()
        response = self.client.get("/health/integrations")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["hindsight"]["status"], "connected")
        self.assertEqual(response.json()["groq"]["status"], "connected")
        self.memory.check_connection.assert_called_once_with()
        groq_check.assert_called_once_with(self.settings)

    @patch("app.main.check_groq_connection", return_value=("not_configured", "Groq credentials are not configured."))
    def test_integration_health_reports_unconfigured_services_without_claiming_success(self, groq_check):
        self.memory.check_connection = Mock(side_effect=HindsightOperationError("Bank check failed."))
        response = self.client.get("/health/integrations")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["hindsight"]["status"], "error")
        self.assertEqual(response.json()["groq"]["status"], "not_configured")
        self.assertNotIn("api_key", response.text.lower())

    def test_cors_allows_frontend_on_loopback_ip(self):
        response = self.client.options(
            "/health",
            headers={
                "Origin": "http://127.0.0.1:5173",
                "Access-Control-Request-Method": "GET",
            },
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.headers["access-control-allow-origin"],
            "http://127.0.0.1:5173",
        )

    def test_incident_validation_rejects_invalid_data(self):
        response = self.client.post(
            "/incidents",
            json={"incident_id": "x", "title": "", "service": "a", "symptoms": ""},
        )
        self.assertEqual(response.status_code, 422)
        self.assertEqual(self.memory.retained, [])

    def test_incident_storage_listing_and_retrieval(self):
        response = self.client.post("/incidents", json=example_incident())
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()["incident_id"], "INC-001")
        self.assertEqual(len(self.memory.retained), 1)

        listing = self.client.get("/incidents?query=checkout")
        self.assertEqual(listing.status_code, 200)
        self.assertEqual(listing.json()["total"], 1)
        self.assertEqual(listing.json()["items"][0]["incident_id"], "INC-001")

        retrieved = self.client.get("/incidents/INC-001")
        self.assertEqual(retrieved.status_code, 200)
        self.assertEqual(retrieved.json()["suspected_cause"], "Connection pool exhaustion")

    def test_outcome_endpoint_records_success_and_failure_append_only(self):
        created = self.client.post("/incidents", json=example_incident())
        self.assertEqual(created.status_code, 201)
        original_root_cause = created.json()["confirmed_root_cause"]
        payloads = (
            {
                "reviewed_root_cause": "Database connection pool was undersized.",
                "resolution_action": "Increase the pool limit and monitor saturation.",
                "outcome": "successful",
                "notes": "Reviewed after metrics stabilized.",
            },
            {
                "reviewed_root_cause": "Database connection pool was undersized.",
                "resolution_action": "Restart workers without changing pool capacity.",
                "outcome": "unsuccessful",
            },
        )

        responses = [
            self.client.post(
                "/incidents/INC-001/outcomes",
                json=payload,
            )
            for payload in payloads
        ]

        self.assertEqual([response.status_code for response in responses], [201, 201])
        records = [response.json() for response in responses]
        self.assertNotEqual(records[0]["outcome_id"], records[1]["outcome_id"])
        self.assertEqual(
            [record["hindsight_retention_status"] for record in records],
            ["retained", "retained"],
        )
        self.assertEqual([record["outcome"] for record in records], [
            "successful",
            "unsuccessful",
        ])
        for record in records:
            persisted = self.outcome_store.get(record["outcome_id"])
            self.assertEqual(persisted.hindsight_retention_status, "retained")
        self.assertEqual(len(self.memory.retained_outcomes), 2)
        self.assertEqual(
            self.memory.incidents["INC-001"].confirmed_root_cause,
            original_root_cause,
        )

    def test_outcome_endpoint_validates_body_and_incident_id(self):
        self.client.post("/incidents", json=example_incident())
        invalid_body = self.client.post(
            "/incidents/INC-001/outcomes",
            json={
                "reviewed_root_cause": "Pool issue",
                "resolution_action": "Restart worker",
                "outcome": "maybe",
                "unexpected": True,
            },
        )
        invalid_path = self.client.post(
            "/incidents/bad%20id/outcomes",
            json={
                "reviewed_root_cause": "Pool configuration was incorrect.",
                "resolution_action": "Inspect pool metrics.",
                "outcome": "successful",
            },
        )

        self.assertEqual(invalid_body.status_code, 422)
        self.assertEqual(invalid_path.status_code, 422)
        self.assertEqual(self.memory.retained_outcomes, [])

    def test_outcome_endpoint_returns_404_for_missing_incident(self):
        response = self.client.post(
            "/incidents/INC-MISSING/outcomes",
            json={
                "reviewed_root_cause": "Pool configuration was incorrect.",
                "resolution_action": "Inspect pool metrics.",
                "outcome": "successful",
            },
        )
        self.assertEqual(response.status_code, 404)
        self.assertIsNone(self.outcome_store.get("not-created"))
        self.assertEqual(self.memory.retained_outcomes, [])

    def test_hindsight_outcome_retention_failure_is_recorded_and_reported(self):
        self.client.post("/incidents", json=example_incident())
        self.memory.outcome_failure = HindsightOperationError(
            "Hindsight retain reviewed outcome request failed."
        )

        response = self.client.post(
            "/incidents/INC-001/outcomes",
            json={
                "reviewed_root_cause": "Pool configuration was incorrect.",
                "resolution_action": "Increase the pool limit and monitor.",
                "outcome": "successful",
            },
        )

        self.assertEqual(response.status_code, 502)
        self.assertIn("Hindsight retain reviewed outcome", response.json()["detail"])
        record = self.outcome_store._connection.execute(
            "SELECT outcome_id, hindsight_retention_status "
            "FROM reviewed_incident_outcomes"
        ).fetchone()
        self.assertEqual(record["hindsight_retention_status"], "failed")
        self.assertEqual(self.memory.retained_outcomes, [])

    def test_reviewed_outcomes_feed_relevant_recovery_evidence(self):
        self.client.post("/incidents", json=example_incident())
        recorded = self.client.post(
            "/incidents/INC-001/outcomes",
            json={
                "reviewed_root_cause": "Pool capacity was below peak demand.",
                "resolution_action": "Increase pool capacity and monitor.",
                "outcome": "successful",
            },
        )
        self.assertEqual(recorded.status_code, 201)
        failed_record = self.client.post(
            "/incidents/INC-001/outcomes",
            json={
                "reviewed_root_cause": "Pool capacity was below peak demand.",
                "resolution_action": "Restart workers without changing capacity.",
                "outcome": "unsuccessful",
            },
        )
        self.assertEqual(failed_record.status_code, 201)

        response = self.client.post(
            "/analyze",
            json={"service": "checkout", "symptoms": "Checkout requests timed out."},
        )

        self.assertEqual(response.status_code, 200)
        report = response.json()
        self.assertTrue(
            any(
                action["action"] == "Increase pool capacity and monitor."
                and action["outcome"] == "successful"
                for action in report["successful_recovery_actions"]
            )
        )
        self.assertTrue(
            any(
                action["action"] == "Restart workers without changing capacity."
                and action["outcome"] == "unsuccessful"
                for action in report["unsuccessful_recovery_actions"]
            )
        )
        self.assertTrue(
            all(
                hypothesis["status"] == "unverified"
                for hypothesis in report["root_cause_hypotheses"]
            )
        )

    def test_analysis_includes_evidence_and_unverified_hypotheses(self):
        self.client.post("/incidents", json=example_incident())
        response = self.client.post(
            "/analyze",
            json={
                "service": "checkout",
                "symptoms": "Checkout timed out.",
                "related_services": ["payments"],
            },
        )
        self.assertEqual(response.status_code, 200)
        result = response.json()
        self.assertEqual(result["root_cause_hypotheses"][0]["status"], "unverified")
        self.assertEqual(
            result["root_cause_hypotheses"][0]["supporting_incident_ids"],
            ["INC-001"],
        )
        self.assertEqual(len(result["retrieved_memories"]), 1)
        self.assertEqual(
            result["retrieved_memories"][0]["occurred_at"],
            "2026-12-17T00:00:00Z",
        )
        self.assertEqual(result["successful_recovery_actions"][0]["outcome"], "successful")
        self.assertEqual(result["unsuccessful_recovery_actions"][0]["outcome"], "unsuccessful")
        self.assertEqual(result["similar_incidents"][0]["incident_id"], "INC-001")
        self.assertEqual(
            result["similar_incidents"][0]["suspected_cause"],
            "Connection pool exhaustion",
        )
        self.assertIsNone(result["similar_incidents"][0]["confirmed_root_cause"])

    def test_similarity_prefers_payment_pool_incident_and_filters_canary(self):
        relevant = IncidentIn.model_validate(
            example_incident(
                incident_id="INC-PAYMENT-DB",
                title="Payment API database connection pool exhausted",
                service="payments",
                related_services=["payment-api", "database"],
                symptoms=(
                    "Payment requests failed when the database connection pool "
                    "was exhausted."
                ),
                suspected_cause="Database connection pool limit was exhausted.",
                deployment_changes=["Database connection pool limit reduced."],
            )
        )
        canary = IncidentIn.model_validate(
            example_incident(
                incident_id="INC-TEST-3992c4a92769",
                title="RECALL-X integration canary",
                service="recall-x-integration-canary",
                related_services=[],
                symptoms=(
                    "Synthetic canary request timed out during integration validation."
                ),
                suspected_cause=None,
                deployment_changes=[],
                resolution_steps=[
                    {
                        "action": "Confirm the integration canary is retrievable.",
                        "outcome": "successful",
                    },
                    {
                        "action": "Restart the integration canary worker.",
                        "outcome": "unsuccessful",
                    },
                ],
            )
        )
        self.memory.incidents = {
            relevant.incident_id: relevant,
            canary.incident_id: canary,
        }
        canary_outcome = self.client.post(
            "/incidents/INC-TEST-3992c4a92769/outcomes",
            json={
                "reviewed_root_cause": "The synthetic probe was intentionally isolated.",
                "resolution_action": "Restart the synthetic canary worker.",
                "outcome": "successful",
            },
        )
        self.assertEqual(canary_outcome.status_code, 201)

        response = self.client.post(
            "/analyze",
            json={
                "service": "payment-api",
                "symptoms": (
                    "Payment API requests failed with database connection pool "
                    "exhaustion during peak traffic."
                ),
                "related_services": ["payments", "database"],
                "deployment_changes": ["Database connection pool limit reduced."],
            },
        )

        self.assertEqual(response.status_code, 200)
        report = response.json()
        similar_ids = [
            incident["incident_id"] for incident in report["similar_incidents"]
        ]
        retrieved_ids = [
            memory["incident_id"] for memory in report["retrieved_memories"]
        ]
        self.assertEqual(similar_ids, ["INC-PAYMENT-DB"])
        self.assertIn("INC-TEST-3992c4a92769", retrieved_ids)
        self.assertNotIn("INC-TEST-3992c4a92769", similar_ids)
        reasons = report["similar_incidents"][0]["match_reasons"]
        self.assertTrue(
            any(
                reason.startswith("Overlapping deployment-change terms:")
                for reason in reasons
            )
        )
        self.assertTrue(
            any(
                reason.startswith("Overlapping technical terms:")
                for reason in reasons
            )
        )
        self.assertNotIn("out", " ".join(report["similar_incidents"][0]["match_reasons"]))
        successful_actions = report["successful_recovery_actions"]
        unsuccessful_actions = report["unsuccessful_recovery_actions"]
        self.assertEqual(len(successful_actions), 1)
        self.assertEqual(len(unsuccessful_actions), 1)
        self.assertEqual(successful_actions[0]["incident_id"], "INC-PAYMENT-DB")
        self.assertEqual(unsuccessful_actions[0]["incident_id"], "INC-PAYMENT-DB")
        self.assertNotIn(
            "canary",
            " ".join(
                action["action"]
                for action in successful_actions + unsuccessful_actions
            ).casefold(),
        )

    def test_patterns_and_supporting_ids_are_limited_to_relevant_incidents(self):
        relevant_one = IncidentIn.model_validate(
            example_incident(
                incident_id="INC-PAY-POOL-1",
                title="Payment database connection pool exhaustion",
                service="payment-api",
                related_services=["database"],
                symptoms=(
                    "Payment API database connection pool exhausted during retries."
                ),
                suspected_cause="Database connection pool saturation.",
                deployment_changes=[],
            )
        )
        relevant_two = IncidentIn.model_validate(
            example_incident(
                incident_id="INC-PAY-POOL-2",
                title="Payment database pool pressure",
                service="payment-api",
                related_services=["database"],
                symptoms=(
                    "Payment database connection pool saturated at peak traffic."
                ),
                suspected_cause="Connection pool pressure.",
                deployment_changes=[],
            )
        )
        canary = IncidentIn.model_validate(
            example_incident(
                incident_id="INC-TEST-CANARY",
                title="Synthetic integration canary",
                service="recall-x-integration-canary",
                related_services=[],
                symptoms="Synthetic integration canary validation completed.",
                suspected_cause=None,
                deployment_changes=[],
                resolution_steps=[],
            )
        )
        self.memory.incidents = {
            incident.incident_id: incident
            for incident in (relevant_one, relevant_two, canary)
        }
        self.memory.has_reflection_result = True
        self.memory.reflection_result = {
            "similar_incident_ids": [
                relevant_one.incident_id,
                canary.incident_id,
            ],
            "recurring_patterns": [
                "Database connection pool saturation.",
                "Synthetic integration canary validation completed.",
            ],
            "root_cause_hypotheses": [
                {
                    "cause": "Database connection pool saturation",
                    "confidence": "medium",
                    "rationale": "Two relevant incidents record pool saturation.",
                    "supporting_incident_ids": [
                        relevant_one.incident_id,
                        canary.incident_id,
                        "INC-NOT-RETRIEVED",
                    ],
                }
            ],
            "investigation_steps": [],
            "missing_evidence": [],
        }

        response = self.client.post(
            "/analyze",
            json={
                "service": "payment-api",
                "symptoms": (
                    "Payment API database connection pool exhaustion under load."
                ),
                "related_services": ["database"],
            },
        )

        self.assertEqual(response.status_code, 200)
        report = response.json()
        self.assertEqual(
            report["recurring_patterns"],
            ["Database connection pool saturation."],
        )
        self.assertEqual(
            report["root_cause_hypotheses"][0]["supporting_incident_ids"],
            [relevant_one.incident_id],
        )
        self.assertIn(
            canary.incident_id,
            [memory["incident_id"] for memory in report["retrieved_memories"]],
        )

    def test_similarity_ignores_generic_word_overlap(self):
        unrelated = IncidentIn.model_validate(
            example_incident(
                incident_id="INC-WORKER-OUT",
                title="Worker went out during deployment",
                service="worker-service",
                related_services=[],
                symptoms="The worker went out during a deployment.",
                suspected_cause=None,
                deployment_changes=[],
                resolution_steps=[],
            )
        )
        self.memory.incidents[unrelated.incident_id] = unrelated

        response = self.client.post(
            "/analyze",
            json={
                "service": "payment-api",
                "symptoms": "Payment requests went out during a deploy.",
            },
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["similar_incidents"], [])

    def test_similarity_threshold_rejects_insufficient_technical_overlap(self):
        unrelated = IncidentIn.model_validate(
            example_incident(
                incident_id="INC-DB-ONLY",
                title="Worker issue",
                service="worker-service",
                related_services=[],
                symptoms="Database alerts occurred.",
                suspected_cause=None,
                deployment_changes=[],
                resolution_steps=[],
            )
        )
        self.memory.incidents[unrelated.incident_id] = unrelated

        response = self.client.post(
            "/analyze",
            json={
                "service": "payment-api",
                "symptoms": "Database slow.",
            },
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["similar_incidents"], [])

    def test_similarity_is_empty_when_recall_has_no_incidents(self):
        response = self.client.post(
            "/analyze",
            json={
                "service": "payment-api",
                "symptoms": "Payment database connection pool exhausted.",
            },
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["retrieved_memories"], [])
        self.assertEqual(response.json()["similar_incidents"], [])

    def test_serialized_hypotheses_are_parsed_as_individual_fields(self):
        self.client.post("/incidents", json=example_incident())
        self.memory.has_reflection_result = True
        self.memory.reflection_result = {
            "similar_incident_ids": ["INC-001"],
            "recurring_patterns": [],
            "root_cause_hypotheses": [
                (
                    'cause: "Misconfiguration of the database connection pool '
                    'following recent changes.", "confidence": "low", '
                    '"rationale": "The incident occurred after recent changes '
                    'were made to the connection pool configuration, though '
                    'historical evidence is lacking.", '
                    '"supporting_incident_ids": []'
                ),
                (
                    'cause: "Connection pool exhaustion", "confidence": "medium", '
                    '"rationale": "A relevant incident recorded pool saturation.", '
                    '"supporting_incident_ids": ["INC-001"]'
                ),
                json.dumps(
                    {
                        "cause": "Stale connection pool configuration",
                        "confidence": "high",
                        "rationale": "A matching change is recorded in the incident.",
                        "supporting_incident_ids": [],
                    }
                ),
                (
                    '{cause: "Database pool limit mismatch", '
                    '"confidence": "low", "rationale": null, '
                    '"supporting_incident_ids": []}'
                ),
                {
                    "cause": "Pool limit mismatch",
                    "confidence": "medium",
                    "rationale": "Incident evidence documents a pool limit change.",
                    "supporting_incident_ids": ["INC-001"],
                },
            ],
            "investigation_steps": ["Inspect current pool metrics."],
            "missing_evidence": ["Current dependency latency metrics."],
        }

        response = self.client.post(
            "/analyze",
            json={"service": "checkout", "symptoms": "Checkout requests timed out."},
        )

        self.assertEqual(response.status_code, 200)
        report = response.json()
        hypotheses = report["root_cause_hypotheses"]
        self.assertEqual(len(hypotheses), 5)
        self.assertEqual(
            [hypothesis["cause"] for hypothesis in hypotheses],
            [
                "Misconfiguration of the database connection pool following recent changes.",
                "Connection pool exhaustion",
                "Stale connection pool configuration",
                "Database pool limit mismatch",
                "Pool limit mismatch",
            ],
        )
        self.assertEqual(
            [hypothesis["confidence"] for hypothesis in hypotheses],
            ["low", "medium", "high", "low", "medium"],
        )
        self.assertEqual(
            hypotheses[0]["rationale"],
            "The incident occurred after recent changes were made to the connection "
            "pool configuration, though historical evidence is lacking.",
        )
        self.assertEqual(
            hypotheses[1]["rationale"],
            "A relevant incident recorded pool saturation.",
        )
        self.assertEqual(hypotheses[0]["supporting_incident_ids"], [])
        self.assertEqual(hypotheses[1]["supporting_incident_ids"], ["INC-001"])
        self.assertEqual(hypotheses[2]["supporting_incident_ids"], [])
        self.assertEqual(hypotheses[3]["rationale"], None)
        self.assertEqual(hypotheses[4]["supporting_incident_ids"], ["INC-001"])
        self.assertTrue(all(item["status"] == "unverified" for item in hypotheses))
        self.assertEqual(
            report["recommended_investigation_steps"],
            ["Inspect current pool metrics."],
        )
        self.assertEqual(report["similar_incidents"][0]["incident_id"], "INC-001")

    def test_unrecognized_hypothesis_strings_are_skipped_with_warning(self):
        private_hypotheses = [
            "Potential cause summary with unsupported serialization.",
            "Second unsupported serialized hypothesis.",
            "Third unsupported serialized hypothesis.",
            "Fourth unsupported serialized hypothesis.",
        ]
        self.memory.has_reflection_result = True
        self.memory.reflection_result = {
            "similar_incident_ids": [],
            "recurring_patterns": [],
            "root_cause_hypotheses": private_hypotheses,
            "investigation_steps": ["Inspect database pool metrics."],
            "missing_evidence": [],
        }
        app = create_app(self._groq_settings(), self.memory, self.outcome_store)

        with self.assertLogs(
            "app.services.intelligence_service", level="WARNING"
        ) as captured:
            with patch("groq.Groq") as groq_constructor:
                with TestClient(app) as groq_client:
                    response = groq_client.post(
                        "/analyze",
                        json={
                            "service": "checkout",
                            "symptoms": "Checkout requests timed out.",
                        },
                    )

        log_output = "\n".join(captured.output)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["root_cause_hypotheses"], [])
        self.assertIn(
            "Hindsight returned unsupported root-cause hypothesis formatting; "
            "manual investigation is required.",
            response.json()["missing_evidence"],
        )
        self.assertEqual(
            response.json()["recommended_investigation_steps"],
            ["Inspect database pool metrics."],
        )
        self.assertIn("count=4 indices=[0, 1, 2, 3]", log_output)
        for hypothesis in private_hypotheses:
            self.assertNotIn(hypothesis, response.text)
            self.assertNotIn(hypothesis, log_output)
        groq_constructor.assert_not_called()

    def test_mixed_valid_and_unrecognized_hypotheses_keep_only_valid_items(self):
        self.client.post("/incidents", json=example_incident())
        self.memory.has_reflection_result = True
        self.memory.reflection_result = {
            "similar_incident_ids": ["INC-001"],
            "recurring_patterns": [],
            "root_cause_hypotheses": [
                {
                    "cause": "Connection pool exhaustion",
                    "confidence": "medium",
                    "rationale": "A retrieved incident records pool exhaustion.",
                    "supporting_incident_ids": ["INC-001"],
                },
                "Potentially relevant hypothesis in an unsupported format.",
                (
                    'cause: "Connection pool configuration drift", '
                    '"confidence": "low", "rationale": null, '
                    '"supporting_incident_ids": []'
                ),
            ],
            "investigation_steps": ["Inspect current pool metrics."],
            "missing_evidence": ["Current database limits."],
        }

        with self.assertLogs(
            "app.services.intelligence_service", level="WARNING"
        ) as captured:
            response = self.client.post(
                "/analyze",
                json={
                    "service": "checkout",
                    "symptoms": "Checkout requests timed out.",
                },
            )

        self.assertEqual(response.status_code, 200)
        hypotheses = response.json()["root_cause_hypotheses"]
        self.assertEqual(
            [hypothesis["cause"] for hypothesis in hypotheses],
            ["Connection pool exhaustion", "Connection pool configuration drift"],
        )
        self.assertEqual(hypotheses[0]["supporting_incident_ids"], ["INC-001"])
        self.assertEqual(hypotheses[1]["supporting_incident_ids"], [])
        self.assertTrue(all(item["status"] == "unverified" for item in hypotheses))
        self.assertIn(
            "Hindsight returned unsupported root-cause hypothesis formatting; "
            "manual investigation is required.",
            response.json()["missing_evidence"],
        )
        self.assertIn("count=1 indices=[1]", "\n".join(captured.output))

    def test_invalid_confidence_in_serialized_hypothesis_fails_validation(self):
        self.memory.has_reflection_result = True
        self.memory.reflection_result = {
            "similar_incident_ids": [],
            "recurring_patterns": [],
            "root_cause_hypotheses": [
                'cause: "Pool saturation", "confidence": "certain", '
                '"rationale": "The response used an unsupported confidence.", '
                '"supporting_incident_ids": []'
            ],
            "investigation_steps": [],
            "missing_evidence": [],
        }

        with self.assertLogs(
            "app.services.intelligence_service", level="ERROR"
        ) as captured:
            response = self.client.post(
                "/analyze",
                json={
                    "service": "checkout",
                    "symptoms": "Checkout requests timed out.",
                },
            )

        self.assertEqual(response.status_code, 502)
        message = captured.records[0].getMessage()
        self.assertIn("root_cause_hypotheses.0.confidence", message)
        self.assertIn(
            "Input should be 'low', 'medium' or 'high'", message
        )
        diagnostics = json.loads(
            message.split("hypothesis_strings=", 1)[1].split(" response_shape=", 1)[0]
        )
        self.assertEqual(diagnostics[0]["matches_supported_format"], True)
        self.assertEqual(diagnostics[0]["extracted_fields"], [
            "cause",
            "confidence",
            "rationale",
            "supporting_incident_ids",
        ])
        self.assertEqual(diagnostics[0]["pydantic_valid"], False)
        self.assertEqual(
            diagnostics[0]["validation_error_paths"],
            ["root_cause_hypotheses.0.confidence"],
        )

    def test_empty_reflection_arrays_produce_empty_analysis_sections(self):
        self.memory.has_reflection_result = True
        self.memory.reflection_result = {
            "similar_incident_ids": [],
            "recurring_patterns": [],
            "root_cause_hypotheses": [],
            "investigation_steps": [],
            "missing_evidence": [],
        }

        response = self.client.post(
            "/analyze",
            json={"service": "checkout", "symptoms": "Checkout requests timed out."},
        )

        self.assertEqual(response.status_code, 200)
        report = response.json()
        self.assertEqual(report["similar_incidents"], [])
        self.assertEqual(report["recurring_patterns"], [])
        self.assertEqual(report["root_cause_hypotheses"], [])
        self.assertEqual(report["recommended_investigation_steps"], [])
        self.assertEqual(report["missing_evidence"], [])

    def test_malformed_hypothesis_entries_are_not_coerced(self):
        self.memory.has_reflection_result = True
        self.memory.reflection_result = {
            "similar_incident_ids": [],
            "recurring_patterns": [],
            "root_cause_hypotheses": [
                17,
                {
                    "cause": "A cause without all required fields",
                    "confidence": "medium",
                    "rationale": "No supporting IDs field.",
                },
            ],
            "investigation_steps": [],
            "missing_evidence": [],
        }

        with self.assertLogs(
            "app.services.intelligence_service", level="ERROR"
        ) as captured:
            response = self.client.post(
                "/analyze",
                json={
                    "service": "checkout",
                    "symptoms": "Checkout requests timed out.",
                },
            )

        self.assertEqual(response.status_code, 502)
        self.assertIn("root_cause_hypotheses.0", "\n".join(captured.output))
        self.assertIn(
            "root_cause_hypotheses.1.supporting_incident_ids",
            "\n".join(captured.output),
        )
        self.assertNotIn("root_cause_hypotheses", response.json())

    def test_analysis_does_not_return_success_when_reflection_fails(self):
        self.client.post("/incidents", json=example_incident())
        self.memory.reflect_failure = HindsightOperationError(
            "Hindsight reflect timed out after 90 seconds."
        )

        response = self.client.post(
            "/analyze",
            json={"service": "checkout", "symptoms": "Checkout requests timed out."},
        )

        self.assertEqual(response.status_code, 502)
        self.assertIn("timed out", response.json()["detail"])
        self.assertNotIn("root_cause_hypotheses", response.json())

    def test_analysis_rejects_missing_structured_reflection(self):
        self.memory.has_reflection_result = True

        response = self.client.post(
            "/analyze",
            json={"service": "checkout", "symptoms": "Checkout requests timed out."},
        )

        self.assertEqual(response.status_code, 502)
        self.assertIn("structured analysis", response.json()["detail"])

    def test_reflection_schema_requires_exact_fields_and_confidence_values(self):
        schema = ReflectAnalysis.model_json_schema()
        self.assertEqual(
            set(schema["required"]),
            {
                "similar_incident_ids",
                "recurring_patterns",
                "root_cause_hypotheses",
                "investigation_steps",
                "missing_evidence",
            },
        )
        hypothesis_schema = schema["$defs"]["ReflectHypothesis"]
        self.assertEqual(
            set(hypothesis_schema["required"]),
            {"cause", "confidence", "rationale", "supporting_incident_ids"},
        )
        self.assertEqual(
            hypothesis_schema["properties"]["confidence"]["enum"],
            ["low", "medium", "high"],
        )
        self.assertIn(
            {"type": "null"},
            hypothesis_schema["properties"]["rationale"]["anyOf"],
        )
        self.assertFalse(schema["additionalProperties"])
        self.assertFalse(hypothesis_schema["additionalProperties"])

    def test_malformed_reflection_logs_field_path_without_incident_values(self):
        sensitive_value = "PRIVATE-INCIDENT-DIAGNOSTIC-CANARY"
        self.memory.has_reflection_result = True
        self.memory.reflection_result = {
            "similar_incident_ids": None,
            "recurring_patterns": [],
            "root_cause_hypotheses": [
                {
                    "cause": "Unverified cause",
                    "confidence": sensitive_value,
                    "rationale": "Evidence needs review.",
                    "supporting_incident_ids": None,
                }
            ],
            "investigation_steps": [],
            "missing_evidence": [],
            sensitive_value: "private property value",
        }

        with self.assertLogs(
            "app.services.intelligence_service", level="ERROR"
        ) as captured:
            response = self.client.post(
                "/analyze",
                json={
                    "service": "checkout",
                    "symptoms": "Checkout requests timed out.",
                },
            )

        log_output = "\n".join(captured.output)
        self.assertEqual(response.status_code, 502)
        self.assertIn("root_cause_hypotheses.0.confidence", log_output)
        self.assertIn("similar_incident_ids", log_output)
        self.assertIn("supporting_incident_ids", log_output)
        self.assertIn("<redacted-key>", log_output)
        self.assertIn("Input should be 'low', 'medium' or 'high'", log_output)
        self.assertNotIn(sensitive_value, log_output)
        self.assertNotIn(sensitive_value, response.text)

    def test_hypothesis_shape_diagnostics_cover_every_entry_without_values(self):
        private_value = "PRIVATE-ROOT-CAUSE-CONTENT"
        dictionary_entry = {
            "hypothesis": {
                "cause": private_value,
                "confidence": "medium",
                "rationale": private_value,
                "supporting_incident_ids": [],
            }
        }
        valid_json_entry = json.dumps(
            {
                "cause": private_value,
                "confidence": "medium",
                "rationale": private_value,
                "supporting_incident_ids": [],
            }
        )
        list_entry = [{"cause": private_value}]
        malformed_entries = [
            dictionary_entry,
            valid_json_entry,
            list_entry,
            None,
        ] * 3 + [f"not-json:{private_value}"]
        self.memory.has_reflection_result = True
        self.memory.reflection_result = {
            "similar_incident_ids": [],
            "recurring_patterns": [],
            "root_cause_hypotheses": malformed_entries,
            "investigation_steps": [],
            "missing_evidence": [],
        }

        with self.assertLogs(
            "app.services.intelligence_service", level="ERROR"
        ) as captured:
            response = self.client.post(
                "/analyze",
                json={
                    "service": "checkout",
                    "symptoms": "Checkout requests timed out.",
                },
            )

        log_output = "\n".join(captured.output)
        message = captured.records[0].getMessage()
        shape = json.loads(message.split("response_shape=", 1)[1])
        hypothesis_shape = shape["root_cause_hypotheses"]
        self.assertEqual(response.status_code, 502)
        self.assertIn("Hindsight structured analysis validation failed", message)
        self.assertEqual(shape["type"], "dict")
        self.assertEqual(hypothesis_shape["type"], "list")
        self.assertEqual(hypothesis_shape["length"], len(malformed_entries))
        entries = hypothesis_shape["entries"]
        self.assertEqual(len(entries), len(malformed_entries))
        self.assertEqual([entry["index"] for entry in entries], list(range(13)))
        self.assertEqual(entries[0]["type"], "dict")
        self.assertEqual(entries[0]["keys"], ["hypothesis"])
        self.assertEqual(
            entries[0]["nested"]["hypothesis"]["keys"],
            ["cause", "confidence", "rationale", "supporting_incident_ids"],
        )
        self.assertEqual(entries[1]["type"], "str")
        self.assertTrue(entries[1]["json_valid"])
        self.assertEqual(entries[1]["decoded_json_type"], "object")
        self.assertEqual(entries[2]["type"], "list")
        self.assertEqual(entries[2]["length"], 1)
        self.assertEqual(entries[2]["items"][0]["type"], "dict")
        self.assertEqual(entries[3]["type"], "NoneType")
        self.assertFalse(entries[12]["json_valid"])
        self.assertNotIn(private_value, log_output)
        self.assertNotIn(private_value, response.text)

    def test_missing_reflection_field_logs_exact_missing_path(self):
        self.memory.has_reflection_result = True
        self.memory.reflection_result = {
            "similar_incident_ids": [],
            "recurring_patterns": [],
            "root_cause_hypotheses": ["A plain-text hypothesis."],
            "missing_evidence": [],
        }

        with self.assertLogs(
            "app.services.intelligence_service", level="ERROR"
        ) as captured:
            response = self.client.post(
                "/analyze",
                json={
                    "service": "checkout",
                    "symptoms": "Checkout requests timed out.",
                },
            )

        self.assertEqual(response.status_code, 502)
        self.assertIn("investigation_steps", "\n".join(captured.output))
        self.assertIn("Field required", "\n".join(captured.output))

    def test_reflection_prompt_bounds_historical_evidence(self):
        incidents = []
        facts = []
        for index in range(1, 21):
            incident_id = f"INC-{index:03d}"
            incidents.append(
                IncidentIn.model_validate(
                    example_incident(
                        incident_id=incident_id,
                        title="T" * 200,
                        symptoms="S" * 4000,
                        suspected_cause="C" * 2000,
                        confirmed_root_cause="R" * 2000,
                        deployment_changes=["D" * 1000] * 5,
                        resolution_steps=[
                            {"action": "A" * 1000, "outcome": "unknown"}
                        ]
                        * 5,
                    )
                )
            )
            facts.append(
                MemoryFact(
                    text="F" * 5000,
                    memory_type="experience",
                    metadata={"incident_id": incident_id},
                )
            )

        prompt = IntelligenceService._build_reflection_prompt(
            scenario="Current incident",
            service="checkout",
            symptoms="Current symptoms",
            related_services=[],
            deployment_changes=[],
            facts=facts,
            incidents=incidents,
        )

        self.assertLess(len(prompt), 50_000)
        self.assertIn("INC-001", prompt)
        self.assertNotIn("INC-020", prompt)
        self.assertNotIn("S" * 501, prompt)

    def test_what_if_is_analyzed_without_being_retained(self):
        response = self.client.post(
            "/what-if",
            json={
                "service": "checkout",
                "scenario": "What if the connection pool is reduced?",
            },
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["analysis_type"], "what-if")
        self.assertEqual(self.memory.retained, [])

    def test_hindsight_operation_failure_is_reported_as_bad_gateway(self):
        self.memory.fail_with = HindsightOperationError("Hindsight retain request failed.")
        response = self.client.post("/incidents", json=example_incident())
        self.assertEqual(response.status_code, 502)
        self.assertIn("Hindsight retain", response.json()["detail"])

    def test_sdk_connection_failure_is_mapped_without_leaking_details(self):
        class OfflineClient:
            def get_bank_config(self, **kwargs):
                raise OSError("network unavailable")

            def close(self):
                pass

        with patch("app.memory.Hindsight", return_value=OfflineClient()):
            with self.assertRaisesRegex(
                HindsightOperationError, "Could not reach Hindsight"
            ):
                HindsightMemory(self.settings).check_connection()

    def test_sdk_adapter_retains_and_retrieves_exact_incident_metadata(self):
        incident = IncidentIn.model_validate(example_incident())
        metadata = {
            "recall_x_type": "incident",
            "incident_id": incident.incident_id,
            "service": incident.service,
            "outcome": incident.outcome,
            "occurred_at": incident.occurred_at.isoformat(),
            "recall_x_incident_json": incident.model_dump_json(),
        }
        sdk_client = Mock()
        sdk_client.retain.return_value = SimpleNamespace(success=True)
        sdk_client.list_memories.return_value = SimpleNamespace(
            items=[SimpleNamespace(metadata=metadata)], total=1
        )
        sdk_client.recall.return_value = SimpleNamespace(
            results=[
                SimpleNamespace(
                    text="Checkout requests timed out.",
                    type="experience",
                    metadata=metadata,
                )
            ]
        )

        with patch("app.memory.Hindsight", return_value=sdk_client):
            memory = HindsightMemory(self.settings)
            memory.retain_incident(incident)
            page = memory.list_incidents()
            facts = memory.recall_incidents("checkout timeout")

        self.assertEqual(page.items, [incident])
        self.assertEqual(facts[0].metadata["incident_id"], "INC-001")
        self.assertEqual(sdk_client.get_bank_config.call_count, 1)
        self.assertEqual(
            sdk_client.retain.call_args.kwargs["document_id"],
            "recall-x-incident-INC-001",
        )
        sdk_client.create_bank.assert_not_called()

    def test_sdk_adapter_appends_reviewed_outcome_to_existing_bank(self):
        record = IncidentOutcomeRecord(
            outcome_id="review-123",
            incident_id="INC-001",
            reviewed_root_cause="Pool capacity was below peak demand.",
            resolution_action="Increase pool capacity and monitor.",
            outcome="successful",
            notes="Reviewed by on-call engineer.",
            created_at=datetime(2026, 12, 17, tzinfo=timezone.utc),
            hindsight_retention_status="pending",
        )
        sdk_client = Mock()
        sdk_client.retain.return_value = SimpleNamespace(success=True)

        with patch("app.memory.Hindsight", return_value=sdk_client):
            HindsightMemory(self.settings).retain_reviewed_outcome(
                record,
                service="checkout",
                occurred_at=datetime(2026, 12, 16, tzinfo=timezone.utc),
            )

        sdk_client.get_bank_config.assert_called_once_with(
            bank_id="existing-test-bank"
        )
        retained = sdk_client.retain.call_args.kwargs
        self.assertEqual(retained["document_id"], "recall-x-outcome-review-123")
        self.assertEqual(retained["metadata"]["recall_x_type"], "reviewed_outcome")
        self.assertEqual(retained["metadata"]["incident_id"], "INC-001")
        self.assertEqual(retained["metadata"]["outcome"], "successful")
        self.assertIn("Engineer-reviewed outcome", retained["content"])
        sdk_client.create_bank.assert_not_called()

    def test_sdk_reflection_success_uses_supported_structured_options_and_closes(self):
        result = {
            "similar_incident_ids": ["INC-001"],
            "recurring_patterns": [],
            "root_cause_hypotheses": [
                {
                    "cause": "Connection pool exhaustion",
                    "confidence": "medium",
                    "rationale": "A similar incident had the same symptom.",
                    "supporting_incident_ids": ["INC-001"],
                }
            ],
            "investigation_steps": ["Check current service metrics."],
            "missing_evidence": [],
        }
        sdk_client = Mock()
        sdk_client.reflect.return_value = SimpleNamespace(
            structured_output=result,
            structured_output_error=None,
        )
        sdk_constructor = Mock(return_value=sdk_client)
        schema = ReflectAnalysis.model_json_schema()
        request = ReflectRequest(
            query="case summary",
            budget="mid",
            max_tokens=1200,
            response_schema=schema,
        )

        with patch("app.memory.Hindsight", sdk_constructor):
            reflection = HindsightMemory(self.settings).reflect("case summary", schema)

        self.assertEqual(request.response_schema, schema)
        self.assertEqual(reflection.structured_output, result)
        self.assertIsInstance(reflection.structured_output, dict)
        self.assertIsInstance(
            reflection.structured_output["root_cause_hypotheses"][0], dict
        )
        sdk_constructor.assert_called_once_with(
            base_url=self.settings.hindsight_base_url,
            api_key="test-key",
            timeout=self.settings.hindsight_reflect_timeout_seconds,
            max_attempts=1,
        )
        sdk_client.reflect.assert_called_once_with(
            bank_id=self.settings.hindsight_bank_id,
            query="case summary",
            budget="mid",
            max_tokens=1200,
            response_schema=schema,
            include_facts=True,
        )
        sdk_client.close.assert_called_once()

    def test_sdk_reflection_timeout_is_bounded_and_reported(self):
        sdk_client = Mock()
        sdk_client.reflect.side_effect = TimeoutError()

        with patch("app.memory.Hindsight", return_value=sdk_client) as constructor:
            with self.assertRaisesRegex(
                HindsightOperationError,
                "timed out after 90 seconds.*no analysis was returned",
            ):
                HindsightMemory(self.settings).reflect(
                    "case summary", ReflectAnalysis.model_json_schema()
                )

        self.assertEqual(constructor.call_args.kwargs["timeout"], 90.0)
        self.assertEqual(constructor.call_args.kwargs["max_attempts"], 1)
        sdk_client.close.assert_called_once()

    def test_sdk_reflection_structured_output_error_is_not_a_success(self):
        sdk_client = Mock()
        sdk_client.reflect.return_value = SimpleNamespace(
            structured_output=None,
            structured_output_error="private provider details",
        )

        with patch("app.memory.Hindsight", return_value=sdk_client):
            with self.assertRaisesRegex(
                HindsightOperationError, "structured output generation failed"
            ) as raised:
                HindsightMemory(self.settings).reflect(
                    "case summary", ReflectAnalysis.model_json_schema()
                )

        self.assertNotIn("private provider details", str(raised.exception))
        sdk_client.close.assert_called_once()

    def test_sdk_server_disconnect_is_reported_without_raw_details(self):
        sdk_client = Mock()
        sdk_client.reflect.side_effect = ServerDisconnectedError(
            "sensitive upstream detail"
        )

        with patch("app.memory.Hindsight", return_value=sdk_client):
            with self.assertRaisesRegex(
                HindsightOperationError,
                "connection failed or the server disconnected",
            ) as raised:
                HindsightMemory(self.settings).reflect(
                    "case summary", ReflectAnalysis.model_json_schema()
                )

        self.assertNotIn("sensitive upstream detail", str(raised.exception))
        sdk_client.close.assert_called_once()

    def test_unknown_bank_is_checked_before_any_retain_write(self):
        class MissingBankClient:
            retain_called = False

            def get_bank_config(self, **kwargs):
                raise ApiException(status=404, reason="not found")

            def retain(self, **kwargs):
                self.retain_called = True

            def close(self):
                pass

        client = MissingBankClient()
        with patch("app.memory.Hindsight", return_value=client):
            with self.assertRaisesRegex(
                HindsightOperationError, "no new bank was created"
            ):
                HindsightMemory(self.settings).retain_incident(
                    IncidentIn.model_validate(example_incident())
                )
        self.assertFalse(client.retain_called)

    def test_missing_api_key_is_reported_without_echoing_credentials(self):
        app = create_app(
            Settings(
                hindsight_api_key="",
                hindsight_base_url="https://api.hindsight.ai",
                hindsight_bank_id="existing-test-bank",
            )
        )
        with TestClient(app) as client:
            response = client.post("/incidents", json=example_incident())
        self.assertEqual(response.status_code, 503)
        self.assertIn("HINDSIGHT_API_KEY", response.json()["detail"])
        self.assertNotIn("test-key", response.text)

    def test_missing_incident_is_not_found(self):
        response = self.client.get("/incidents/INC-MISSING")
        self.assertEqual(response.status_code, 404)


if __name__ == "__main__":
    unittest.main()
