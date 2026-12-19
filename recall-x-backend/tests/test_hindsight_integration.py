import os
import unittest
from uuid import uuid4

from app.config import get_settings
from app.memory import HindsightMemory
from app.schemas import AnalyzeIn, IncidentIn, ResolutionStep
from app.services.intelligence_service import IntelligenceService


@unittest.skipUnless(
    os.getenv("RECALL_X_RUN_INTEGRATION") == "1",
    "Set RECALL_X_RUN_INTEGRATION=1 to write a canary to the existing Hindsight bank.",
)
class HindsightCloudIntegrationTests(unittest.TestCase):
    def test_existing_bank_retain_list_recall_and_reflect(self):
        settings = get_settings()
        if not settings.hindsight_configured:
            self.fail(
                "Set HINDSIGHT_API_KEY and HINDSIGHT_BANK_ID in the local .env file."
            )

        memory = HindsightMemory(settings)
        incident_id = f"INC-TEST-{uuid4().hex[:12]}"
        incident = IncidentIn(
            incident_id=incident_id,
            title="RECALL-X integration canary",
            service="recall-x-integration-canary",
            symptoms="Synthetic canary request timed out during integration validation.",
            suspected_cause="Synthetic integration hypothesis; not a production cause.",
            resolution_steps=[
                ResolutionStep(
                    action="Confirm the integration test canary is retrievable.",
                    outcome="successful",
                )
            ],
            outcome="resolved",
        )

        memory.retain_incident(incident)
        stored = memory.get_incident(incident_id)
        self.assertIsNotNone(stored)
        self.assertEqual(stored.incident_id, incident_id)

        facts = memory.recall_incidents(
            f"RECALL-X canary incident {incident_id} synthetic request timeout"
        )
        self.assertTrue(any(fact.metadata.get("incident_id") == incident_id for fact in facts))

        report = IntelligenceService().analyze(
            memory,
            AnalyzeIn(
                service="recall-x-integration-canary",
                symptoms="A synthetic canary request timed out.",
            ),
        )
        self.assertTrue(report.retrieved_memories)
        self.assertEqual(report.analysis_type, "incident")


if __name__ == "__main__":
    unittest.main()
