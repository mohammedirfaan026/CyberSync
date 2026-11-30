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
| `POST /v1/auth/login`, `GET /v1/auth/me` | Local demo sign-in or profile lookup with a managed-provider token | Local demo / Authenticated |
| `POST /v1/public/forms/{key}/inquiries` | Public hospital/doctor inquiry submission (`202`) | Public opaque key |
| `POST /v1/leads`, `GET /v1/leads`, `GET /v1/leads/{id}` | Capture, list, and inspect inquiries + evidence | Staff (rep scoped to own) |
| `POST /v1/imports`, `POST /v1/evidence/uploads`, `GET /v1/jobs/{id}` | Bulk CSV import & PDF/text extraction jobs | Operations / Manager / Rep (upload) |
| `POST /v1/leads/{id}/resolve`, `POST /v1/leads/{id}/qualify` | Link hospital/duplicate, edit gaps, score & open deal | Operations / Manager / Admin |
| `POST /v1/routing/previews`, `POST /v1/routing/runs/{id}/commit` | Compare Greedy vs CP-SAT and commit single owners | Manager / Ops (preview) / Manager (commit) |
| `GET /v1/opportunities/{id}`, `POST /v1/opportunities/{id}/activities`, `POST /v1/opportunities/{id}/transition` | Track timeline, log completed outreach, move stages | Assigned Rep / Manager |
| `POST /v1/assistant/recommendations`, `POST /v1/recommendations/{id}/accept` | Generate consent-checked summary/next step & create task | Assigned Rep / Manager |
| `POST /v1/contacts/{id}/consent` | Record a channel decision, evidence reference and audit event | Assigned Rep / Ops / Manager / Admin |
| `GET /v1/notifications`, `PATCH /v1/notifications/{id}` | Recipient alert feed & persistent read state | Recipient only |
| `GET /v1/analytics/overview` | Tenant-scoped KPIs, drill-downs, and ML evaluation | Manager / Leadership / Ops / Admin |
| `PUT /v1/settings/policies`, `GET /v1/audit` | Publish weight/routing policy & inspect audit trail | Ops / Admin / Manager |
| `POST /v1/demo/clock/advance`, `POST /v1/demo/reset` | Demo time simulator and primary demo workspace reset | Demo admin / primary demo admin or manager |

## PostgreSQL and managed sign-in

1. Back up an existing database before an upgrade. Apply SQL migrations to an empty or migration-001-compatible PostgreSQL database. Export a libpq-compatible `MIGRATION_DATABASE_URL` for the schema owner and run `python -m scripts.migrate`. The runner applies numbered files in order, serializes migration execution and records checksums.
2. Provision separate runtime credentials. They need schema usage, `SELECT` on `schema_migrations`, and table privileges for their application functions. Keep migration grants, table ownership, superuser and `BYPASSRLS` outside the runtime accounts. Give the API and worker only necessary privileges. The worker enumerates tenants and sets a tenant context before reading or claiming jobs. The public form resolves an active key before setting its tenant context. Keep public-key lookup and runtime connections private to the application.
3. Export `DEMO_MODE=false`, `DATABASE_URL=postgresql+psycopg://...`, `JWT_ISSUER`, `JWKS_URL`, `JWT_AUDIENCE` and the exact HTTPS `APP_ORIGIN`. Production startup verifies applied migrations and active row security for the runtime role. Use a shared private directory for API and worker evidence, and protect it with host permissions.
4. Provision provider accounts and map each provider subject to the tenant membership's `auth_user_id`. For the Supabase frontend, set `NEXT_PUBLIC_DEMO_MODE=false`, `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` and the workspace UUID in `NEXT_PUBLIC_WORKSPACE_ID`. Configure an asymmetric RS256 or ES256 signing key. The browser keeps its provider session in memory. The API verifies signature, expiry, issuer and audience, and derives role from the current database membership. A provider sign-out revokes the refresh session. Configure a short provider access-token lifetime and account-access procedures for the remaining token lifetime. [Supabase JWTs](https://supabase.com/docs/guides/auth/jwts) · [Supabase sign-out](https://supabase.com/docs/reference/javascript/auth-signout)
5. Start the API, worker and web application. Use `GET /health` for liveness and `GET /ready` for database readiness. Verify sign-in, one document job, one assignment and one consent-aware recommendation before deploying with real records.

For backups, use a protected PostgreSQL custom-format dump plus a copy of the private evidence directory. Rehearse restoration with `pg_restore` into a separate database. Reapply missing migrations, verify tenant counts and evidence checksums, and run the PostgreSQL isolation tests before switching traffic.

## Commercial events and provenance

```mermaid
erDiagram
  TENANT ||--o{ MEMBERSHIP : authorizes
  TENANT ||--o{ LEAD : receives
  ORGANIZATION o|--o{ LEAD : relates
  CONTACT o|--o{ LEAD : represents
  LEAD ||--o{ LEAD_EVIDENCE : retains
  LEAD ||--o| OPPORTUNITY : qualifies
  OPPORTUNITY ||--o{ ASSIGNMENT : owns_over_time
  MEMBERSHIP ||--o{ ASSIGNMENT : accepts
  OPPORTUNITY ||--o{ ACTIVITY : records
  OPPORTUNITY ||--o{ RECOMMENDATION : informs
  MEMBERSHIP ||--o{ NOTIFICATION : receives
  TENANT ||--o{ JOB : schedules
  TENANT ||--o{ AUDIT_LOG : records
```

| Command | Preconditions and persisted effects |
|---|---|
| Qualify lead | Resolve identity and required commercial fields. A canonical inquiry opens a single opportunity. Priority, data confidence and the synthetic demo estimate have separate meanings. Production returns an unavailable estimate until an operational model is validated. |
| Approve assignment | Revalidate the snapshot while holding the routing and capacity locks. Commit one active owner and one first follow-up alert. |
| Log activity | A rep must own the open deal. Only an explicitly confirmed call, meeting or email can advance customer engagement. Reject future dates. Internal tasks and older interactions preserve the latest SLA. |
| Close deal | Current owner, manager or admin supplies `target_stage` and `expected_version`. For won, include `closure_evidence: {kind, reference}`. Allowed kinds are `purchase_order`, `accepted_agreement`, `order_confirmation` and `authorized_attestation`. Persist the evidence and owner at closure in the stage event, end the active assignment and audit the decision. Lost requires a reason. |
| Reopen deal | Manager or admin supplies a reason and expected version. Preserve the previous closure event. Clear the active due date and return the deal to the unassigned queue. |
| Accept recommendation | Recheck current ownership, version, open stage and channel consent. Persist one internal task and audit entry. |

## Failure & Fallback Paths

- **Model artifact missing or unreadable**: `predict_conversion_60d` returns `available: false` cleanly; priority scoring, routing, and deal management keep working uninterrupted.
- **External LLM unavailable or unconfigured**: `assistant.py` and `extraction.py` use deterministic grounded extraction and policy-compliant rules-based recommendations, labeled cleanly in `generation_status`.
- **Unreadable uploaded document**: Marks the extraction job readable=false and routes the lead to `review` with manual entry enabled.
- **Concurrent routing commit**: Enforced by snapshot hash check + optimistic `version` + partial unique DB index `uq_active_assignment_opp` (`ended_at IS NULL`), returning `409 Conflict` with prompt to recalculate.
