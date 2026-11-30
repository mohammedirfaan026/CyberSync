"""Isolated test database fixture for PharmaLead API & workflow tests."""

from __future__ import annotations

import os
from pathlib import Path
import tempfile

import pytest
from fastapi.testclient import TestClient


@pytest.fixture()
def api_client(tmp_path: Path):
    db_path = tmp_path / "test_pharmalead.db"
    storage_dir = tmp_path / "storage"
    os.environ["DATABASE_URL"] = f"sqlite:///{db_path.as_posix()}"
    os.environ["STORAGE_DIR"] = str(storage_dir)
    os.environ["DEMO_MODE"] = "true"

    from apps.api.db import configure_database, init_db, session_scope
    from apps.api.seed import seed_database
    from apps.api.main import app

    configure_database(os.environ["DATABASE_URL"])
    init_db()
    with session_scope() as db:
        seed_database(db)

    with TestClient(app) as client:
        yield client
