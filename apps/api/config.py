"""Application configuration loaded cleanly from environment variables."""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

API_DIR = Path(__file__).resolve().parent
REPO_ROOT = API_DIR.parent.parent


@dataclass(frozen=True)
class Settings:
    database_url: str
    jwt_secret: str
    jwt_issuer: str
    jwt_audience: str
    app_origin: str
    demo_mode: bool
    storage_dir: Path
    model_path: Path
    gemini_api_key: str
    openrouter_api_key: str
    openai_api_key: str
    llm_model: str
    openrouter_model: str


def _load_env_file(path: Path) -> None:
    if not path.is_file():
        return
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        k, v = k.strip(), v.strip()
        if k and k not in os.environ and v:
            os.environ[k] = v


def load_settings() -> Settings:
    if "PYTEST_CURRENT_TEST" not in os.environ:
        _load_env_file(REPO_ROOT / ".env")

    db_url = os.environ.get("DATABASE_URL", "").strip()
    if not db_url:
        db_file = API_DIR / "pharmalead_demo.db"
        db_url = f"sqlite:///{db_file.as_posix()}"

    storage_env = os.environ.get("STORAGE_DIR", "").strip()
    if storage_env:
        storage_p = Path(storage_env)
        storage_dir = storage_p if storage_p.is_absolute() else (REPO_ROOT / storage_p)
    else:
        storage_dir = API_DIR / "storage"

    model_env = os.environ.get("MODEL_PATH", "").strip()
    if model_env:
        model_p = Path(model_env)
        if model_p.exists():
            model_path = model_p
        elif (REPO_ROOT / model_p).exists():
            model_path = (REPO_ROOT / model_p).resolve()
        else:
            model_path = (REPO_ROOT / "ml" / "artifacts" / "conversion_model_v1.joblib")
    else:
        model_path = REPO_ROOT / "ml" / "artifacts" / "conversion_model_v1.joblib"

    return Settings(
        database_url=db_url,
        jwt_secret=os.environ.get("JWT_SECRET", "pharmalead-local-demo-secret-key-2026"),
        jwt_issuer=os.environ.get("JWT_ISSUER", "pharmalead-local"),
        jwt_audience=os.environ.get("JWT_AUDIENCE", "pharmalead-api"),
        app_origin=os.environ.get("APP_ORIGIN", "http://localhost:3000"),
        demo_mode=os.environ.get("DEMO_MODE", "true").lower() in {"1", "true", "yes"},
        storage_dir=storage_dir,
        model_path=model_path,
        gemini_api_key=os.environ.get("GEMINI_API_KEY", "").strip(),
        openrouter_api_key=os.environ.get("OPENROUTER_API_KEY", "").strip(),
        openai_api_key=os.environ.get("OPENAI_API_KEY", "").strip(),
        llm_model=os.environ.get("LLM_MODEL", "gemini-2.5-flash").strip(),
        openrouter_model=os.environ.get("OPENROUTER_MODEL", "nvidia/nemotron-3-ultra-550b-a55b:free").strip(),
    )
