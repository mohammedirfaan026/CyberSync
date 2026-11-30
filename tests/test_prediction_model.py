"""Tests for the offline ML training pipeline, leakage prevention, and runtime fallback."""

from __future__ import annotations

from pathlib import Path
from datetime import datetime, timedelta

from ml.generator import CohortConfig, generate_synthetic_cohort
from ml.predictor import build_qualification_features, predict_conversion_60d
from ml.train_and_eval import FORBIDDEN_POST_QUALIFICATION, split_time_and_disjoint_orgs, train_and_persist


def test_synthetic_split_disjoint_orgs_and_chronological_cutoff():
    df = generate_synthetic_cohort(CohortConfig(n_organizations=150, n_records=1500))
    splits = split_time_and_disjoint_orgs(df)

    train_orgs = set(splits["train_df"]["organization_id"])
    val_orgs = set(splits["val_df"]["organization_id"])
    test_orgs = set(splits["test_df"]["organization_id"])

    assert train_orgs.isdisjoint(val_orgs)
    assert train_orgs.isdisjoint(test_orgs)
    assert val_orgs.isdisjoint(test_orgs)
    assert splits["excluded_immature"] > 0
    assert splits["train_df"]["qualified_at"].max() <= splits["val_df"]["qualified_at"].min()
    assert splits["val_df"]["qualified_at"].max() <= splits["test_df"]["qualified_at"].min()
    for previous, current in (("train_df", "val_df"), ("val_df", "test_df")):
        last = datetime.fromisoformat(splits[previous]["qualified_at"].max())
        first = datetime.fromisoformat(splits[current]["qualified_at"].min())
        assert last + timedelta(days=60) < first


def test_model_artifact_beats_baseline_and_handles_missing_artifact(tmp_path: Path):
    report = train_and_persist(output_dir=tmp_path)
    assert report["held_out_test"]["model"]["brier_score"] < report["held_out_test"]["baseline_training_prevalence"]["brier_score"]
    assert 0.0 < report["held_out_test"]["model"]["roc_auc"] <= 1.0
    assert len(report["calibration_bins"]) >= 4
    assert sum(row["count"] for row in report["calibration_bins"]) == report["split_summary"]["test_samples"]

    feats = build_qualification_features(
        segment="hospital",
        source="conference",
        intent="quotation_request",
        urgency="immediate",
        territory="BLR-CENTRAL",
        prior_interactions_count=2,
        has_territory_coverage=True,
        evidence_completeness=0.95,
        estimated_value_lakhs=28.5,
    )
    assert set(feats.keys()).isdisjoint(FORBIDDEN_POST_QUALIFICATION)

    pred = predict_conversion_60d(feats, artifact_path=tmp_path / "conversion_model_v1.joblib")
    assert pred["available"] is True
    assert 0.0 <= pred["probability"] <= 1.0
    assert "synthetic training data" in pred["synthetic_label"].lower()

    missing_pred = predict_conversion_60d(feats, artifact_path=tmp_path / "does_not_exist.joblib")
    assert missing_pred["available"] is False
    assert missing_pred["probability"] is None
