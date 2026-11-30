# Verification record

**Environment.** Windows, Intel i5-10300H, Python 3.12, PostgreSQL 18 disposable cluster, file-backed SQLite for demonstration journeys, Next.js production build, headless Chrome. Browser writes went only to the isolated local demo. Findings marked **browser**, **API/DB**, **test**, **source**, or **hosted** describe different levels of evidence. This was a simulated evaluation without user interviews or assistive-technology participants.

## Execution ledger

| Check | Result |
|---|---|
| `python -m pytest -q` with a disposable `CYBERSYNC_TEST_POSTGRES_DSN` | **29 passed, 0 skipped, 10 warnings, 21.36 s.** Both PostgreSQL tests ran, including migrations, scoped identities, tenant RLS, expired leases, and simultaneous last-slot approvals. |
| `npm run build` in `apps/web` | Passed compilation, lint/type checks and static generation. First-load JS 217 kB for the workspace, 115 kB for each inquiry page. |
| Read-only hosted visit | Repository homepage opened dashboard, inquiry and tracking routes. Automatic demo sign-in, notifications, analytics, leads, opportunities and public catalog returned HTTP 200 from the Render service. `/ready` returned ready. |
| Browser exercise | Manager navigation, lead details and field review, public mobile submission and receipt lookup, assignment preview and commit, copilot, deal closure, time advance, notifications drawer, rep home, admin directory and executive overview. Headless widths 1440, 768 and 390 px. |
| Independent DB checks | Checked lead classification, contact consent, opportunities, ended assignments, activities, audit and forecast through normal actions. Reopened the same SQLite DB in a new API process and re-read the recorded win. |
| Dependency advisories | `npm audit --omit=dev` reported zero in the production web dependency set. `pip-audit` processed 55 locked Python entries with no reported advisories in the result. This is a dated package-advisory check. |
| Model evaluation | Ran `ml.train_and_eval.train_and_persist` into a temporary directory. Reproduced the seeded cohort and metrics. The committed model emits sklearn 1.9.0 → runtime 1.9.1 compatibility warnings; offline regeneration succeeded. |
| UI accessibility | axe-core with WCAG A/AA tags through 2.2 on selected screens, plus keyboard test and visual review. Scope excludes full conformance certification, real screen-reader, Safari, Android and iOS device testing. |

## A–J journey outcomes

| Scenario | Result and decisive evidence |
|---|---|
| A. New hospital diagnostic inquiry | **Partial, browser/DB.** An unfamiliar Bengaluru hospital submitted at 390 px and received a private tracking code. “Check status” returned “Under review”. Staff search found one record. The contact existed, the organization, segment and territory were unresolved. “Approve for sales” returned a generic review message. The editor omitted segment and territory. A known conference hospital succeeded in the lifecycle below. |
| B. Repeat or separate demand | **Mixed, API/DB.** Upload of the oncology registration identified the existing Apex institution. The repeat CSV counted one duplicate. The laboratory deal stayed in evaluation and was separate from the oncology opportunity. A separate matching website submission surfaced the conference inquiry as a candidate. After a manager merged it, the customer's receipt incorrectly reported closed while the canonical opportunity remained qualified. Broader false-match rates are unknown. |
| C. Intelligent assignment | **Pass for tested cases, browser/API/DB.** On the original eight-case queue greedy covered six and optimized covered seven. Approval notified the assignees and left one uncovered. Rejection, stale plans, repeated commit, single eligible rep and concurrency are covered by tests. Manual override is present in source; a full live reassignment of an already-owned deal was not demonstrated. |
| D. Missed follow-up | **Pass locally, simulated time.** After advancing three days and one day, the manager queue displayed escalated cases. The suite checks the contacted control, deduplicated escalation and the rule preventing an internal note from renewing customer engagement. No hosted elapsed-time test. |
| E. Successful closure | **Pass for recorded attestation, browser/API/DB.** UI accepted an evidence reference. API test rejects missing evidence. A fresh process returned won, the stored reference, no active owner and no deadline. Test checked rep credit. No external order-system verification. |
| F. Lost opportunity | **Pass for recorded loss, browser/DB.** “Closed (Lost)” plus a reason moved a qualified opportunity to lost. Local grouped counts changed from zero lost to one. Historical outcomes do not currently feed production training. |
| G. Periodic training | **Missing.** Fresh manual synthetic training succeeded. Worker has import/extraction, lease recovery and SLA work. No scheduled eligible-outcome extraction, candidate registration, approval, rollout, active rescore or rollback execution was found. |
| H. Role and tenant boundaries | **Mixed.** Existing defensive tests passed for cross-workspace denial, rep ownership, tenant-scoped transactions and restricted PostgreSQL. Separately, the normal leadership dashboard received 14 identified open opportunity entries in its analytics payload in the test workspace. Same-tenant role boundary fails. Managed production sign-in remains unverified. |
| I. Service failure | **Partial.** With external providers unset, the copilot produced a rule-checked recommendation. Blocking the local demo-profile request displayed a retry control; restoring connectivity and retrying recovered the dashboard. PostgreSQL worker test recovered an expired job lease. Full hosted outage, loss of storage, live provider throttling and disaster recovery were not exercised. |
| J. First-time user | **Mixed, simulated.** A customer used eight required business fields, email agreement, submit and status. Manager preview → approve needs two explicit actions after entering the assignment page. The new-customer workflow failed even for an informed tester. No measured learning curve, satisfaction score or human task-completion time. |

