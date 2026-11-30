"""Seeded synthetic healthcare cohort generator for PharmaLead AI.

Generates realistic fictional organizations, inquiry traits available strictly at
qualification time, and noisy 60-day conversion outcomes. Keeps generator seed,
feature dictionary, and label rules documented alongside the artifact.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
import numpy as np
import pandas as pd

DEFAULT_SEED = 20261130

SEGMENTS = ["hospital", "laboratory", "distributor", "hcp", "clinic", "research"]
SOURCES = ["conference", "website", "field_rep", "webinar", "distributor_portal", "crm_import"]
INTENTS = ["quotation_request", "demo_request", "product_inquiry", "scientific_inquiry", "general_contact"]
URGENCIES = ["immediate", "this_quarter", "exploratory"]
TERRITORIES = ["BLR-CENTRAL", "BLR-SOUTH", "KA-SOUTH", "MH-WEST", "TS-HYD"]

FEATURE_DICTIONARY = {
    "segment": "Resolved customer segment at qualification (hospital, laboratory, distributor, hcp, clinic, research).",
    "source": "First-touch lead capture channel (conference, website, field_rep, webinar, distributor_portal, crm_import).",
    "intent": "Explicit commercial/scientific intent extracted at qualification.",
    "urgency": "Timeframe indicated in inquiry (immediate, this_quarter, exploratory).",
    "territory": "Assigned commercial territory code.",
    "prior_interactions_count": "Completed interactions logged on the organization BEFORE qualification timestamp.",
    "has_territory_coverage": "1 if an eligible specialist territory exists in the org's region, else 0.",
    "evidence_completeness": "Weighted evidence completeness score on [0, 1] computed at qualification.",
    "estimated_value_log": "log1p of estimated deal value in INR lakhs (0 if unknown at qualification).",
    "value_known": "1 if estimated value was supplied or evidenced before qualification, else 0.",
}

LABEL_RULE = (
    "Binary outcome won_within_60d = 1 if the opportunity closed as 'won' within 60 days "
    "from qualified_at; 0 if lost or still open past day 60. Records younger than 60 days "
    "at snapshot_date are excluded from evaluation as immature."
)


@dataclass(frozen=True)
class CohortConfig:
    seed: int = DEFAULT_SEED
    n_organizations: int = 240
    n_records: int = 1400
    snapshot_date: datetime = datetime(2026, 11, 30, tzinfo=timezone.utc)


def generate_synthetic_cohort(config: CohortConfig = CohortConfig()) -> pd.DataFrame:
    """Create a deterministic, chronologically ordered synthetic lead cohort."""
    rng = np.random.default_rng(config.seed)

    org_ids = [f"ORG-{i:04d}" for i in range(config.n_organizations)]
    org_segments = rng.choice(SEGMENTS, size=config.n_organizations, p=[0.28, 0.20, 0.16, 0.18, 0.10, 0.08])
    org_territories = rng.choice(TERRITORIES, size=config.n_organizations, p=[0.30, 0.25, 0.15, 0.15, 0.15])
    # Latent organization propensity (unknown at prediction time, induces org correlation)
    org_latent = rng.normal(0.0, 0.35, size=config.n_organizations)

    rows = []
    start_date = config.snapshot_date - timedelta(days=420)

    for idx in range(config.n_records):
        org_idx = int(rng.integers(0, config.n_organizations))
        org_id = org_ids[org_idx]
        segment = str(org_segments[org_idx])
        territory = str(org_territories[org_idx])

        # Chronological arrival across 420 days up to snapshot_date
        days_offset = float(rng.uniform(0, 415))
        qualified_at = start_date + timedelta(days=days_offset)
        age_days = (config.snapshot_date - qualified_at).total_seconds() / 86400.0
        mature_60d = age_days >= 60.0

        source = str(rng.choice(SOURCES, p=[0.24, 0.22, 0.20, 0.14, 0.12, 0.08]))
        intent = str(rng.choice(INTENTS, p=[0.24, 0.26, 0.26, 0.14, 0.10]))
        urgency = str(rng.choice(URGENCIES, p=[0.28, 0.44, 0.28]))
        prior_interactions = int(rng.poisson(1.2))
        has_coverage = int(rng.random() < (0.94 if territory.startswith("BLR") else 0.78))
        evidence_completeness = float(np.clip(rng.beta(4.5, 1.8), 0.35, 1.0))

        value_known = int(rng.random() < (0.82 if segment in {"hospital", "laboratory", "distributor"} else 0.45))
        if value_known:
            base_lakhs = {
                "hospital": 24.0,
                "laboratory": 18.0,
                "distributor": 28.0,
                "research": 15.0,
                "clinic": 7.0,
                "hcp": 4.0,
            }[segment]
            est_lakhs = float(np.clip(rng.lognormal(np.log(base_lakhs), 0.55), 1.5, 120.0))
        else:
            est_lakhs = 0.0
        est_value_log = float(np.log1p(est_lakhs))

        # Logit for 60-day conversion using ONLY qualification-time signals + noise
        logit = -1.75
        logit += {
            "quotation_request": 1.35,
            "demo_request": 0.95,
            "product_inquiry": 0.45,
            "scientific_inquiry": -0.15,
            "general_contact": -0.80,
        }[intent]
        logit += {"immediate": 0.85, "this_quarter": 0.25, "exploratory": -0.55}[urgency]
        logit += {
            "hospital": 0.45,
            "laboratory": 0.40,
            "distributor": 0.30,
            "research": 0.05,
            "clinic": -0.10,
            "hcp": -0.35,
        }[segment]
        logit += {
            "field_rep": 0.45,
            "conference": 0.30,
            "distributor_portal": 0.25,
            "website": 0.10,
            "webinar": -0.05,
            "crm_import": -0.15,
        }[source]
        logit += 0.22 * min(prior_interactions, 4)
        logit += 0.45 * has_coverage
        logit += 0.75 * (evidence_completeness - 0.7)
        logit += 0.14 * est_value_log if value_known else -0.15
        logit += float(org_latent[org_idx])
        logit += float(rng.normal(0.0, 0.35))

        true_prob = float(1.0 / (1.0 + np.exp(-logit)))
        won_within_60d = int(rng.random() < true_prob) if mature_60d else -1

        rows.append(
            {
                "record_id": f"SYN-{idx:05d}",
                "organization_id": org_id,
                "qualified_at": qualified_at.isoformat(),
                "age_days": round(age_days, 2),
                "mature_60d": mature_60d,
                "segment": segment,
                "source": source,
                "intent": intent,
                "urgency": urgency,
                "territory": territory,
                "prior_interactions_count": prior_interactions,
                "has_territory_coverage": has_coverage,
                "evidence_completeness": round(evidence_completeness, 4),
                "estimated_value_log": round(est_value_log, 4),
                "value_known": value_known,
                "won_within_60d": won_within_60d,
            }
        )

    df = pd.DataFrame(rows).sort_values("qualified_at").reset_index(drop=True)
    return df
