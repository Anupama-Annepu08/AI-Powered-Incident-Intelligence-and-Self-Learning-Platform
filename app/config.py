import math
import os
from dataclasses import dataclass, field
from functools import lru_cache
from pathlib import Path

from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parents[1] / ".env", override=False)

DEFAULT_GROQ_MODEL = "openai/gpt-oss-120b"
DEFAULT_CORS_ORIGINS = ("http://localhost:5173", "http://127.0.0.1:5173")


def _timeout_setting(name: str, default: float) -> float:
    raw_value = os.getenv(name)
    if raw_value is None:
        return default
    try:
        timeout = float(raw_value)
    except ValueError:
        raise ValueError(f"{name} must be a positive number of seconds.") from None
    if not math.isfinite(timeout) or timeout <= 0:
        raise ValueError(f"{name} must be a positive number of seconds.")
    return timeout


@dataclass(frozen=True)
class Settings:
    hindsight_api_key: str = field(repr=False)
    hindsight_base_url: str
    hindsight_bank_id: str = ""
    hindsight_timeout_seconds: float = 30.0
    hindsight_reflect_timeout_seconds: float = 90.0
    groq_api_key: str = field(default="", repr=False)
    groq_model: str = DEFAULT_GROQ_MODEL
    database_path: str = field(
        default_factory=lambda: os.getenv(
            "ECHO_DATABASE_PATH",
            str(Path(__file__).resolve().parents[1] / "data" / "recall_x.sqlite3"),
        )
    )
    cors_allowed_origins: tuple[str, ...] = DEFAULT_CORS_ORIGINS
    deployment_correlation_window_hours: float = 24.0

    @property
    def hindsight_configured(self) -> bool:
        return bool(self.hindsight_api_key and self.hindsight_bank_id)

    @property
    def groq_configured(self) -> bool:
        return bool(self.groq_api_key)


@lru_cache
def get_settings() -> Settings:
    origins_value = os.getenv("ECHO_ALLOWED_ORIGINS")
    cors_allowed_origins = (
        tuple(origin.strip() for origin in origins_value.split(",") if origin.strip())
        if origins_value is not None
        else DEFAULT_CORS_ORIGINS
    )
    if not cors_allowed_origins:
        raise ValueError("ECHO_ALLOWED_ORIGINS must contain at least one origin.")
    return Settings(
        hindsight_api_key=os.getenv("HINDSIGHT_API_KEY", "").strip(),
        hindsight_base_url=os.getenv(
            "HINDSIGHT_BASE_URL", "https://api.hindsight.ai"
        ).strip().rstrip("/"),
        hindsight_bank_id=os.getenv("HINDSIGHT_BANK_ID", "").strip(),
        hindsight_timeout_seconds=_timeout_setting(
            "HINDSIGHT_TIMEOUT_SECONDS", 30.0
        ),
        hindsight_reflect_timeout_seconds=_timeout_setting(
            "HINDSIGHT_REFLECT_TIMEOUT_SECONDS", 90.0
        ),
        groq_api_key=os.getenv("GROQ_API_KEY", "").strip(),
        groq_model=os.getenv("GROQ_MODEL", DEFAULT_GROQ_MODEL).strip()
        or DEFAULT_GROQ_MODEL,
        database_path=os.getenv(
            "ECHO_DATABASE_PATH",
            str(Path(__file__).resolve().parents[1] / "data" / "recall_x.sqlite3"),
        ),
        cors_allowed_origins=cors_allowed_origins,
        deployment_correlation_window_hours=_timeout_setting(
            "DEPLOYMENT_CORRELATION_WINDOW_HOURS", 24.0
        ),
    )
