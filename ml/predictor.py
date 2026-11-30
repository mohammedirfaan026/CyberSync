"""Safe runtime predictor for the offline-trained 60-day conversion model."""

from __future__ import annotations

import json
import math
from datetime import datetime, timezone
from functools import lru_cache
from pathlib import Path
from typing import Any

import joblib
import pandas as pd

DEFAULT_ARTIFACT_PATH = Path(__file__).resolve().parent / "artifacts" / "conversion_model_v1.joblib"
DEFAULT_METRICS_PATH = Path(__file__).resolve().parent / "artifacts" / "metrics_report.json"

REQUIRED_FEATURES = {
    "segment",
    "source",
    "intent",
    "urgency",
    "territory",
    "prior_interactions_count",
    "has_territory_coverage",
    "evidence_completeness",
    "estimated_value_log",
    "value_known",
}


def load_model_bundle(artifact_path: Path | None = None) -> dict[str, Any] | None:
    path = artifact_path or DEFAULT_ARTIFACT_PATH
    try:
        revision = path.stat()
    except OSError:
        return None
    return _load_model_revision(path.resolve(), revision.st_mtime_ns, revision.st_size, revision.st_ino)


@lru_cache(maxsize=4)
def _load_model_revision(path: Path, modified_ns: int, size: int, inode: int) -> dict[str, Any] | None:
    try:
        bundle = joblib.load(path)
        if not isinstance(bundle, dict) or "pipeline" not in bundle or "model_version" not in bundle:
            return None
        return bundle
    except Exception:
        return None


def load_metrics_report(metrics_path: Path | None = None) -> dict[str, Any] | None:
    path = metrics_path or DEFAULT_METRICS_PATH
    if not path.is_file():
        return None
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return None


def build_qualification_features(
    *,
    segment: str | None,
    source: str | None,
    intent: str | None,
    urgency: str | None,
    territory: str | None,
    prior_interactions_count: int,
    has_territory_coverage: bool,
    evidence_completeness: float,
    estimated_value_lakhs: float | None,
) -> dict[str, Any]:
    """Assemble strictly qualification-time features (excludes owner, stage, post-qual activity)."""
    value_known = 1 if (estimated_value_lakhs is not None and estimated_value_lakhs > 0) else 0
    est_val_log = math.log1p(float(estimated_value_lakhs)) if value_known else 0.0
    return {
        "segment": segment.lower() if segment else None,
        "source": source.lower() if source else None,
        "intent": intent.lower() if intent else None,
        "urgency": urgency.lower() if urgency else None,
        "territory": territory.upper() if territory else None,
        "prior_interactions_count": max(0, int(prior_interactions_count)),
        "has_territory_coverage": 1 if has_territory_coverage else 0,
        "evidence_completeness": round(max(0.0, min(1.0, float(evidence_completeness))), 4),
        "estimated_value_log": round(est_val_log, 4),
        "value_known": value_known,
    }


def predict_conversion_60d(
    features: dict[str, Any],
    *,
    prediction_time: datetime | None = None,
    artifact_path: Path | None = None,
) -> dict[str, Any]:
    """Return a versioned, bounded 60-day conversion estimate or an unavailable status."""
    now = prediction_time or datetime.now(timezone.utc)
    bundle = load_model_bundle(artifact_path)
    if bundle is None:
        return {
            "available": False,
            "probability": None,
            "horizon_days": 60,
            "predicted_at": now.isoformat(),
            "model_version": None,
            "synthetic_label": "Estimate unavailable (model file not loaded)",
            "reason": "Model artifact is missing or incompatible; priority scoring remains active.",
        }

    missing = {key for key in REQUIRED_FEATURES if features.get(key) is None}
    if missing:
        return {
            "available": False,
            "probability": None,
            "horizon_days": bundle.get("horizon_days", 60),
            "predicted_at": now.isoformat(),
            "model_version": bundle.get("model_version"),
            "synthetic_label": "Estimate unavailable",
            "reason": f"Missing required model inputs: {', '.join(sorted(missing))}",
        }

    cols = bundle["categorical_features"] + bundle["numeric_features"]
    frame = pd.DataFrame([{k: features[k] for k in cols}])
    prob = float(bundle["pipeline"].predict_proba(frame)[0, 1])
    prob = round(max(0.0, min(1.0, prob)), 4)

    return {
        "available": True,
        "probability": prob,
        "horizon_days": int(bundle.get("horizon_days", 60)),
        "predicted_at": now.isoformat(),
        "model_version": bundle["model_version"],
        "synthetic_label": "Simulated estimate · synthetic training data",
        "features_used": {k: features[k] for k in cols},
    }
