"""Application configuration loaded cleanly from environment variables."""

from __future__ import annotations

import os
import secrets
from dataclasses import dataclass
from pathlib import Path

API_DIR = Path(__file__).resolve().parent
REPO_ROOT = API_DIR.parent.parent
DEMO_JWT_SECRET = secrets.token_urlsafe(48)


@dataclass(frozen=True)
class Settings:
    database_url: str
    jwt_secret: str
    jwt_issuer: str
    jwt_audience: str
    jwks_url: str
    app_origin: str
    demo_mode: bool
    storage_dir: Path
    model_path: Path
    gemini_api_key: str
    openai_api_key: str
    llm_model: str
    openrouter_api_key: str
    openrouter_model: str


def load_settings() -> Settings:
    db_url = os.environ.get("DATABASE_URL", "").strip()
    if not db_url:
        db_file = API_DIR / "pharmalead_demo.db"
        db_url = f"sqlite:///{db_file.as_posix()}"

    storage_env = os.environ.get("STORAGE_DIR", "").strip()
    storage_dir = Path(storage_env) if storage_env else (API_DIR / "storage")

    model_env = os.environ.get("MODEL_PATH", "").strip()
    model_path = Path(model_env) if model_env else (REPO_ROOT / "ml" / "artifacts" / "conversion_model_v1.joblib")

    demo_mode = os.environ.get("DEMO_MODE", "true").lower() in {"1", "true", "yes"}
    issuer = os.environ.get("JWT_ISSUER", "pharmalead-local").strip()
    audience = os.environ.get("JWT_AUDIENCE", "pharmalead-api").strip()
    jwks_url = os.environ.get("JWKS_URL", "").strip()
    if demo_mode and not db_url.startswith("sqlite:"):
        raise RuntimeError("Demo mode requires a separate SQLite database.")
    if not demo_mode and (
        not db_url.startswith(("postgresql:", "postgresql+"))
        or not issuer.startswith("https://")
        or not jwks_url.startswith("https://")
        or not audience
    ):
        raise RuntimeError("Production requires PostgreSQL, a HTTPS JWT issuer and JWKS URL, and a JWT audience.")

    return Settings(
        database_url=db_url,
        jwt_secret=DEMO_JWT_SECRET,
        jwt_issuer=issuer,
        jwt_audience=audience,
        jwks_url=jwks_url,
        app_origin=os.environ.get("APP_ORIGIN", "http://localhost:3000"),
        demo_mode=demo_mode,
        storage_dir=storage_dir,
        model_path=model_path,
        gemini_api_key=os.environ.get("GEMINI_API_KEY", "").strip(),
        openai_api_key=os.environ.get("OPENAI_API_KEY", "").strip(),
        llm_model=os.environ.get("LLM_MODEL", "gemini-2.5-flash").strip(),
        openrouter_api_key=os.environ.get("OPENROUTER_API_KEY", "").strip(),
        openrouter_model=os.environ.get(
            "OPENROUTER_MODEL", "nvidia/nemotron-3-ultra-550b-a55b:free"
        ).strip(),
    )
