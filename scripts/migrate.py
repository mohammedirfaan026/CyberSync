"""Apply the repository's versioned PostgreSQL SQL files with a dedicated migration account."""

import hashlib
import os
from pathlib import Path

import psycopg


def migrate(connection: psycopg.Connection) -> list[str]:
    applied: list[str] = []
    migrations = Path(__file__).resolve().parents[1] / "db" / "migrations"
    with connection.transaction():
        connection.execute("SELECT pg_advisory_xact_lock(584201026)")
        connection.execute(
            "CREATE TABLE IF NOT EXISTS schema_migrations "
            "(name text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())"
        )
        recorded = dict(connection.execute("SELECT name, checksum FROM schema_migrations").fetchall())
        for path in sorted(migrations.glob("*.sql")):
            contents = path.read_bytes()
            # Git may check out the same SQL with CRLF on Windows.
            normalized = contents.replace(b"\r\n", b"\n")
            checksum = hashlib.sha256(normalized).hexdigest()
            if path.name in recorded:
                if recorded[path.name] != checksum:
                    raise RuntimeError(f"Checksum mismatch for applied migration {path.name}")
                continue
            connection.execute(normalized.decode("utf-8"))
            connection.execute("INSERT INTO schema_migrations (name, checksum) VALUES (%s, %s)", (path.name, checksum))
            applied.append(path.name)
    return applied


if __name__ == "__main__":
    with psycopg.connect(os.environ["MIGRATION_DATABASE_URL"]) as conn:
        applied = migrate(conn)
    print("Applied " + ", ".join(applied) if applied else "Database is up to date.")
