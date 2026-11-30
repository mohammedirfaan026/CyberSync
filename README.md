# PharmaLead AI (CyberSync)

User-friendly commercial lead capture, qualification, smart team assignment, follow-up monitoring, and fact-checked sales assistance for Life Sciences and Pharmaceutical teams.

## What It Does

- **Capture from every channel**: Quick manual/mobile form, public hospital inquiry page (`/inquiry`), text/PDF registration extraction (`PyMuPDF`), and bulk CSV spreadsheet import with row-level reconciliation.
- **Keep hospitals and departments clear**: Matches returning institutions using city-blocked fuzzy matching (`RapidFuzz`) and domain checks, merges repeated conference/spreadsheet inquiries without duplicating deals, and preserves separate buying decisions for different departments at the same hospital.
- **Explainable priority & completeness**: Computes segment-specific 0-100 priority scores and field-completeness confidence scores with a clickable point-by-point breakdown (excluding doctor prescribing volume per compliance policy).
- **60-day close likelihood (simulated)**: Offline-trained regularized logistic regression model (`scikit-learn`) evaluated on chronological time splits with unseen organizations, clearly labeled as a synthetic estimate.
- **Smart team assignment (`OR-Tools CP-SAT`)**: Compares standard priority order (greedy) against lexicographic constrained optimization (CP-SAT) across territory, specialization, availability, and open rep capacity, committing single owners atomically.
- **Follow-up alerts & demo time simulator**: Tracks 48-hour follow-up deadlines and 96-hour manager escalations without duplicate alerts, and includes a built-in Demo Time Simulator (`+1 Day`, `+3 Days`, `Reset Demo`) for live walkthroughs.
- **Consent-aware sales assistant**: Summarizes records and recommends next steps with cited evidence lines, automatically switching to an internal verification task when phone/email consent is missing.

## Repository Structure

```text
apps/
  api/          FastAPI modular backend, domain rules, worker, and seed data
  web/          Responsive Next.js 15 + TypeScript + Tailwind CSS web workspace
db/
  migrations/   PostgreSQL + Supabase Row Level Security schema (001_schema.sql)
ml/             Synthetic cohort generator, training/eval script, and saved model artifacts
fixtures/       Sample conference CSVs, registration PDF/TXT, and multi-channel payloads
tests/          Pytest unit, ML evaluation, solver, RBAC/isolation, and end-to-end tests
docs/           Architecture notes, API summary, and 6-minute demo walkthrough
scripts/        Local startup scripts
```

## Quick Start (Local Demo — Zero External Accounts Required)

### 1. Backend API (Port 8000)

```powershell
# From repository root
python -m pip install -r apps/api/requirements.lock.txt

# Optional: regenerate the offline 60-day conversion model and metrics report
python -m ml.train_and_eval

# Start FastAPI (automatically initializes and seeds ./apps/api/pharmalead_demo.db in demo mode)
uvicorn apps.api.main:app --reload --port 8000
```

Optional standalone background worker (in a second terminal):

```powershell
python -m apps.api.worker
```

### 2. Web Prototype (Port 3000)

```powershell
cd apps/web
npm ci
npm run dev
```

Open `http://localhost:3000` for the team workspace (switch between Sales Manager, Operations, Field Reps, Leadership, and Admin using the header menu), or `http://localhost:3000/inquiry` for the standalone public hospital inquiry form.

### One-Command Launch (Windows PowerShell)

```powershell
./scripts/start_local.ps1
```

## Running Tests

```powershell
# Backend unit, ML leakage, OR-Tools solver, SLA, RBAC, and end-to-end tests
python -m pytest -v

# Frontend TypeScript & production build check
cd apps/web
npx tsc --noEmit
npm run build
```

## Environment Variables

See the [workspace redesign guide](docs/ui-workspaces.md) for the manager and company views, customer inquiry tracking, and portal configuration.

Export backend settings to the process environment using `.env.example` as a reference. Next.js reads `apps/web/.env.local`. The isolated SQLite demo works with the defaults. Run the worker alongside the API for asynchronous extraction and scheduled SLA checks.

For PostgreSQL, apply the versioned migrations with `python -m scripts.migrate` using a separate migration account. Configure the API with a restricted Postgres role and a managed identity provider before starting it. The [production setup](docs/architecture.md#postgresql-and-managed-sign-in) lists settings and verification steps. The [V2 audit](docs/v2-audit.md) tracks implemented fixes and the remaining release work.

Run `python -m scripts.benchmark_analytics` to measure the analytics endpoint against disposable synthetic data. To exercise real PostgreSQL, set `CYBERSYNC_TEST_POSTGRES_DSN` to a disposable database whose owner can create a test schema and login role, then run `python -m pytest -q`.

## Dataset & Third-Party Attribution

- **Sample CRM & Hospital Records**: All organizations, doctors, contacts, inquiries, and historical synthetic cohort rows in `fixtures/` and `ml/generator.py` are fictional and synthetically generated for demonstration only.
- **Libraries**: FastAPI, SQLAlchemy, Pydantic, PyJWT, PyMuPDF (`pymupdf`), RapidFuzz, scikit-learn, SciPy, Google OR-Tools CP-SAT, Next.js, React, Tailwind CSS, and Lucide icons.
