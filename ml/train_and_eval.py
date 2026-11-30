"""Train and evaluate the offline 60-day conversion probability model.

Strictly enforces qualification-time feature cutoff, chronological time windows
with disjoint held-out organizations, training-only preprocessing, baseline
comparison, and persisted model/metrics artifacts.
"""

from __future__ import annotations

import json
from time import perf_counter
from pathlib import Path
from typing import Any

import joblib
import numpy as np
import pandas as pd
from sklearn.calibration import calibration_curve
from sklearn.compose import ColumnTransformer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (
    average_precision_score, brier_score_loss, confusion_matrix, f1_score,
    log_loss, precision_score, recall_score, roc_auc_score,
)
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler

from ml.generator import CohortConfig, DEFAULT_SEED, FEATURE_DICTIONARY, LABEL_RULE, generate_synthetic_cohort

MODEL_VERSION = "conversion_logreg_v1.1.0"
HORIZON_DAYS = 60
CATEGORICAL_FEATURES = ["segment", "source", "intent", "urgency", "territory"]
NUMERIC_FEATURES = [
    "prior_interactions_count",
    "has_territory_coverage",
    "evidence_completeness",
    "estimated_value_log",
    "value_known",
]
ALLOWED_AT_QUALIFICATION = set(CATEGORICAL_FEATURES + NUMERIC_FEATURES)
FORBIDDEN_POST_QUALIFICATION = {
    "current_owner",
    "rep_membership_id",
    "stage",
    "outcome_notes",
    "post_qualification_activity",
    "closed_at",
}

ARTIFACTS_DIR = Path(__file__).resolve().parent / "artifacts"


def build_pipeline(c_value: float = 1.0) -> Pipeline:
    preprocessor = ColumnTransformer(
        transformers=[
            ("cat", OneHotEncoder(handle_unknown="ignore", sparse_output=False), CATEGORICAL_FEATURES),
            ("num", StandardScaler(), NUMERIC_FEATURES),
        ]
    )
    clf = LogisticRegression(C=c_value, max_iter=1000, random_state=DEFAULT_SEED)
    return Pipeline([("prep", preprocessor), ("clf", clf)])


def split_time_and_disjoint_orgs(df: pd.DataFrame, seed: int = DEFAULT_SEED) -> dict[str, Any]:
    """Reserve chronological windows AND disjoint organizations across train/val/test."""
    immature_mask = ~df["mature_60d"]
    excluded_immature = int(immature_mask.sum())
    mature_df = df[~immature_mask].sort_values("qualified_at").reset_index(drop=True)

    rng = np.random.default_rng(seed + 17)
    unique_orgs = sorted(mature_df["organization_id"].unique().tolist())
    shuffled_orgs = list(rng.permutation(unique_orgs))
    n_orgs = len(shuffled_orgs)
    train_orgs = set(shuffled_orgs[: int(0.65 * n_orgs)])
    val_orgs = set(shuffled_orgs[int(0.65 * n_orgs) : int(0.82 * n_orgs)])
    test_orgs = set(shuffled_orgs[int(0.82 * n_orgs) :])

    n_rows = len(mature_df)
    t_train_end = int(0.55 * n_rows)
    t_val_end = int(0.80 * n_rows)

    train_window = mature_df.iloc[:t_train_end]
    val_window = mature_df.iloc[t_train_end:t_val_end]
    test_window = mature_df.iloc[t_val_end:]

    horizon = pd.Timedelta(days=HORIZON_DAYS)
    # Every retained example's label is available before the next evaluation period.
    train_known = pd.to_datetime(train_window["qualified_at"], utc=True) + horizon < pd.Timestamp(val_window["qualified_at"].iloc[0])
    val_known = pd.to_datetime(val_window["qualified_at"], utc=True) + horizon < pd.Timestamp(test_window["qualified_at"].iloc[0])
    purged = int((~train_known).sum() + (~val_known).sum())
    train_window = train_window[train_known]
    val_window = val_window[val_known]

    train_df = train_window[train_window["organization_id"].isin(train_orgs)].reset_index(drop=True)
    val_df = val_window[val_window["organization_id"].isin(val_orgs)].reset_index(drop=True)
    test_df = test_window[test_window["organization_id"].isin(test_orgs)].reset_index(drop=True)

    excluded_overlap = n_rows - (len(train_df) + len(val_df) + len(test_df))

    return {
        "train_df": train_df,
        "val_df": val_df,
        "test_df": test_df,
        "excluded_immature": excluded_immature,
        "excluded_cross_split_rows": int(excluded_overlap) - purged,
        "excluded_label_overlap_rows": purged,
        "train_orgs_count": len(train_orgs),
        "val_orgs_count": len(val_orgs),
        "test_orgs_count": len(test_orgs),
    }