## Database lifecycle and write authority

One disposable run used the real PDF fixture, repeated CSV, manager API, assigned rep API, and a separate process for re-reading the result. Automated intake-to-owner time was 0.206 s for this single local fixture. It excludes human reading and decision time.

| Step | Database observation or test evidence |
|---|---|
| Capture → identity | Upload added a lead and evidence with source spans. Hospital matched Apex. The new department had a distinct buying requirement. Repeat import added evidence of the canonical association. An unspecified clinician specialty stayed unknown. |
| Qualification → conversion | Rules calculated priority/completeness, created an opportunity at qualified stage and stored a versioned qualification-time prediction. Qualification and opportunity creation are distinct concepts even when one transaction performs both. A separate integrity test found a later UI action can desynchronize them. |
| Assignment | Preview had no owner effect until approval. Approved case went to Ananya Rao. Assignment row, activity and notification support the handoff. Concurrent approvals for one remaining slot resulted in one success and one conflict. |
| Meeting → proposal | The owner logged a completed meeting, set a seven-day follow-up and moved to proposal. Activity history included assignment, meeting and stage change. The saved forecast payload was identical before and after these events. |
| Closure → restart | Confirmed purchase-order reference, stage won, assignment end, cleared deadline and an audit entry. After starting another API process, the win and reference persisted. On a separate browser data set the won count rose by one and the open evaluation count fell by one. |
| Accounting | The input amount is estimated opportunity value. Closure reference attests to a business outcome. There is no demonstrated booked order amount reconciliation or revenue-recognition ledger. Keep those concepts separate in the pitch. |
| AI boundary | In a controlled local run, forcing inference to return **1.0** created a qualified, open opportunity with no closure evidence. Ordinary recommendations suggest actions. Human acceptance records a planned task. Authorized people log interactions and attest outcomes. |

## Screen and persona review

![Observed local browser screens across roles and sizes](screens.jpg)

The contact sheet shows the manager overview, lead list, assignment, opportunities, follow-ups, rep home, executive overview, public intake and narrow manager view. Captures were taken from the running production build. At both 390 and 768 px, the mobile menu opened all eleven manager destinations and each destination had **zero horizontal document overflow**. The mobile public form also fit. Individual wide tables can scroll within their containers.

