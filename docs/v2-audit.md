# PharmaLead AI V2 engineering audit

Baseline is commit `19f6e3a`. On Windows with Python 3.12 and the declared dependencies, the SQLite backend baseline passed 17 tests. The suite already includes rep-specific assistant visibility and competing routing approvals. PostgreSQL behavior requires separate validation.

## Prioritized findings

| Severity | Evidence at baseline | Correction |
|---|---|---|
| Critical | `apps/api/main.py` login issued a token from a membership ID or email. `apps/api/config.py` used a published signing default. | Isolate demo login and signing. Verify production identities with a configured issuer, audience and signing keys, then look up membership. |
| Critical | Demo reset called `drop_all` on the shared engine. | Restrict reset to the seeded demo workspace and restore only its own data in a transaction. |
| High | Recommendation acceptance queried by tenant without checking the acting rep owned the opportunity. | Check active ownership, live consent and recommendation state before creating any task. |
| High | API activity accepted a Boolean that could turn an internal note into a completed interaction. Backdated or future entries could move SLA state. | Enforce interaction kinds, timezone-aware dates and monotonically advancing engagement. |
| High | A free-text or omitted won reason could close a deal. Won metrics used only active assignments after the closure code ended them. | Require authorized confirmation and persist closure evidence and attribution in the event history. |
| High | `db/migrations/001_schema.sql` lacks ORM raw intake fields and excludes the assignment activity kind. The membership read precedes RLS context initialization. | Reconcile the schema with additive migrations and test using a non-owner role. Bind verified request scope across transactions. |
| High | `apps/api/worker.py` selected an available job before updating its lease. Work and SLA processing shared a tick-wide transaction. | Claim atomically, isolate failures and verify recovery and concurrency on each runtime. |
| High | `apps/api/domain/assistant.py` accepted free-form model actions and treated an allowed channel and selected citations as verification. | Validate structured output and preserve server-owned actions, channel policy and deterministic fallback. |
| Medium | `ml/predictor.py` loads the serialized model per call and substitutes invented categories for missing facts. | Cache deployment artifacts and distinguish unavailable inputs. Preserve the separate qualification-time baseline. |
| Medium | `apps/api/domain/analytics.py` aggregates tenant rows in Python and mixes different time bases. | Define cohorts, move large aggregates into indexed SQL and benchmark representative volumes. |
| Medium | `apps/web/src/app/page.tsx` depends on demo profiles for startup. Lead and opportunity mutations use real endpoints. Refresh and signed-in behavior need a browser verification pass. | Retain API-backed workflows. Add production sign-in and verify the hosted UI separately. |

## Original requirement coverage

| JNNCE deliverable | Existing implementation and V2 gap |
|---|---|
| Capture interface | Inquiry, manual entry and CSV use persistent API resources. Direct CRM integrations and image extraction require further work. |
| Enrichment | PDF/text extraction, field review and matching exist. Add labeled duplicate evaluation, provenance review and controls for ambiguous merges. |
| AI qualification | Segment policy, score contributions and evidence coverage exist. Keep these distinct from model probabilities. |
| Assignment | Greedy and CP-SAT comparison and approval persist assignments. Existing SQLite concurrency tests are not evidence for production PostgreSQL. |
| Opportunity management | Stage changes, ownership and activity timeline exist. Verified closure and accurate inactivity clocks are the first integrity changes. |
| GenAI assistant | Scoped CRM summary and next action with optional provider. Fallback remains usable locally. Validate output and check permissions at acceptance. |
| Analytics dashboard | API-backed funnel and workload exist. Historical owner attribution, cohort semantics and SQL scalability need work. |
| Notification module | Persistent assignment and due/overdue/escalation alerts exist. Verify multi-worker behavior. |
| Working prototype | Seeded SQLite workflow and 17 baseline tests. Hosted production compatibility remains a separate release gate. |
| Technical documentation | Existing API, architecture and demo docs plus this audit. Document migrations, identity configuration and measured verification. |
| Public repository | The existing GitHub repository is public. V2 publication and organizer submission are separately authorized actions. Source, setup, dependencies, attribution, API and environment examples exist. A V2 demo recording remains outstanding. |

## Design decisions