def evaluate_binary(y_true: np.ndarray, probs: np.ndarray, threshold: float) -> dict[str, Any]:
    prevalence = float(np.mean(y_true))
    brier = float(brier_score_loss(y_true, probs))
    ap = float(average_precision_score(y_true, probs))
    roc = float(roc_auc_score(y_true, probs)) if len(np.unique(y_true)) > 1 else None
    selected = probs >= threshold
    top_indices = np.argsort(-probs, kind="stable")[:max(1, int(np.ceil(len(probs) * 0.10)))]
    top_precision = float(np.mean(y_true[top_indices]))
    return {
        "prevalence": round(prevalence, 4),
        "brier_score": round(brier, 4),
        "average_precision": round(ap, 4),
        "roc_auc": round(roc, 4) if roc is not None else None,
        "mean_predicted": round(float(np.mean(probs)), 4),
        "threshold": threshold,
        "precision": round(float(precision_score(y_true, selected, zero_division=0)), 4),
        "recall": round(float(recall_score(y_true, selected, zero_division=0)), 4),
        "f1": round(float(f1_score(y_true, selected, zero_division=0)), 4),
        "log_loss": round(float(log_loss(y_true, probs, labels=[0, 1])), 4),
        "confusion_matrix": confusion_matrix(y_true, selected, labels=[0, 1]).tolist(),
        "top_10_percent_precision": round(top_precision, 4),
        "top_10_percent_lift": round(top_precision / prevalence, 4) if prevalence else None,
        "top_10_percent_count": len(top_indices),
    }


def compute_calibration_bins(y_true: np.ndarray, probs: np.ndarray, n_bins: int = 5) -> list[dict[str, Any]]:
    prob_true, prob_pred = calibration_curve(y_true, probs, n_bins=n_bins, strategy="quantile")
    edges = np.quantile(probs, np.linspace(0, 1, n_bins + 1))
    counts = np.bincount(np.searchsorted(edges[1:-1], probs), minlength=n_bins)
    bins = []
    for idx, count in enumerate(counts[counts > 0]):
        bins.append(
            {
                "bin": idx + 1,
                "predicted_mean": round(float(prob_pred[idx]), 4),
                "observed_rate": round(float(prob_true[idx]), 4),
                "count": int(count),
            }
        )
    return bins