| Screen / persona | Observation | Highest-value refinement |
|---|---|---|
| Authentication and onboarding | Hosted visitor entered directly as Sales Manager. Demo role picker offers ten personas. Hosted identity sign-in exists in a separate configuration and was not exercised with a real account. | Visibly identify fictional demo mode before any personal data entry. Provide a single “Try the hospital inquiry” entry and an authenticated staff entry for real deployments. |
| Manager overview | Six legible metrics, clickable charts and record links. Due-work summary and assignment backlog help allocate work. Six cards can displace the next action on mobile. | Lead with the count and direct action that need attention. Label “Unassigned leads” as “Opportunities needing an owner” to match its denominator. |
| Public capture and tracking | Clear institutional branding, explicit patient-data guidance, readable form, successful submission and separate status result. Phone is mandatory even when permission to call is optional. | Make optional channels optional to provide. Separate service response from promotional permission, and clearly state demo visibility. |
| Staff quick capture, import and onboarding | Quick form is fast, but infers an immediate oncology quotation and preselects both permissions. File, spreadsheet and sample actions share the capture drawer. | Make real capture blank and put all fictional values behind “Fill sample inquiry”. |
| Lead inbox and detail | Search found the new hospital. Priority, completeness, owner and source are visible, with related opportunity and evidence. Ten-column list is dense. Pagination visibly reads “1?10”. | Put organization, next action and owner first. Use persistent accessible field labels and record-specific button names. |
| Duplicate review, profile and qualification | Existing hospital and sibling department are intelligible. Unknown customer has no complete path to establish segment/territory. Source evidence and explanation are valuable. | Give the manager one “Complete required details” action with the missing fields, create/link organization and inline save outcome. |
| Assignment and approval | Workload, specialist availability, baseline comparison and uncovered reason support a real decision. Approval centre splits attention between leads awaiting decisions and ownership gaps. | Place coverage difference and affected accounts before the workload table. Give the unmatched case a specific recovery action. |
| Representative workspace | “My day, Ananya” puts actionable follow-ups and call preparation first. Quick interaction entry is more useful in the field than the executive charts. | A single queue should include the rep's accepted tasks, due dates, completion and next customer interaction. |
| Opportunities and details | The list/detail view shows stage, owner, timeline, evidence and AI suggestions together. Both closure controls persisted actual outcomes. | Reduce invalid next-stage choices. Bring due date and next action above long details on narrow screens. |
| Follow-ups | Displays owner, deadline, status and a record-opening action. The fresh empty view gives little direction. Saved AI tasks use activity deadlines; this queue reads opportunity deadlines. | Make accepted tasks discoverable and completable. Keep the independent customer-response clock. |
| Notifications | Assignment and SLA notifications support the rep handoff. Drawer supports Escape. Keyboard focus remained behind the open drawer. | Move focus into the modal, contain Tab and Shift-Tab, and restore the trigger on close. |
| Copilot | Grounding and consent rationale are visible. “Rule-checked response” distinguishes fallback. Five questions map to two backend intents; some nuance is client-side boilerplate. | Phrase prompts around distinct supported tasks and show the source behind each material claim. Remove absolutes about fact checking. |
| Reports / business development | Source, territory, workload and illustrative pipeline help identify opportunities. Multi-currency results are calculated in the backend; the first bucket is the headline in the UI. Product performance and sales-cycle distributions are limited. | Show currency explicitly for all buckets. Fix the missing record action; give executives aggregate reporting only. |
| Company directory and settings / administrator | Role-specific directory, products, rep capacity, weights and audit history exist. Tenant catalog publication and role limits have tests. Model metrics are shown inside commercial reports. | Place model health and controls in an admin area when a model lifecycle exists. Keep workflow-policy edits auditable. |
| Model administration | No independent screen for approval/promotion/rollback or periodic training. | Add only with an operational model and mature eligible data. Keep a clear “qualification-time estimate” label meanwhile. |

