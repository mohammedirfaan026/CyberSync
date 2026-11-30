"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  Inbox,
  PhoneCall,
  Sparkles,
  Users,
} from "lucide-react";
import { apiFetch, ApiClientError } from "@/lib/api";
import {
  formatCurrency,
  formatShortDate,
  LEAD_STATUS_LABELS,
  ROLE_LABELS,
  SLA_LABELS,
  STAGE_LABELS,
  TERRITORY_LABELS,
} from "@/lib/labels";
import { AnalyticsOverview, LeadItem, OpportunityItem, TeamRep, UserSession } from "@/lib/types";
import { NavDestination } from "./AppShell";
import { CopilotPanel } from "./CopilotPanel";
import { Button } from "./ui/Button";
import { Drawer } from "./ui/Drawer";
import { PageHeader } from "./ui/PageHeader";
import { EmptyState, ErrorState, LoadingSkeleton } from "./ui/StateViews";
import { StatusChip, ChipTone } from "./ui/StatusChip";

interface Props {
  token: string;
  user: UserSession;
  onNavigate: (tab: NavDestination) => void;
  onOpenOpportunity: (oppId: string) => void;
  onOpenLead: (leadId: string) => void;
  onDataChanged: () => void;
}

function slaMeta(sla: string): { label: string; tone: ChipTone } {
  return SLA_LABELS[sla] || { label: sla.replace(/_/g, " "), tone: "muted" };
}

function isUrgentSla(sla: string): boolean {
  return sla === "overdue" || sla === "escalated" || sla === "stalled";
}

function priorityTone(score: number): { label: string; tone: ChipTone } {
  if (score >= 70) return { label: "High priority", tone: "teal" };
  if (score >= 45) return { label: "Medium priority", tone: "warn" };
  return { label: "Standard", tone: "muted" };
}