def train_and_persist(output_dir: Path = ARTIFACTS_DIR) -> dict[str, Any]:
    output_dir.mkdir(parents=True, exist_ok=True)
    # Use 4,200 synthetic records so each disjoint time x org window has clean sample size
    cohort = generate_synthetic_cohort(CohortConfig(seed=DEFAULT_SEED, n_organizations=300, n_records=4200))
    splits = split_time_and_disjoint_orgs(cohort, seed=DEFAULT_SEED)

    train_df = splits["train_df"]
    val_df = splits["val_df"]
    test_df = splits["test_df"]

    assert set(train_df["organization_id"]).isdisjoint(set(test_df["organization_id"]))
    assert set(val_df["organization_id"]).isdisjoint(set(test_df["organization_id"]))
    assert train_df["qualified_at"].max() <= val_df["qualified_at"].min()
    assert val_df["qualified_at"].max() <= test_df["qualified_at"].min()

    feature_cols = CATEGORICAL_FEATURES + NUMERIC_FEATURES
    X_train, y_train = train_df[feature_cols], train_df["won_within_60d"].to_numpy()
    X_val, y_val = val_df[feature_cols], val_df["won_within_60d"].to_numpy()
    X_test, y_test = test_df[feature_cols], test_df["won_within_60d"].to_numpy()

    best_c = 1.0
    best_val_brier = float("inf")
    best_pipe: Pipeline | None = None
    fit_started = perf_counter()
    for c_cand in (0.1, 0.3, 1.0, 3.0):
        pipe = build_pipeline(c_cand)
        pipe.fit(X_train, y_train)
        val_probs = pipe.predict_proba(X_val)[:, 1]
        val_brier = brier_score_loss(y_val, val_probs)
        if val_brier < best_val_brier:
            best_val_brier = float(val_brier)
            best_c = c_cand
            best_pipe = pipe

    assert best_pipe is not None
    training_seconds = perf_counter() - fit_started
    validation_probs = best_pipe.predict_proba(X_val)[:, 1]
    threshold = max(
        (idx / 20 for idx in range(2, 19)),
        key=lambda cutoff: f1_score(y_val, validation_probs >= cutoff, zero_division=0),
    )
    test_probs = best_pipe.predict_proba(X_test)[:, 1]
    train_prevalence = float(np.mean(y_train))
    baseline_probs = np.full(len(y_test), train_prevalence, dtype=float)

    model_metrics = evaluate_binary(y_test, test_probs, threshold)
    baseline_metrics = evaluate_binary(y_test, baseline_probs, 0.5)
    calibration_bins = compute_calibration_bins(y_test, test_probs, n_bins=5)
    single_row = X_test.iloc[[0]]
    durations_ms = []
    for _ in range(40):
        inference_started = perf_counter()
        best_pipe.predict_proba(single_row)
        durations_ms.append((perf_counter() - inference_started) * 1000)

    quality_note = (
        "Regularized logistic regression improves Brier score and ranking (ROC-AUC / Average Precision) "
        "over the training-prevalence baseline on unseen organizations in the latest time window."
        if model_metrics["brier_score"] < baseline_metrics["brier_score"]
        else "Model shows limited calibration lift over baseline on this synthetic split; treat scores as directional."
    )

    metrics_report = {
        "model_version": MODEL_VERSION,
        "training_label": "Simulated estimate · synthetic training data",
        "horizon_days": 60,
        "seed": DEFAULT_SEED,
        "selected_C": best_c,
        "split_summary": {
            "total_generated": int(len(cohort)),
            "excluded_immature_lt_60d": splits["excluded_immature"],
            "excluded_cross_window_org_rows": splits["excluded_cross_split_rows"],
            "excluded_label_overlap_rows": splits["excluded_label_overlap_rows"],
            "train_samples": int(len(train_df)),
            "validation_samples": int(len(val_df)),
            "test_samples": int(len(test_df)),
            "train_organizations": splits["train_orgs_count"],
            "validation_organizations": splits["val_orgs_count"],
            "test_organizations": splits["test_orgs_count"],
            "train_time_range": [str(train_df["qualified_at"].min()), str(train_df["qualified_at"].max())],
            "test_time_range": [str(test_df["qualified_at"].min()), str(test_df["qualified_at"].max())],
        },
        "held_out_test": {
            "model": model_metrics,
            "baseline_training_prevalence": baseline_metrics,
            "brier_improvement": round(baseline_metrics["brier_score"] - model_metrics["brier_score"], 4),
            "ap_lift": round(model_metrics["average_precision"] - baseline_metrics["average_precision"], 4),
        },
        "calibration_bins": calibration_bins,
        "cpu_measurements": {
            "training_seconds": round(training_seconds, 4),
            "prediction_p50_ms": round(float(np.median(durations_ms)), 3),
            "prediction_p95_ms": round(float(np.percentile(durations_ms, 95)), 3),
            "timed_predictions": len(durations_ms),
        },
        "quality_assessment": quality_note,
    }

    model_card = {
        "model_version": MODEL_VERSION,
        "algorithm": "Regularized LogisticRegression + StandardScaler + OneHotEncoder",
        "horizon_days": 60,
        "label_rule": LABEL_RULE,
        "feature_dictionary": FEATURE_DICTIONARY,
        "excluded_post_qualification_fields": sorted(FORBIDDEN_POST_QUALIFICATION),
        "limitations": (
            "Trained purely on seeded synthetic healthcare inquiry cohorts. "
            "Must NOT be interpreted as calibrated real-world hospital win rates without historical CRM retraining."
        ),
    }

    bundle = {
        "pipeline": best_pipe,
        "model_version": MODEL_VERSION,
        "categorical_features": CATEGORICAL_FEATURES,
        "numeric_features": NUMERIC_FEATURES,
        "horizon_days": 60,
        "training_label": "Simulated estimate · synthetic training data",
        "metrics_report": metrics_report,
    }

    artifact_path = output_dir / "conversion_model_v1.joblib"
    joblib.dump(bundle, artifact_path)
    (output_dir / "metrics_report.json").write_text(json.dumps(metrics_report, indent=2), encoding="utf-8")
    (output_dir / "model_card.json").write_text(json.dumps(model_card, indent=2), encoding="utf-8")

    return metrics_report


if __name__ == "__main__":
    report = train_and_persist()
    print(json.dumps(report, indent=2))