**Accessibility evidence.** On the manager dashboard, axe reported eight prohibited ARIA attribute instances and four contrast instances, including chart labels on generic elements and rep initials. On lead review it found four unlabelled inputs and two unnamed selects. The tested public form returned zero automated findings. Keyboard Tab escaped the notification drawer on the first press after opening. There is no full WCAG pass. [W3C modal dialog guidance](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/) · [W3C labels and instructions](https://www.w3.org/WAI/WCAG22/Understanding/labels-or-instructions.html)

## ML and generative assistance

A 60-day binary target marks a win within the window. Unresolved immature cases are excluded. The generator, feature allowlist, purged chronological windows, disjoint organizations and training-only preprocessing reduce leakage. Predictors exclude eventual stage, outcome and current owner. Unknown categories are handled; missing required inputs or unavailable model return an unavailable estimate. Source does not justify real-world calibration, stable thresholds across territories or a reliable drift estimate.

| Fresh synthetic run | Result |
|---|---|
| Sample and split | 4,200 generated, 549 immature, 918 train, 43 validation, 152 test after exclusions. Seed 20261130. Threshold 0.4. |
| Ranking and classification | Average precision 0.8037 vs baseline 0.5592, ROC-AUC 0.7601 vs 0.5, precision 0.6696, recall 0.8824, F1 0.7614. AP is the reported precision–recall summary. |
| Probability quality | Brier 0.1974 vs 0.2466, log loss 0.5765 vs 0.6863. Mean prediction 0.5468 vs observed 0.5592. The middle calibration bin predicted 0.542 vs observed 0.633 on 30 cases. |
| Prioritization | 15 wins in the model's top 16 test cases, lift 1.68 against prevalence. Small sample drawn from the generator's own assumptions. No comparison yet against a domain expert or the configurable priority rules on real cases. |
| Cost | Full generation/training/report run 0.85 s. Reported training phase 0.138 s. Inference p50 4.25 ms, p95 4.62 ms over 40 measured predictions. |
| Operational behavior | Qualification estimate persisted once. Proposal and meeting did not update it. Non-demo tenants receive an unavailable estimate by design. Manual generation writes files; no verified operational promotion took place. |

For a pilot, first establish historical consent to use the data, label maturity, immutable prediction-time features, cold-start behavior and a simple rule/prevalence baseline. Evaluate ranking, calibration, sample size and stability by segment. Only then schedule eligible-dataset checks and candidate training, with duplicate-job prevention, signed/versioned artifacts, human approval, rollback and monitored rescoring. New intake should perform inference independently of retraining.

The assistant scopes data retrieval and checks channel, action and evidence identifiers on provider output. A valid citation identifier cannot prove the sentence is supported by that source. Existing tests cover visibility, structured provider behavior and consent withdrawal. Live OpenRouter/Gemini generation, claim-by-claim factuality, approved-content review and broader prompt-injection robustness remain unverified. No automated outbound contact was observed. Buyer data sent to an external model would require the organization's approved handling terms.

## Non-functional and deployment evidence

| Local workload | Measurement and interpretation |
|---|---|
| Browser first usable dashboard | 490 ms from local navigation to first metric in one new Chrome page with both servers already running. No hosted cold-start distribution. |
| Small seeded API, one request each | Analytics 16.3 ms / 8 SQL statements / 13.3 kB. Opportunities 31.7 ms / 79 statements / 23.0 kB. Ten-lead page 23.4 ms / 35 statements / 27.6 kB. Counts include request authentication. |
| Larger analytics benchmark | 10,000 extra leads, 1,000 open assignments, 100 extra reps. Three warm-ups, 20 measured in-process SQLite requests. p50 207.5 ms, p95 274.5 ms, zero errors. |
| Concurrent analytics | After a 100-row intake on the small fixture, 20 reads with four concurrent clients all returned 200. p50 55.2 ms, p95 74.4 ms. End process RSS 255.9 MiB and 0.344 process CPU seconds during these reads. RSS is a snapshot, not peak or incremental use. |
| Import, assignment, worker | 100 fictional CSV rows entered review in 0.321 s, about 312 rows/s for this input. Eight-case plan preview 64.2 ms. One queued job and two seeded tenant sweeps completed in a 24.3 ms tick. |

The large test measures one endpoint and excludes the network. Reporting currently reads tenant collections into Python and returns full drill lists. Opportunities serialize individually before the unassigned filter. Prioritize grouped queries, SQL-side filtering and pagination before projecting these measurements to 100 concurrent reps or a large PostgreSQL deployment. Historical-activity growth, extended soak tests and hosted p95 remain unmeasured.

**Access and privacy.** Production config requires PostgreSQL and HTTPS JWKS/issuer. Membership and tenant context are enforced on the server; provider-signed test JWT, expiry/issuer/audience configuration and transaction-local RLS were exercised with a restricted PostgreSQL role and fixture signing keys. This demonstrates tenant isolation on tested paths. Ownership within a tenant is an application responsibility. Frontend hiding did not prevent the executive analytics disclosure. Demo membership switching is intentional and incompatible with real contact intake in that workspace. Evidence uploads have type/size checks and private storage references. Rate limiting at the public edge, retention, deletion, audit immutability under runtime grants, third-party processing terms, backups and approved promotional content require independent validation. The product receives commercial inquiries, not patient records; its UI reminder cannot enforce that boundary.

**Persistence and operations.** Verified form receipts store a digest and return limited status. The API uses version checks for important decisions, transactional writes and worker leases. User-facing notifications have deduplication evidence. Local process restart preserved a confirmed win. Hosted disk survival, backup restore, concurrent edits across every resource, worker health monitoring and resilience to a full service restart remain unverified.

| Deployment component | What was established |
|---|---|
| Public frontend/backend | GitHub homepage points to [Vercel](https://web-six-rosy-93.vercel.app). Browser loaded data from the [Render readiness endpoint's service](https://pharmalead-api.onrender.com/ready) over HTTPS. Successful cross-origin browser requests demonstrate the configured origin worked at the time. |
| Railway | CLI available; workspace returned “No linked project found.” No tracked Railway service configuration or verified Railway URL. No infrastructure configuration was changed. |
| Storage and migrations | Render blueprint specifies demo mode. Code confines demo mode to SQLite. Docker image starts Uvicorn and contains the demo model; blueprint declares no persistent disk, PostgreSQL migration step or worker. Real PostgreSQL migrations applied and re-applied locally. |
| Worker, monitoring and ML | Separate executable worker exists. `/ready` runs a DB query; it cannot attest to worker heartbeat, model correctness or backups. Background job, lease recovery and sweeps verified locally. No hosted worker service, unattended training, production artifact version or hosted logs validated. |
| Identity and secrets | Demo role selection visibly worked. Supabase identity configuration and restricted production path exist. Real provider sign-in, revocation, effective runtime grants and production environment values were not inspected. No keys were needed or disclosed for this audit. |

**Maintainability.** SQL migrations, locks, domain modules, typed frontend and CI provide a repeatable base. Typed shared API response contracts would have caught the analytics identifier mismatch. Browser coverage of ordinary data entry is more valuable now than additional seeded happy-path tests. The prior walkthrough's navigation names diverge from the actual UI. A new team member should validate the revised walkthrough on a fresh build.