export function HomeTodayView({
  token,
  user,
  onNavigate,
  onOpenOpportunity,
  onOpenLead,
  onDataChanged,
}: Props) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [opportunities, setOpportunities] = useState<OpportunityItem[]>([]);
  const [leads, setLeads] = useState<LeadItem[]>([]);
  const [reps, setReps] = useState<TeamRep[]>([]);
  const [analytics, setAnalytics] = useState<AnalyticsOverview | null>(null);

  // Field rep 1-2 tap quick interaction drawer
  const [quickOpp, setQuickOpp] = useState<OpportunityItem | null>(null);
  const [quickKind, setQuickKind] = useState<"call" | "email" | "meeting" | "note">("call");
  const [quickNote, setQuickNote] = useState("");
  const [quickNextDays, setQuickNextDays] = useState("2");
  const [quickBusy, setQuickBusy] = useState(false);
  const [quickError, setQuickError] = useState<string | null>(null);
  const [quickSuccess, setQuickSuccess] = useState<string | null>(null);
  const [showBriefingCopilot, setShowBriefingCopilot] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (user.role === "leadership") {
        const overviewRes = await apiFetch<AnalyticsOverview>("/v1/analytics/overview", { token });
        setAnalytics(overviewRes);
        setOpportunities([]);
        setLeads([]);
        setReps([]);
      } else {
        const requests: [
          Promise<{ items: OpportunityItem[] }>,
          Promise<{ items: LeadItem[] }>,
          Promise<{ reps: TeamRep[] }> | null,
        ] = [
          apiFetch<{ items: OpportunityItem[] }>("/v1/opportunities", { token }),
          apiFetch<{ items: LeadItem[] }>("/v1/leads", { token }),
          user.role === "rep" ? null : apiFetch<{ reps: TeamRep[] }>("/v1/team", { token }),
        ];
        const [oppsRes, leadsRes, teamRes] = await Promise.all([
          requests[0],
          requests[1],
          requests[2] ?? Promise.resolve({ reps: [] }),
        ]);
        setOpportunities(oppsRes.items);
        setLeads(leadsRes.items);
        setReps(teamRes.reps);
        setAnalytics(null);
      }
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not load your daily workspace.");
    } finally {
      setLoading(false);
    }
  }, [token, user.role]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const openOpps = useMemo(
    () => opportunities.filter((o) => !["won", "lost"].includes(o.stage)),
    [opportunities]
  );

  const sortedRepOpps = useMemo(() => {
    const rank = (o: OpportunityItem) => {
      if (isUrgentSla(o.sla_status)) return 0;
      if (o.sla_status === "due") return 1;
      return 2;
    };
    return [...openOpps].sort((a, b) => {
      const diff = rank(a) - rank(b);
      if (diff !== 0) return diff;
      return b.priority_score - a.priority_score;
    });
  }, [openOpps]);

  const topPriorityDeal = sortedRepOpps[0] ?? null;

  const openQuickLog = (opp: OpportunityItem) => {
    setQuickOpp(opp);
    setQuickKind("call");
    setQuickNote("");
    setQuickNextDays("2");
    setQuickError(null);
  };

  const submitQuickLog = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickOpp) return;
    setQuickBusy(true);
    setQuickError(null);
    const defaultNotes: Record<string, string> = {
      call: `Completed follow-up call with ${quickOpp.contact_name || quickOpp.organization_name}.`,
      email: `Sent requested product details to ${quickOpp.contact_name || quickOpp.organization_name}.`,
      meeting: `Completed on-site or virtual review with ${quickOpp.department || quickOpp.organization_name}.`,
      note: `Updated follow-up progress for ${quickOpp.organization_name}.`,
    };
    try {
      await apiFetch(`/v1/opportunities/${quickOpp.id}/activities`, {
        method: "POST",
        token,
        body: {
          kind: quickKind,
          completed: true,
          note: quickNote.trim() || defaultNotes[quickKind],
          next_followup_days: Number(quickNextDays || 2),
          expected_due_version: quickOpp.due_version,
        },
      });
      setQuickSuccess(`Interaction saved for ${quickOpp.organization_name}. Follow-up updated.`);
      setQuickOpp(null);
      await loadData();
      onDataChanged();
    } catch (err) {
      setQuickError(err instanceof ApiClientError ? err.message : "Could not save interaction.");
    } finally {
      setQuickBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <PageHeader title="Today" subtitle="Preparing your daily priorities..." />
        <LoadingSkeleton label="Loading your active work..." />
      </div>
    );
  }

  if (error) {
    return (
      <div className="space-y-4">
        <PageHeader title="Today" subtitle="Daily priorities and follow-ups" />
        <ErrorState message={error} onRetry={loadData} />
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // 1. LEADERSHIP BRIEF
  // ---------------------------------------------------------------------------
  if (user.role === "leadership" && analytics) {
    const primaryCurrency = analytics.estimated_pipeline_by_currency[0];
    return (
      <div className="space-y-6">
        <PageHeader
          title="Executive brief"
          subtitle={`Signed in as ${user.full_name} (${ROLE_LABELS[user.role]}). High-level pipeline health and commercial coverage.`}
          actions={
            <Button variant="primary" onClick={() => onNavigate("insights")}>
              Open full Insights
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          }
        />

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-[#E4E7EC] bg-white p-5">
            <div className="text-xs font-medium text-[#475569]">Expected pipeline value</div>
            <div className="mt-2 font-display text-2xl font-semibold text-[#0E1B2A]">
              {primaryCurrency ? formatCurrency(primaryCurrency.illustrative_expected_value, primaryCurrency.currency) : "No priced deals"}
            </div>
            <p className="mt-1.5 text-xs text-[#475569]">
              Simulated demo estimate across {primaryCurrency?.included_count ?? 0} scored opportunities.
            </p>
          </div>

          <div className="rounded-xl border border-[#E4E7EC] bg-white p-5">
            <div className="text-xs font-medium text-[#475569]">Open opportunities</div>
            <div className="mt-2 font-display text-2xl font-semibold text-[#0E1B2A]">
              {analytics.pipeline_health.open_opportunities}
            </div>
            <p className="mt-1.5 text-xs text-[#475569]">
              {analytics.pipeline_health.uncovered_opportunities} awaiting team assignment.
            </p>
          </div>

          <div className="rounded-xl border border-[#E4E7EC] bg-white p-5">
            <div className="text-xs font-medium text-[#475569]">Overdue follow-ups</div>
            <div className="mt-2 font-display text-2xl font-semibold text-[#991B1B]">
              {analytics.pipeline_health.stalled_opportunities}
            </div>
            <p className="mt-1.5 text-xs text-[#475569]">
              {analytics.pipeline_health.due_soon_opportunities} due soon across field territories.
            </p>
          </div>

          <div className="rounded-xl border border-[#E4E7EC] bg-white p-5">
            <div className="text-xs font-medium text-[#475569]">Duplicates prevented</div>
            <div className="mt-2 font-display text-2xl font-semibold text-[#0B5B53]">
              {analytics.funnel.repeat_duplicates}
            </div>
            <p className="mt-1.5 text-xs text-[#475569]">
              Merged automatically from {analytics.funnel.raw_submissions} total submissions.
            </p>
          </div>
        </div>

        <section className="rounded-xl border border-[#E4E7EC] bg-white p-6">
          <h2 className="font-display text-base font-semibold text-[#0E1B2A]">What needs leadership visibility today</h2>
          <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="rounded-lg border border-[#E4E7EC] bg-[#FAF9F6] p-4">
              <div className="text-sm font-semibold text-[#0E1B2A]">Team workload balance</div>
              <p className="mt-1 text-xs text-[#475569]">
                Review how active accounts are distributed across territories and specialists.
              </p>
              <div className="mt-3 space-y-2">
                {analytics.rep_workloads.map((rep) => (
                  <div key={rep.rep_membership_id} className="flex items-center justify-between text-xs">
                    <span className="font-medium text-[#0E1B2A]">{rep.full_name}</span>
                    <span className="text-[#475569]">
                      {rep.active_assignments}/{rep.capacity} active ({rep.workload_pct}%)
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex flex-col justify-between rounded-lg border border-[#E4E7EC] bg-[#FAF9F6] p-4">
              <div>
                <div className="text-sm font-semibold text-[#0E1B2A]">Drill into detailed records</div>
                <p className="mt-1 text-xs text-[#475569]">
                  Leadership view shows territory trends, lead source conversion, and drill-down summaries without exposing sensitive rep notes.
                </p>
              </div>
              <div className="mt-4">
                <Button variant="secondary" onClick={() => onNavigate("insights")}>
                  View Insights & drill-downs
                </Button>
              </div>
            </div>
          </div>
        </section>
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // 2. FIELD REPRESENTATIVE "MY DAY" (Mobile-first)
  // ---------------------------------------------------------------------------
  if (user.role === "rep") {
    const overdueOpps = sortedRepOpps.filter((o) => isUrgentSla(o.sla_status));
    const dueSoonOpps = sortedRepOpps.filter((o) => o.sla_status === "due");
    const scheduledOpps = sortedRepOpps.filter(
      (o) => !isUrgentSla(o.sla_status) && o.sla_status !== "due"
    );

    return (
      <div className="space-y-6">
        <PageHeader
          title={`My day, ${user.full_name.split(" ")[0]}`}
          subtitle="Your assigned hospital and lab follow-ups, ordered by what needs attention first."
          actions={
            <Button variant="secondary" size="sm" onClick={() => onNavigate("leads")}>
              Add field note / lead
            </Button>
          }
        />

        {quickSuccess && (
          <div className="flex items-center justify-between rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] px-4 py-3 text-sm text-[#065F46]">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{quickSuccess}</span>
            </div>
            <button
              type="button"
              onClick={() => setQuickSuccess(null)}
              className="text-xs font-medium underline"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Quick 3-number day summary */}
        <div className="grid grid-cols-3 gap-3">
          <div className="rounded-xl border border-[#E4E7EC] bg-white p-3.5 sm:p-4">
            <div className="text-xs font-medium text-[#475569]">Overdue</div>
            <div className={`mt-1 font-display text-xl font-semibold ${overdueOpps.length > 0 ? "text-[#991B1B]" : "text-[#0E1B2A]"}`}>
              {overdueOpps.length}
            </div>
          </div>
          <div className="rounded-xl border border-[#E4E7EC] bg-white p-3.5 sm:p-4">
            <div className="text-xs font-medium text-[#475569]">Due soon</div>
            <div className="mt-1 font-display text-xl font-semibold text-[#92400E]">{dueSoonOpps.length}</div>
          </div>
          <div className="rounded-xl border border-[#E4E7EC] bg-white p-3.5 sm:p-4">
            <div className="text-xs font-medium text-[#475569]">Active accounts</div>
            <div className="mt-1 font-display text-xl font-semibold text-[#0B5B53]">{sortedRepOpps.length}</div>
          </div>
        </div>

        {/* AI Call Briefing Card */}
        {topPriorityDeal && (
          <section className="rounded-xl border border-[#BFE3DC] bg-[#EAF4F2]/60 p-4 sm:p-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1">
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0B5B53]">
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                  AI call briefing
                </div>
                <h2 className="font-display text-base font-semibold text-[#0E1B2A]">
                  Prepare me for today’s most important conversation
                </h2>
                <p className="text-sm text-[#475569]">
                  {topPriorityDeal.organization_name}
                  {topPriorityDeal.department ? ` (${topPriorityDeal.department})` : ""} · {topPriorityDeal.product}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant={showBriefingCopilot ? "secondary" : "primary"}
                  size="sm"
                  onClick={() => setShowBriefingCopilot((prev) => !prev)}
                >
                  {showBriefingCopilot ? "Hide briefing" : "Prepare briefing"}
                </Button>
                <Button variant="secondary" size="sm" onClick={() => onOpenOpportunity(topPriorityDeal.id)}>
                  Open record
                </Button>
              </div>
            </div>
            {showBriefingCopilot && (
              <div className="mt-4">
                <CopilotPanel
                  token={token}
                  opportunity={topPriorityDeal}
                  canAcceptTask
                  compact
                  onTaskAccepted={loadData}
                />
              </div>
            )}
          </section>
        )}

        {/* Actionable Opportunity Cards */}
        {sortedRepOpps.length === 0 ? (
          <EmptyState
            title="You are caught up for today"
            description="No active opportunities are waiting on your queue right now. Check leads you submitted or wait for your manager to assign a new account."
            actionLabel="View my leads"
            onAction={() => onNavigate("leads")}
          />
        ) : (
          <div className="space-y-3">
            <h2 className="font-display text-base font-semibold text-[#0E1B2A]">
              Actionable follow-ups ({sortedRepOpps.length})
            </h2>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {sortedRepOpps.map((opp) => {
                const prio = priorityTone(opp.priority_score);
                const sla = slaMeta(opp.sla_status);
                const stageLabel = STAGE_LABELS[opp.stage] || opp.stage;
                const hasUrgentAction = isUrgentSla(opp.sla_status) || opp.sla_status === "due";
                const recommendedNext = hasUrgentAction
                  ? `Follow up with ${opp.contact_name || "the department contact"} today to keep ${stageLabel.toLowerCase()} moving.`
                  : `Confirm timeline for ${opp.product} before next scheduled touchpoint.`;

                return (
                  <article
                    key={opp.id}
                    className="flex flex-col justify-between rounded-xl border border-[#E4E7EC] bg-white p-4 shadow-[0_1px_2px_rgba(14,27,42,0.03)]"
                  >
                    <div>
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <h3 className="font-display text-base font-semibold text-[#0E1B2A]">
                            {opp.organization_name}
                          </h3>
                          <p className="text-xs text-[#475569]">
                            {opp.department || "General department"} · {opp.product}
                          </p>
                        </div>
                        <StatusChip label={prio.label} tone={prio.tone} />
                      </div>

                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        <StatusChip label={sla.label} tone={sla.tone} />
                        <span className="inline-flex items-center gap-1 text-xs text-[#475569]">
                          <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
                          Due {formatShortDate(opp.followup_due_at)}
                        </span>
                      </div>

                      <p className="mt-3 rounded-lg bg-[#FAF9F6] px-3 py-2 text-xs text-[#0E1B2A]">
                        <span className="font-semibold">Next step:</span> {recommendedNext}
                      </p>
                    </div>

                    <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[#F2F4F3] pt-3">
                      <Button variant="primary" size="sm" onClick={() => openQuickLog(opp)}>
                        <PhoneCall className="h-3.5 w-3.5" aria-hidden="true" />
                        Log interaction
                      </Button>
                      <Button variant="secondary" size="sm" onClick={() => onOpenOpportunity(opp.id)}>
                        View details
                      </Button>
                    </div>
                  </article>
                );
              })}
            </div>
            {scheduledOpps.length > 0 && overdueOpps.length === 0 && dueSoonOpps.length === 0 && (
              <p className="text-xs text-[#475569]">
                All {scheduledOpps.length} active accounts are currently on schedule.
              </p>
            )}
          </div>
        )}

        {/* 1-2 Tap Quick Log Interaction Drawer */}
        <Drawer
          open={Boolean(quickOpp)}
          onClose={() => setQuickOpp(null)}
          title={quickOpp ? `Log interaction · ${quickOpp.organization_name}` : "Log interaction"}
          subtitle={quickOpp ? `${quickOpp.department || "General"} · ${quickOpp.product}` : undefined}
        >
          {quickOpp && (
            <form onSubmit={submitQuickLog} className="space-y-4">
              {quickError && <ErrorState message={quickError} />}

              <div>
                <label className="block text-xs font-semibold text-[#0E1B2A]">How did you connect?</label>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  {(
                    [
                      { id: "call", label: "Phone call" },
                      { id: "email", label: "Email" },
                      { id: "meeting", label: "Hospital visit / meeting" },
                      { id: "note", label: "Internal note" },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setQuickKind(item.id)}
                      className={`min-h-[44px] rounded-lg border px-3 text-left text-xs font-medium transition-colors ${
                        quickKind === item.id
                          ? "border-[#0D7A6F] bg-[#EAF4F2] text-[#0B5B53]"
                          : "border-[#CBD5E1] bg-white text-[#475569] hover:bg-[#F2F4F3]"
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label htmlFor="quick-log-note" className="block text-xs font-semibold text-[#0E1B2A]">
                  What happened? (optional for quick log)
                </label>
                <textarea
                  id="quick-log-note"
                  rows={3}
                  value={quickNote}
                  onChange={(e) => setQuickNote(e.target.value)}
                  placeholder={`Example: Spoke with ${quickOpp.contact_name || "the buyer"} about evaluation timeline.`}
                  className="mt-1.5 w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-[#0E1B2A] placeholder:text-[#64748B]"
                />
              </div>

              <div>
                <label htmlFor="quick-next-days" className="block text-xs font-semibold text-[#0E1B2A]">
                  Schedule next follow-up
                </label>
                <select
                  id="quick-next-days"
                  value={quickNextDays}
                  onChange={(e) => setQuickNextDays(e.target.value)}
                  className="mt-1.5 min-h-[44px] w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm text-[#0E1B2A]"
                >
                  <option value="1">Tomorrow (1 day)</option>
                  <option value="2">In 2 days</option>
                  <option value="3">In 3 days</option>
                  <option value="7">Next week (7 days)</option>
                </select>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <Button type="button" variant="secondary" onClick={() => setQuickOpp(null)}>
                  Cancel
                </Button>
                <Button type="submit" variant="primary" loading={quickBusy}>
                  Save interaction
                </Button>
              </div>
            </form>
          )}
        </Drawer>
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // 3. MANAGER / OPERATIONS / ADMIN COMMAND CENTER
  // ---------------------------------------------------------------------------
  const unassignedOpps = openOpps.filter((o) => !o.owner);
  const overdueOpps = openOpps.filter((o) => isUrgentSla(o.sla_status));
  const reviewLeads = leads.filter((l) => l.status === "review" || l.status === "ready");
  const unavailableOrFullReps = reps.filter((r) => r.availability !== "available" || r.free_slots === 0);

  return (
    <div className="space-y-6">
      {/* Hero Welcome Banner inspired by modern CRM */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-[#2563EB] via-[#4F46E5] to-[#7C3AED] p-6 text-white shadow-[0_4px_20px_rgba(79,70,229,0.25)] sm:p-8">
        <div className="relative z-10 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2 text-indigo-100 text-xs font-semibold uppercase tracking-wider">
              <span>{user.tenant_name}</span>
              <span>·</span>
              <span>Commercial Operations</span>
            </div>
            <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
              Good {new Date().getHours() < 12 ? "morning" : new Date().getHours() < 17 ? "afternoon" : "evening"}, {user.full_name.split(" ")[0]} 👋
            </h1>
            <p className="mt-1 text-sm text-indigo-100 max-w-xl">
              {user.role === "operations"
                ? "Here is your operations overview: intake reconciliation, hospital matches, and policy enforcement."
                : "Here is your sales and commercial overview for today. Prioritize urgent hospital requests and team assignments."}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            {(user.role === "manager" || user.role === "admin" || user.role === "operations") && (
              <Button
                variant="secondary"
                size="md"
                onClick={() => onNavigate("leads")}
                className="bg-white/10 text-white border-white/20 hover:bg-white/20 backdrop-blur-sm shadow-none"
              >
                + Add Lead
              </Button>
            )}
            <Button
              variant="secondary"
              size="md"
              onClick={() => onNavigate("insights")}
              className="bg-white text-[#4F46E5] hover:bg-indigo-50 border-transparent font-semibold shadow-md"
            >
              View Reports
            </Button>
          </div>
        </div>
        {/* Subtle decorative circles */}
        <div className="absolute -right-8 -top-8 h-48 w-48 rounded-full bg-white/10 blur-2xl pointer-events-none"></div>
        <div className="absolute right-32 -bottom-10 h-32 w-32 rounded-full bg-indigo-400/20 blur-xl pointer-events-none"></div>
      </div>

      {/* Urgent decision strip - 4 Modern KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <button
          type="button"
          onClick={() => onNavigate("assignments")}
          className="group relative overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white p-5 text-left transition-all hover:shadow-[0_4px_16px_rgba(79,70,229,0.08)] hover:border-[#C7D2FE]"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#64748B]">Active Leads / Uncovered</span>
            <div className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[#EEF2FF] text-[#4F46E5]">
              <Users className="h-5 w-5" aria-hidden="true" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="font-display text-3xl font-extrabold tracking-tight text-[#0F172A]">{unassignedOpps.length}</span>
            <span className="text-xs font-semibold text-[#059669]">
              {unassignedOpps.length > 0 ? "Awaiting rep" : "All staffed"}
            </span>
          </div>
          <p className="mt-1 text-xs text-[#64748B]">
            {unassignedOpps.length > 0 ? "Constrained matching needed" : "Every active deal has an assigned owner"}
          </p>
          <div className="absolute bottom-0 left-0 right-0 h-1 bg-gradient-to-r from-[#4F46E5] to-[#7C3AED] opacity-0 group-hover:opacity-100 transition-opacity"></div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate("leads")}
          className="group relative overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white p-5 text-left transition-all hover:shadow-[0_4px_16px_rgba(245,158,11,0.08)] hover:border-[#FDE68A]"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#64748B]">New / Review Inquiries</span>
            <div className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[#FFFBEB] text-[#D97706]">
              <Inbox className="h-5 w-5" aria-hidden="true" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="font-display text-3xl font-extrabold tracking-tight text-[#0F172A]">{reviewLeads.length}</span>
            <span className="text-xs font-semibold text-[#D97706]">Inbound</span>
          </div>
          <p className="mt-1 text-xs text-[#64748B]">Hospital registrations & inquiries awaiting qualification</p>
          <div className="absolute bottom-0 left-0 right-0 h-1 bg-gradient-to-r from-[#F59E0B] to-[#FBBF24] opacity-0 group-hover:opacity-100 transition-opacity"></div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate("opportunities")}
          className="group relative overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white p-5 text-left transition-all hover:shadow-[0_4px_16px_rgba(239,68,68,0.08)] hover:border-[#FECACA]"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#64748B]">SLA Overdue / Due</span>
            <div className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[#FEF2F2] text-[#DC2626]">
              <AlertTriangle className="h-5 w-5" aria-hidden="true" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className={`font-display text-3xl font-extrabold tracking-tight ${overdueOpps.length > 0 ? "text-[#DC2626]" : "text-[#0F172A]"}`}>
              {overdueOpps.length}
            </span>
            <span className={`text-xs font-semibold ${overdueOpps.length > 0 ? "text-[#DC2626]" : "text-[#059669]"}`}>
              {overdueOpps.length > 0 ? "Attention required" : "On schedule"}
            </span>
          </div>
          <p className="mt-1 text-xs text-[#64748B]">48h SLA / 96h escalation threshold tracker</p>
          <div className="absolute bottom-0 left-0 right-0 h-1 bg-gradient-to-r from-[#EF4444] to-[#F87171] opacity-0 group-hover:opacity-100 transition-opacity"></div>
        </button>

        <div className="group relative overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white p-5 transition-all">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#64748B]">Active Reps / Availability</span>
            <div className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[#ECFDF5] text-[#059669]">
              <ClipboardCheck className="h-5 w-5" aria-hidden="true" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="font-display text-3xl font-extrabold tracking-tight text-[#0F172A]">
              {reps.filter((r) => r.availability === "available").length}
            </span>
            <span className="text-xs font-semibold text-[#64748B]">of {reps.length} active</span>
          </div>
          <p className="mt-1 text-xs text-[#64748B]">{unavailableOrFullReps.length} reps full or out of office</p>
          <div className="absolute bottom-0 left-0 right-0 h-1 bg-gradient-to-r from-[#10B981] to-[#34D399] opacity-100"></div>
        </div>
      </div>

      {/* Main 2-column manager focus */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Urgent Decisions Queue */}
        <section className="space-y-4 lg:col-span-7">
          <div className="rounded-xl border border-[#E4E7EC] bg-white p-5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-base font-semibold text-[#0E1B2A]">Needs attention now</h2>
                <p className="text-xs text-[#475569]">Unassigned inquiries, overdue deals, and leads ready for sales.</p>
              </div>
              {unassignedOpps.length > 0 && (
                <Button variant="subtle" size="sm" onClick={() => onNavigate("assignments")}>
                  Compare options
                </Button>
              )}
            </div>

            {unassignedOpps.length === 0 && overdueOpps.length === 0 && reviewLeads.length === 0 ? (
              <div className="mt-4">
                <EmptyState
                  title="All urgent decisions cleared"
                  description="Every open opportunity has an owner, no follow-ups are overdue, and no inquiries are stuck in review."
                  actionLabel="Open Insights"
                  onAction={() => onNavigate("insights")}
                />
              </div>
            ) : (
              <div className="mt-4 space-y-2.5">
                {unassignedOpps.map((opp) => (
                  <div
                    key={opp.id}
                    className="flex flex-col gap-3 rounded-lg border border-[#F5D08A] bg-[#FEF6E7]/45 p-3.5 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-[#0E1B2A]">{opp.organization_name}</span>
                        <StatusChip label="Needs owner" tone="warn" />
                      </div>
                      <p className="mt-0.5 text-xs text-[#475569]">
                        {opp.department || "General"} · {opp.product} · Priority {opp.priority_score}
                        {opp.amount ? ` · ${formatCurrency(opp.amount, opp.currency)}` : ""}
                      </p>
                    </div>
                    <Button variant="primary" size="sm" onClick={() => onNavigate("assignments")}>
                      Assign owner
                    </Button>
                  </div>
                ))}

                {overdueOpps.map((opp) => {
                  const sla = slaMeta(opp.sla_status);
                  return (
                    <div
                      key={opp.id}
                      className="flex flex-col gap-3 rounded-lg border border-[#FECACA] bg-[#FEF2F2]/50 p-3.5 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-[#0E1B2A]">{opp.organization_name}</span>
                          <StatusChip label={sla.label} tone="risk" />
                        </div>
                        <p className="mt-0.5 text-xs text-[#475569]">
                          Owner: {opp.owner?.rep_name || "Unassigned"} · Due {formatShortDate(opp.followup_due_at)}
                        </p>
                      </div>
                      <Button variant="secondary" size="sm" onClick={() => onOpenOpportunity(opp.id)}>
                        Inspect deal
                      </Button>
                    </div>
                  );
                })}

                {reviewLeads.slice(0, 4).map((lead) => {
                  const statusMeta = LEAD_STATUS_LABELS[lead.status] || { label: lead.status, tone: "warn" as ChipTone };
                  return (
                    <div
                      key={lead.id}
                      className="flex flex-col gap-3 rounded-lg border border-[#E4E7EC] bg-[#FAF9F6] p-3.5 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-[#0E1B2A]">
                            {lead.organization_name || lead.raw_organization_name || "Unnamed inquiry"}
                          </span>
                          <StatusChip label={statusMeta.label} tone={statusMeta.tone} />
                        </div>
                        <p className="mt-0.5 text-xs text-[#475569]">
                          {lead.department || "Department needed"} · {lead.product || "Product needed"}
                        </p>
                      </div>
                      <Button variant="secondary" size="sm" onClick={() => onOpenLead(lead.id)}>
                        Review lead
                      </Button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* Team Workload Overview */}
        <section className="lg:col-span-5">
          <div className="rounded-xl border border-[#E4E7EC] bg-white p-5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-base font-semibold text-[#0E1B2A]">Team capacity</h2>
                <p className="text-xs text-[#475569]">Active accounts compared with maximum weekly load.</p>
              </div>
              <Button variant="ghost" size="sm" onClick={() => onNavigate("assignments")}>
                Manage
              </Button>
            </div>

            {reps.length === 0 ? (
              <p className="mt-4 text-sm text-[#475569]">No field representatives found for this team.</p>
            ) : (
              <div className="mt-4 space-y-4">
                {reps.map((rep) => {
                  const pct = rep.capacity > 0 ? Math.min(100, Math.round((rep.active_assignments / rep.capacity) * 100)) : 100;
                  const unavailable = rep.availability !== "available";
                  const full = rep.free_slots === 0;
                  return (
                    <div key={rep.membership_id} className="space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-sm font-semibold text-[#0E1B2A]">{rep.full_name}</div>
                          <div className="text-xs text-[#475569]">
                            {rep.territory_set.map((t) => TERRITORY_LABELS[t] || t).join(", ")} · {rep.skills.join(", ")}
                          </div>
                        </div>
                        {unavailable ? (
                          <StatusChip label="Out of office" tone="risk" />
                        ) : full ? (
                          <StatusChip label="At capacity" tone="warn" />
                        ) : (
                          <StatusChip label={`${rep.free_slots} open`} tone="ok" />
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        <div className="h-2 flex-1 overflow-hidden rounded-full bg-[#F2F4F3]">
                          <div
                            className={`h-full rounded-full ${
                              unavailable ? "bg-[#991B1B]" : pct >= 85 ? "bg-[#92400E]" : "bg-[#0D7A6F]"
                            }`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        <span className="w-16 text-right text-xs font-medium text-[#475569]">
                          {rep.active_assignments}/{rep.capacity}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
