# PharmaLead AI Architecture & Technical Reference

## System Overview

PharmaLead AI uses a modular FastAPI backend (`apps/api`) as the single source of truth for commercial logic, paired with a responsive Next.js TypeScript frontend (`apps/web`) and a persistent worker (`apps/api/worker.py`).

### Key Boundaries

- **Browser to API**: The UI signs in against `/v1/auth/login` (receiving a signed JWT) and passes `Authorization: Bearer <token>` on every protected call. The public intake form posts anonymously to `/v1/public/forms/{form_key}/inquiries` and receives only a neutral receipt reference.
- **Domain Modules (`apps/api/domain/`)**:
  - `intake.py` + `extraction.py`: Validates multipart `.txt`/`.pdf` files (`PyMuPDF`), extracts quoted line spans, leaves missing specialty unknown, flags unsupported catalog terms for review, and handles CSV row-level idempotency.
  - `identity.py`: Normalizes email/phone, blocks organizations by tenant + city (plus domain checks), ranks candidates with `RapidFuzz`, and enforces separate commercial lifecycles across distinct departments at the same institution.
  - `scoring.py`: Deterministic segment-aware 0-100 Business Priority and Data Confidence rules with editable normalized weights and manager override auditing. Prescribing volume is explicitly excluded.
  - `routing.py`: Snapshots unassigned deals and rep capacities, checks territory/specialty/availability/capacity exclusions, computes 100-point pair match scores, and runs both **Greedy** baseline and **4-stage Lexicographic OR-Tools CP-SAT** optimization (with `SciPy` HiGHS MILP fallback). Commits lock and verify snapshot freshness, returning `409 Conflict` if stale.
  - `sla.py`: Evaluates 48-hour due, overdue, and 96-hour manager escalation thresholds against the tenant business clock (`get_tenant_now`), writing unique `event_key + recipient` notifications so sweeps never duplicate alerts.
  - `assistant.py`: Scoped data readers (`get_opportunity_timeline`, `get_organization_360`, `get_stalled_opportunities`, `get_rep_workloads`) plus consent policy gating. Enforces `internal_task` when phone/email consent is missing or withdrawn, and validates citations against authorized evidence IDs.
  - `analytics.py`: Computes funnel metrics, assignment latency, source/territory cohorts, rep workloads, illustrative 60-day expected pipeline value, and loads `ml/artifacts/metrics_report.json`.

## API Endpoints (`/v1`)

| Endpoint | Purpose | Access |
|---|---|---|
| `POST /v1/auth/login`, `GET /v1/auth/me` | Issue JWT & fetch current workspace profile/policy | Public login / Authenticated |
| `POST /v1/public/forms/{key}/inquiries` | Public hospital/doctor inquiry submission (`202`) | Public opaque key |
| `POST /v1/leads`, `GET /v1/leads`, `GET /v1/leads/{id}` | Capture, list, and inspect inquiries + evidence | Staff (rep scoped to own) |
| `POST /v1/imports`, `POST /v1/evidence/uploads`, `GET /v1/jobs/{id}` | Bulk CSV import & PDF/text extraction jobs | Operations / Manager / Rep (upload) |
| `POST /v1/leads/{id}/resolve`, `POST /v1/leads/{id}/qualify` | Link hospital/duplicate, edit gaps, score & open deal | Operations / Manager / Admin |
| `POST /v1/routing/previews`, `POST /v1/routing/runs/{id}/commit` | Compare Greedy vs CP-SAT and commit single owners | Manager / Ops (preview) / Manager (commit) |
| `GET /v1/opportunities/{id}`, `POST /v1/opportunities/{id}/activities`, `POST /v1/opportunities/{id}/transition` | Track timeline, log completed outreach, move stages | Assigned Rep / Manager |
| `POST /v1/assistant/recommendations`, `POST /v1/recommendations/{id}/accept` | Generate consent-checked summary/next step & create task | Assigned Rep / Manager |
| `GET /v1/notifications`, `PATCH /v1/notifications/{id}` | Recipient alert feed & persistent read state | Recipient only |
| `GET /v1/analytics/overview` | Tenant-scoped KPIs, drill-downs, and ML evaluation | Manager / Leadership / Ops / Admin |
| `PUT /v1/settings/policies`, `GET /v1/audit` | Publish weight/routing policy & inspect audit trail | Ops / Admin / Manager |
| `POST /v1/demo/clock/advance`, `POST /v1/demo/reset` | Demo time simulator & workspace reset | Demo Admin (demo tenant only) |

## Failure & Fallback Paths

- **Model artifact missing or unreadable**: `predict_conversion_60d` returns `available: false` cleanly; priority scoring, routing, and deal management keep working uninterrupted.
- **External LLM unavailable or unconfigured**: `assistant.py` and `extraction.py` use deterministic grounded extraction and policy-compliant rules-based recommendations, labeled cleanly in `generation_status`.
- **Unreadable uploaded document**: Marks the extraction job readable=false and routes the lead to `review` with manual entry enabled.
- **Concurrent routing commit**: Enforced by snapshot hash check + optimistic `version` + partial unique DB index `uq_active_assignment_opp` (`ended_at IS NULL`), returning `409 Conflict` with prompt to recalculate.
