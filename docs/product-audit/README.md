# PharmaLead AI product audit

**1 December 2026 · Commit `274241f` · 68/100 on the requested rubric**

PharmaLead solves a meaningful part of the JNNCE challenge. In a fresh database, a conference registration became a scored oncology inquiry, a repeat spreadsheet row was recognized, and the original laboratory deal at the same hospital stayed independent. A representative received the oncology opportunity, recorded a meeting, advanced a proposal and closed the deal with an evidence reference. A new API process retrieved the closure and the released owner slot. That is an effective hackathon demonstration. The same journey broke when the starting point was a previously unknown hospital using the public website.

**Decision.** Competitive for a live demonstration using fictional data after the intake and consent fixes. Hold real pharmaceutical customer intake. The public homepage signs visitors into a shared demo with a manager role, quick entry records contact permission by default, and the executive analytics response includes identifiable opportunity rows despite its aggregate-only role. No finding establishes that real customer data was exposed. Judging weights, competing entries and human usability results are unknown. The score evaluates readiness and does not predict placement.

| Read next | Contents |
|---|---|
| [Requirements and business fit](requirements.md) | Six modules, 11 deliverables, submission rules, business objectives, innovations, six competitor comparisons and pilot measures |
| [Verification record](verification.md) | Live deployment, UI and personas, ten scenarios, data lifecycle, security, ML, tests and timings |
| [Defects and next steps](decisions.md) | Ranked issues, reproduction evidence, engineering ownership, dependencies, acceptance criteria and demo sequence |

## Where the product earns its place

The best moment for a judge is the assignment decision. Against the **same eight fictional opportunities and the same team**, priority-order assignment covered six. The optimizer covered seven, the manager approved those seven through the browser, and the team received assignment notifications. The remaining case had no eligible match. Showing which customer benefits, which representative takes the case, and why the last case stays open makes the comparison understandable without explaining the solver.

The biggest risk is letting judges choose their own starting point. On a phone-sized browser a new hospital successfully received a tracking code. On the manager screen its segment and territory were empty, approval returned it to review, and the editor offered neither field. On the separate staff quick form, a fictional contact with no recorded permission was saved with both phone and email permission, immediate urgency and a quotation request. This undermines the sales ranking as well as the consent story.

The dashboard has a coherent visual identity. Navy navigation, clear typography and consistent use of teal for actions work on desktop and mobile. The public form is easier to understand than the internal forms. The main design opportunity is to make **the next valid action on a record** obvious. More dashboard cards would do little for the manager who cannot finish qualification or the keyboard user who cannot identify an input.

## Evidence-weighted score

The weights come from the supplied audit brief. Full credit requires a usable, demonstrated result at the intended scope. Partial credit recognizes working local or synthetic behavior. Missing paths, contradictory data, and untested deployment assumptions reduce credit. Scores are evaluator judgments in whole points.

| Category | Awarded | Reason |
|---|---:|---|
| Problem–solution fit | 12/15 | Real evidence-to-owner workflow and overdue detection. A previously unknown hospital stalls. |
| Original requirement coverage | 11/15 | All six modules have implementation. Channel automation, new-account enrichment and operational forecasting remain partial. |
| Functional correctness | 10/15 | Database-backed routing, closure and concurrency passed. Review can contradict conversion and a report drill-down ends early. |
| UI and visual design | 8/10 | Consistent shell, readable cards and responsive overview. Dense lead records and disconnected action flows weaken the presentation. |
| Ease of use and accessibility | 6/10 | Customer receipt and rep home are clear. Unlabelled controls, focus escape and missing recovery fields impede completion. |
| AI/ML quality and usefulness | 6/10 | Constrained assignment and cited recommendations are useful. Prediction learned on synthetic data and stays fixed after qualification. |
| Database integrity and reliability | 6/8 | Restart, closure, leases and last-slot concurrency verified. Qualified status and opportunity existence can diverge. |
| Security and compliance | 3/7 | Backend identity, owner checks and withdrawal tests work. Shared demo exposure, false consent and executive detail prevent real-data use. |
| Performance and scalability | 3/5 | Measured prototype is responsive. Opportunity list takes 79 SQL statements on the small seed. |
| Deployment and maintainability | 3/5 | Public web/API respond, CI and local build work. Worker operation, live managed identity and durable recovery lack hosted proof. |
| **Total** | **68/100** | **Demo potential with specific blockers. Commercial release on hold.** |

## Answers for the team

| Question | Assessment |
|---|---|
| Does it solve the problem and meet every mandatory requirement? | It demonstrates capture, qualification, assignment, assistance and management tracking for supported inputs. End-to-end coverage for new customers is incomplete. Public source is verified. Competition submission and deadline compliance are external to the app. |
| Does every essential feature work? | No. The new-hospital path, truthful permissions, executive data boundary and analytics-to-record navigation have reproduced defects. |
| Are records persistent and facts protected from AI? | Local writes survived a new process. Closure requires an authorized stage transition. The recommendation path can create a planned task. Default intake values can still introduce false facts before AI reads them. |
| Does the prediction adapt and train periodically? | Qualification produces a versioned 60-day estimate in demo mode. A completed meeting and move to proposal left it unchanged. Manual synthetic training ran. Operational training, approval, promotion and rollback are missing. |
| Are forecasts and dashboards trustworthy? | Synthetic ranking exceeded a prevalence baseline. Outcome probabilities have no field validation. Some dashboard totals reconcile, but returning a converted lead to review can break the funnel. Expected value uses estimates, not accounting records. |
| Is it intuitive and does it save work? | Evidence extraction, batching and assignment remove identifiable steps. Staff onboarding, field completion and task management need work. No representative or buyer participated in this evaluation, so adoption, hours saved and conversion uplift are unmeasured. |
| Is the hosted service reliable and secure for real customers? | The public Vercel frontend and Render API responded during the audit. A shared demo profile is visible on entry. Long-running worker health, protected live identity, persistence across a hosted redeploy and recovery remain unverified. |
| Why might a company adopt it? | A commercial operations team could pilot the auditable handoff from conference evidence to one specialist per buying decision, with separate departmental histories and consent-aware suggestions. A pilot needs protected intake, accurate customer permissions and evidence that it shortens first response without reducing match quality. |

## Audit boundary

The original PDF supplied the judging requirements. Periodic retraining, Railway verification, competitor research and the weighted scorecard came from the supplemental audit request. The evaluation used ordinary workflows on disposable local records, a read-only observation of the public experience apart from its automatic demo sign-in, existing defensive tests and source inspection. No hosted customer record was submitted or edited. The detailed reports and screen evidence are the audit deliverables. Remediation estimates are planning judgments.
