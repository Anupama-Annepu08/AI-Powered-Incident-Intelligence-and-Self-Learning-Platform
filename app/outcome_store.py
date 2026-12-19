from app.persistence import PersistentStore
from app.schemas import IncidentOutcomeRecord


class ReviewedOutcomeStore(PersistentStore):
    """Compatibility name for the shared SQLite-backed operational store."""

    def create(
        self,
        record: IncidentOutcomeRecord,
        *,
        idempotency_key: str | None = None,
    ) -> IncidentOutcomeRecord:
        return self.create_outcome(record, idempotency_key=idempotency_key)

    def get(self, outcome_id: str) -> IncidentOutcomeRecord | None:
        return self.get_outcome(outcome_id)