Keep document evidence, scoring, routing, prediction and workflow as modules in the existing application. Lead conversion creates a commercial opportunity, while a subsequent authorized stage transition confirms a business outcome. Preserve account-level history and distinct buying decisions. This is consistent with documented lead-conversion and life-sciences engagement workflows. [Salesforce Lead Conversion](https://help.salesforce.com/s/articleView?id=leads_notes.htm&language=en_US&type=5) · [Salesforce Life Sciences](https://www.salesforce.com/in/life-sciences/cloud/customer-engagement/) · [Veeva Vault CRM](https://www.veeva.com/products/crm-suite/crm/)

For dynamic predictions, version the features known at each prediction timestamp. Train from verified outcomes inside mature label windows and reserve held-out time and organizations for evaluation. Calibration and promotion checks require an independent evaluation set. [Google Rules of ML](https://developers.google.com/machine-learning/guides/rules-of-ml/) · [scikit-learn leakage guidance](https://scikit-learn.org/stable/common_pitfalls.html) · [scikit-learn calibration](https://scikit-learn.org/stable/modules/calibration.html)

Commercial contact details may be personal data. Review applicable DPDP provisions against their phased commencement notices, and confirm promotional use and content controls against the relevant Indian industry code and current amendments before launch. [MeitY DPDP framework](https://www.meity.gov.in/DPDP) · [DPDP commencement notification](https://www.meity.gov.in/static/uploads/2025/11/c56ceae6c383460ca69577428d36828b.pdf) · [Department of Pharmaceuticals UCPMP](https://www.pharmaceuticals.gov.in/sites/default/files/UCPMP%202024%20for%20website_0.pdf)

## Implemented and verified in the V2 hardening branch

The locked environment passed 24 tests, including two on PostgreSQL 18. The Next.js production build succeeded. A headless Chrome run submitted a fictional purchase-order reference, restarted the API, reloaded the browser and reopened the closed record with that evidence intact. [Verified close-won screen](demo-close-won.png)

- The demo API only signs in synthetic demo memberships. Production verifies an asymmetric provider token, maps its subject to a workspace membership record, and uses the database role for authorization. The demo reset restores one fixture tenant in a transaction. It preserves unrelated workspaces.
- Staff can record channel-specific consent and a source reference. Current assignment, recommendation state and current consent are checked at recommendation acceptance. Assistant model text can explain a server-selected action, and invalid output falls back to the existing rules.
- Customer activity and business outcomes persist through the workflow APIs. Close-won requires explicit evidence. The stage event preserves the previous and new stage, evidence and representative at closure. Closed deals release capacity, and reopened deals return to the unassigned queue. Automatic single-candidate assignment preserves the parent qualification transaction.
- PostgreSQL migrations use a version ledger and align intake fields, evidence attribution and activity constraints with the ORM. Real PostgreSQL 18 tests used a non-owner login role. They checked isolation across commits, signed identity with a test issuer, recovery of an expired job and two simultaneous approvals for one rep slot.
- Worker claims persist before processing. Each attempt is fenced by attempt number, each job commits independently, and failed job work rolls back to a savepoint.
- Python and Node dependency locks capture the versions used for verification. FastAPI and Starlette were upgraded, and Next.js resolves to the patched PostCSS version. The pinned Python scan and the production npm scan returned zero known advisories during the verification run.
- The synthetic 60-day model now uses a 60-day label embargo between partitions. The latest test cohort contains 152 fictional cases. Average precision was 0.8037 and Brier score was 0.1974, compared with 0.2466 for the prevalence baseline. Validation had 43 cases. Production forecasts are unavailable until a model can be evaluated on verified operational outcomes. The [model card](../ml/artifacts/model_card.json) and [measured evaluation](../ml/artifacts/metrics_report.json) describe the run.

### Measured analytics performance

Windows, Python 3.12, SQLite and an Intel Core i5-10300H. The benchmark uses 10,000 additional synthetic leads, 1,000 assigned open opportunities and 100 representatives. It times 20 in-process HTTP requests after three warm-ups. The improvement primarily comes from reading only the lead columns used by analytics and looking up rep names once.

| Run | p50 | p95 | Errors |
|---|---:|---:|---:|
| Baseline `19f6e3a` | 339.3 ms | 426.0 ms | 0 |
| V2 lead projection | 159.4 ms | 245.5 ms | 0 |

Reproduce the workload with `python -m scripts.benchmark_analytics`. This is a local sample. Hosted DB latency, import throughput, queue saturation and memory under concurrency need separate measurements.

## Remaining V2 release work

| Priority | Work still needed |
|---|---|
| P0 | Verify the configured live identity provider and provider revocation behavior, complete grants and territory permissions across every API, apply upload proxy limits and operational monitoring, and rehearse backups. Local tests use a signed fixture issuer and a disposable PostgreSQL installation. |
| P1 | Add a consent-editing workspace, normalize consent and independent task state, add accepted-order amounts and exact-decimal money, add closure and reopening cohort reporting, and convert remaining large analytics reads to indexed database aggregations. |
| P1 | Implement dynamic opportunity feature snapshots, verified historical dataset extraction, labeled holdout evaluation, a model registry, scheduled eligibility checks, promotion and rollback. Access to authorized, mature operational outcomes is required for real-world calibration claims. |
| P1 | Evaluate duplicates on adjudicated matching and nonmatching pairs, add reversible merges and connectors, and expand the scoped copilot for meeting briefs and approved communication drafts. |
| P2 | Add the remaining performance workload suites and deployment smoke tests, hosted-provider acceptance checks, a broader browser suite and a final judging video. |
