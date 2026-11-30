"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Building2,
  CalendarClock,
  CheckCircle2,
  FileText,
  History,
  Lightbulb,
  PhoneCall,
  Search,
  Sparkles,
  UserCheck,
} from "lucide-react";
import { apiFetch, ApiClientError } from "@/lib/api";
import {
  formatCurrency,
  formatDateTime,
  formatKey,
  formatShortDate,
  SLA_LABELS,
  SOURCE_LABELS,
  STAGE_LABELS,
  TERRITORY_LABELS,
} from "@/lib/labels";
import { OpportunityItem } from "@/lib/types";
import { NavDestination } from "./AppShell";
import { CopilotPanel } from "./CopilotPanel";
import { Button } from "./ui/Button";
import { Drawer } from "./ui/Drawer";
import { PageHeader } from "./ui/PageHeader";
import {
  ConsentBlockedBanner,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  NoPermissionState,
} from "./ui/StateViews";
import { ChipTone, StatusChip } from "./ui/StatusChip";

interface Props {
  token: string;
  role: string;
  selectedOppId: string | null;
  onSelectOpp: (oppId: string | null) => void;
  onOpenLead: (leadId: string) => void;
  onNavigate: (tab: NavDestination) => void;
  onDataChanged: () => void;
}

type OppTab = "overview" | "activity" | "evidence" | "ai" | "history";

function slaTone(sla: string): ChipTone {
  if (sla === "overdue" || sla === "escalated" || sla === "stalled") return "risk";
  if (sla === "due" || sla === "due_soon") return "warn";
  if (sla === "closed") return "muted";
  return "ok";
}

function stageTone(stage: string): ChipTone {
  if (stage === "won") return "ok";
  if (stage === "lost") return "muted";
  if (stage === "proposal" || stage === "negotiation") return "teal";
  return "warn";
}

export function OpportunitiesView({
  token,
  role,
  selectedOppId,
  onSelectOpp,
  onOpenLead,
  onNavigate,
  onDataChanged,
}: Props) {
  const [items, setItems] = useState<OpportunityItem[]>([]);
  const [detail, setDetail] = useState<OpportunityItem | null>(null);
  const [tab, setTab] = useState<OppTab>("overview");
  const [filter, setFilter] = useState<"all" | "open" | "overdue" | "unassigned" | "closed">("open");
  const [query, setQuery] = useState("");
  const [loadingList, setLoadingList] = useState(true);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Activity logging form state
  const [logKind, setLogKind] = useState<"call" | "email" | "meeting" | "note">("call");
  const [logNote, setLogNote] = useState("");
  const [interactionCompleted, setInteractionCompleted] = useState(false);
  const [nextDays, setNextDays] = useState("2");
  const [pendingStage, setPendingStage] = useState("");
  const [stageReason, setStageReason] = useState("");
  const [closureKind, setClosureKind] = useState("purchase_order");
  const [quickDrawerOpen, setQuickDrawerOpen] = useState(false);

  // Evidence expandable drawer
  const [evidenceDrawerOpen, setEvidenceDrawerOpen] = useState(false);

  const loadList = useCallback(async () => {
    if (role === "leadership") {
      setLoadingList(false);
      return;
    }
    setLoadingList(true);
    setError(null);
    try {
      const res = await apiFetch<{ items: OpportunityItem[] }>("/v1/opportunities", { token });
      setItems(res.items);
      if (res.items.length > 0 && (!selectedOppId || !res.items.some((o) => o.id === selectedOppId))) {
        onSelectOpp(res.items[0].id);
      }
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not load opportunities.");
    } finally {
      setLoadingList(false);
    }
  }, [token, role, selectedOppId, onSelectOpp]);

  const loadDetail = useCallback(
    async (id: string) => {
      if (role === "leadership") return;
      setLoadingDetail(true);
      try {
        const res = await apiFetch<OpportunityItem>(`/v1/opportunities/${id}`, { token });
        setDetail(res);
      } catch (err) {
        setError(err instanceof ApiClientError ? err.message : "Could not load opportunity workspace.");
      } finally {
        setLoadingDetail(false);
      }
    },
    [token, role]
  );

  useEffect(() => {
    loadList();
  }, [loadList]);

  useEffect(() => {
    if (selectedOppId && role !== "leadership") {
      loadDetail(selectedOppId);
    } else {
      setDetail(null);
    }
  }, [selectedOppId, role, loadDetail]);

  const filtered = useMemo(() => {
    return items.filter((o) => {
      const closed = o.stage === "won" || o.stage === "lost";
      if (filter === "open" && closed) return false;
      if (filter === "closed" && !closed) return false;
      if (filter === "unassigned" && (closed || Boolean(o.owner))) return false;
      if (filter === "overdue" && (closed || !["overdue", "escalated", "stalled"].includes(o.sla_status))) return false;
      if (query.trim()) {
        const q = query.toLowerCase();
        const hay = `${o.organization_name} ${o.department || ""} ${o.product} ${o.contact_name || ""} ${o.owner?.rep_name || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [items, filter, query]);

  const handleLogActivity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || !logNote.trim()) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    const completed = logKind !== "note" && interactionCompleted;
    try {
      await apiFetch(`/v1/opportunities/${detail.id}/activities`, {
        method: "POST",
        token,
        body: {
          kind: logKind,
          is_completed_interaction: completed,
          note: logNote.trim(),
          next_followup_days: completed ? Number(nextDays || 2) : undefined,
        },
      });
      setLogNote("");
      setInteractionCompleted(false);
      setQuickDrawerOpen(false);
      setNotice(completed ? "Customer interaction saved and follow-up scheduled." : "Activity saved.");
      await Promise.all([loadList(), loadDetail(detail.id)]);
      onDataChanged();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not save interaction.");
    } finally {
      setBusy(false);
    }
  };

  const handleStageChange = async (newStage: string) => {
    if (!detail || newStage === detail.stage) return;
    const closing = newStage === "won" || newStage === "lost";
    const reopening = detail.stage === "won" || detail.stage === "lost";
    if ((closing || reopening) && pendingStage !== newStage) {
      setPendingStage(newStage);
      setStageReason("");
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/v1/opportunities/${detail.id}/transition`, {
        method: "POST",
        token,
        body: {
          target_stage: newStage,
          expected_version: detail.version,
          close_reason: newStage === "lost" ? stageReason.trim() : undefined,
          reopen_reason: reopening ? stageReason.trim() : undefined,
          closure_evidence: newStage === "won" ? { kind: closureKind, reference: stageReason.trim() } : undefined,
        },
      });
      setNotice(`Stage updated to ${STAGE_LABELS[newStage] || formatKey(newStage)}.`);
      setPendingStage("");
      setStageReason("");
      await Promise.all([loadList(), loadDetail(detail.id)]);
      onDataChanged();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not update opportunity stage.");
    } finally {
      setBusy(false);
    }
  };

  if (role === "leadership") {
    return (
      <div className="space-y-4">
        <PageHeader title="Opportunities" subtitle="Active hospital and laboratory deals" />
        <NoPermissionState
          roleLabel="Leadership"
          explanation="Executive accounts review aggregate pipeline health and territory drill-downs rather than individual field opportunity records."
          actionLabel="Open Insights"
          onAction={() => onNavigate("insights")}
        />
      </div>
    );
  }

  const emailAllowed = Boolean(detail?.contact_consent?.email);
  const isClosed = detail?.stage === "won" || detail?.stage === "lost";
  const phoneAllowed = Boolean(detail?.contact_consent?.phone);
  const consentMissing = detail ? !emailAllowed && !phoneAllowed : false;
  const canAcceptAiTask = role === "rep" || role === "manager" || role === "admin" || role === "operations";

  const nextActionText = detail
    ? !detail.owner
      ? "Assign a specialist owner so follow-up begins on schedule."
      : ["overdue", "escalated", "stalled"].includes(detail.sla_status)
        ? `Follow up today with ${detail.contact_name || detail.department || detail.organization_name} to recover overdue timeline.`
        : consentMissing
          ? "Prepare internal briefing only. Confirm contact permission before phone or email outreach."
          : `Advance ${detail.product} from ${STAGE_LABELS[detail.stage] || detail.stage} with a scheduled check-in.`
    : "";

  return (
    <div className="space-y-5">
      <PageHeader
        title="Opportunities"
        subtitle="Track active hospital and laboratory deals, verify source notes, log conversations, and prepare next steps."
        actions={
          detail && !["won", "lost"].includes(detail.stage) ? (
            <Button variant="primary" onClick={() => setQuickDrawerOpen(true)}>
              <PhoneCall className="h-4 w-4" aria-hidden="true" />
              Log interaction
            </Button>
          ) : undefined
        }
      />

      {error && <ErrorState message={error} onRetry={loadList} />}
      {notice && (
        <div className="flex items-center justify-between rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] px-4 py-3 text-sm text-[#065F46]">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{notice}</span>
          </div>
          <button type="button" onClick={() => setNotice(null)} className="text-xs font-medium underline">
            Dismiss
          </button>
        </div>
      )}

      {/* Search & filter bar */}
      <div className="flex flex-col gap-3 rounded-xl border border-[#E4E7EC] bg-white p-3.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#475569]" aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search hospital, department, owner, or product..."
            className="min-h-[40px] w-full rounded-lg border border-[#CBD5E1] bg-[#FAF9F6] pr-3 pl-9 text-sm text-[#0E1B2A] placeholder:text-[#64748B]"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { id: "open", label: "Active" },
              { id: "overdue", label: "Overdue" },
              { id: "unassigned", label: "Needs owner" },
              { id: "closed", label: "Closed" },
              { id: "all", label: "All" },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              className={`min-h-[36px] rounded-lg border px-3 text-xs font-medium transition-colors ${
                filter === f.id
                  ? "border-[#0D7A6F] bg-[#EAF4F2] text-[#0B5B53]"
                  : "border-[#E4E7EC] bg-white text-[#475569] hover:bg-[#F2F4F3]"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {loadingList ? (
        <LoadingSkeleton label="Loading opportunities..." />
      ) : filtered.length === 0 ? (
        <EmptyState
          title="No opportunities in this filter"
          description="Approve a ready lead or switch filters to review active or closed opportunities."
          actionLabel="View Leads"
          onAction={() => onNavigate("leads")}
        />
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Deal List */}
          <div className="space-y-2.5 lg:col-span-4">
            {filtered.map((opp) => {
              const active = detail?.id === opp.id;
              return (
                <button
                  key={opp.id}
                  type="button"
                  onClick={() => onSelectOpp(opp.id)}
                  className={`w-full rounded-xl border p-4 text-left transition-colors ${
                    active
                      ? "border-[#0D7A6F] bg-[#EAF4F2]/40 shadow-[0_1px_2px_rgba(13,122,111,0.08)]"
                      : "border-[#E4E7EC] bg-white hover:border-[#CBD5E1]"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-display text-sm font-semibold text-[#0E1B2A]">{opp.organization_name}</div>
                      <div className="mt-0.5 text-xs text-[#475569]">
                        {opp.department || "General"} · {opp.product}
                      </div>
                    </div>
                    <StatusChip label={STAGE_LABELS[opp.stage] || opp.stage} tone={stageTone(opp.stage)} />
                  </div>
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[#475569]">
                    <span>{opp.owner ? opp.owner.rep_name : ["won", "lost"].includes(opp.stage) ? "Assignment ended" : "Unassigned"}</span>
                    <StatusChip
                      label={(SLA_LABELS[opp.sla_status] || { label: formatKey(opp.sla_status) }).label}
                      tone={(SLA_LABELS[opp.sla_status] || { tone: slaTone(opp.sla_status) }).tone}
                    />
                  </div>
                </button>
              );
            })}
          </div>

          {/* Clean Opportunity Workspace */}
          <div className="lg:col-span-8">
            {loadingDetail || !detail ? (
              <LoadingSkeleton label="Loading deal workspace..." />
            ) : (
              <div className="space-y-5 rounded-xl border border-[#E4E7EC] bg-white p-5 sm:p-6">
                {/* Record Header */}
                <div className="space-y-3 border-b border-[#F2F4F3] pb-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusChip label={STAGE_LABELS[detail.stage] || detail.stage} tone={stageTone(detail.stage)} />
                    <StatusChip
                      label={(SLA_LABELS[detail.sla_status] || { label: formatKey(detail.sla_status) }).label}
                      tone={(SLA_LABELS[detail.sla_status] || { tone: slaTone(detail.sla_status) }).tone}
                    />
                    {!isClosed && (detail.owner ? (
                      <StatusChip label={`Owner: ${detail.owner.rep_name}`} tone="teal" />
                    ) : (
                      <StatusChip label="Needs owner" tone="warn" />
                    ))}
                  </div>

                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div>
                      <h2 className="font-display text-xl font-semibold text-[#0E1B2A]">{detail.organization_name}</h2>
                      <p className="mt-1 text-sm text-[#475569]">
                        {detail.department || "General department"} · {detail.product} ·{" "}
                        {TERRITORY_LABELS[detail.territory] || detail.territory}
                      </p>
                    </div>
                    {!isClosed && <div className="flex flex-wrap items-center gap-2">
                      {!detail.owner && role !== "rep" && (
                        <Button variant="primary" size="sm" onClick={() => onNavigate("assignments")}>
                          Assign team member
                        </Button>
                      )}
                      <Button variant="secondary" size="sm" onClick={() => setQuickDrawerOpen(true)}>
                        <PhoneCall className="h-3.5 w-3.5" aria-hidden="true" />
                        Log interaction
                      </Button>
                    </div>}
                  </div>

                  {/* Next Action Strip */}
                  {!isClosed && <div className="rounded-lg border border-[#BFE3DC] bg-[#EAF4F2]/55 px-3.5 py-2.5 text-xs text-[#0E1B2A]">
                    <span className="font-semibold text-[#0B5B53]">Next action:</span> {nextActionText}
                  </div>}
                </div>

                {/* Workspace Section Tabs */}
                <div className="flex flex-wrap gap-1 border-b border-[#E4E7EC]">
                  {(
                    [
                      { id: "overview", label: "Overview" },
                      { id: "activity", label: `Activity (${detail.timeline?.length ?? 0})` },
                      { id: "evidence", label: `Evidence (${detail.evidence?.length ?? 0})` },
                      { id: "ai", label: "AI recommendations" },
                      { id: "history", label: "History" },
                    ] as const
                  ).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setTab(t.id)}
                      className={`border-b-2 px-3 py-2 text-sm font-medium transition-colors ${
                        tab === t.id
                          ? "border-[#0D7A6F] text-[#0B5B53]"
                          : "border-transparent text-[#475569] hover:text-[#0E1B2A]"
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>

                {/* TAB 1: OVERVIEW */}
                {tab === "overview" && (
                  <div className="space-y-5">
                    {!isClosed && consentMissing && (
                      <ConsentBlockedBanner reason="Direct phone and email permissions are missing for this buyer. Keep notes internal until consent is updated." />
                    )}

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                      <div className="rounded-lg border border-[#E4E7EC] bg-[#FAF9F6] p-3.5">
                        <div className="text-xs text-[#475569]">{isClosed ? "Pre-close estimate" : "Deal potential"}</div>
                        <div className="mt-1 font-display text-lg font-semibold text-[#0E1B2A]">
                          {detail.amount ? formatCurrency(detail.amount, detail.currency) : "Not yet priced"}
                        </div>
                        {!isClosed && detail.prediction?.available && detail.prediction.probability !== null && (
                          <p className="mt-1 text-[11px] text-[#475569]">
                            Estimated likelihood ({detail.prediction.synthetic_label}):{" "}
                            {Math.round(detail.prediction.probability * 100)}%
                          </p>
                        )}
                      </div>

                      <div className="rounded-lg border border-[#E4E7EC] bg-[#FAF9F6] p-3.5">
                        <div className="text-xs text-[#475569]">Key contact</div>
                        <div className="mt-1 text-sm font-semibold text-[#0E1B2A]">
                          {detail.contact_name || "Contact needed"}
                        </div>
                        <p className="mt-1 text-[11px] text-[#475569]">
                          Email: {emailAllowed ? "Permitted" : "Restricted"} · Phone:{" "}
                          {phoneAllowed ? "Permitted" : "Restricted"}
                        </p>
                      </div>

                      <div className="rounded-lg border border-[#E4E7EC] bg-[#FAF9F6] p-3.5">
                        <div className="text-xs text-[#475569]">{isClosed ? "Closed on" : "Next follow-up"}</div>
                        <div className="mt-1 text-sm font-semibold text-[#0E1B2A]">
                          {formatShortDate(isClosed ? detail.closed_at : detail.followup_due_at)}
                        </div>
                        <p className="mt-1 text-[11px] text-[#475569]">
                          Last contact: {detail.last_engaged_at ? formatShortDate(detail.last_engaged_at) : "None logged yet"}
                        </p>
                      </div>
                    </div>
                    {detail.closure_evidence && (
                      <div className="rounded-lg border border-[#E4E7EC] px-4 py-3 text-sm">
                        <span className="font-semibold">{formatKey(detail.closure_evidence.kind)}</span>
                        <p className="mt-1 text-[#475569]">{detail.closure_evidence.reference}</p>
                      </div>
                    )}

                    {/* Why this is important */}
                    <section className="rounded-xl border border-[#E4E7EC] bg-[#FAF9F6] p-4">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-sm font-semibold text-[#0E1B2A]">
                          <Lightbulb className="h-4 w-4 text-[#0D7A6F]" aria-hidden="true" />
                          Why this opportunity matters
                        </div>
                        <span className="text-xs font-semibold text-[#0B5B53]">Priority {detail.priority_score} / 100</span>
                      </div>
                      <p className="mt-2 text-sm text-[#475569]">
                        {detail.department || "Hospital"} team requested{" "}
                        <span className="font-medium text-[#0E1B2A]">{detail.product}</span> ({detail.therapy_area})
                        {detail.lead_source ? ` via ${SOURCE_LABELS[detail.lead_source] || formatKey(detail.lead_source)}` : ""}.
                      </p>
                    </section>

                    {detail.other_department_opportunities && detail.other_department_opportunities.length > 0 && (
                      <section className="rounded-xl border border-[#BFE3DC] bg-[#EAF4F2]/45 p-4 text-xs text-[#0B5B53]">
                        <div className="flex items-center gap-1.5 font-semibold">
                          <Building2 className="h-4 w-4" aria-hidden="true" />
                          Other active departments at {detail.organization_name}
                        </div>
                        <ul className="mt-2 space-y-1">
                          {detail.other_department_opportunities.map((sib) => (
                            <li key={sib.id}>
                              {sib.department || "Department"} · {sib.product} ({STAGE_LABELS[sib.stage] || sib.stage})
                            </li>
                          ))}
                        </ul>
                      </section>
                    )}

                    {/* Stage Selector */}
                    <div className="flex flex-col gap-3 rounded-xl border border-[#E4E7EC] p-4 sm:flex-row sm:items-center sm:justify-between">
                      <div>
                        <div className="text-xs font-semibold text-[#0E1B2A]">Move deal stage</div>
                        <p className="text-xs text-[#475569]">Updates pipeline stage safely with audit history.</p>
                      </div>
                      <select
                        aria-label="Opportunity stage"
                        value={pendingStage || detail.stage}
                        disabled={busy}
                        onChange={(e) => {
                          if (e.target.value === detail.stage) setPendingStage("");
                          else handleStageChange(e.target.value);
                        }}
                        className="min-h-[42px] rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm font-medium text-[#0E1B2A]"
                      >
                        {Object.entries(STAGE_LABELS).map(([k, v]) => (
                          <option key={k} value={k}>
                            {v}
                          </option>
                        ))}
                      </select>
                    </div>
                    {pendingStage && pendingStage !== detail.stage && (
                      <form className="space-y-3 rounded-xl border border-[#E4E7EC] p-4" onSubmit={(event) => {
                        event.preventDefault();
                        void handleStageChange(pendingStage);
                      }}>
                        {pendingStage === "won" && (
                          <label className="block text-sm">Confirmation type
                            <select className="ml-2 rounded border p-2" value={closureKind} onChange={(event) => setClosureKind(event.target.value)}>
                              <option value="purchase_order">Purchase order</option>
                              <option value="accepted_agreement">Accepted agreement</option>
                              <option value="order_confirmation">Order confirmation</option>
                              <option value="authorized_attestation">Authorized attestation</option>
                            </select>
                          </label>
                        )}
                        <label className="block text-sm">{pendingStage === "won" ? "Evidence reference or attestation" : "Reason"}
                          <input className="mt-1 block w-full rounded border p-2" value={stageReason} onChange={(event) => setStageReason(event.target.value)} required minLength={3} maxLength={240} />
                        </label>
                        <Button type="submit" disabled={busy || stageReason.trim().length < 3}>Confirm {STAGE_LABELS[pendingStage]}</Button>
                        <Button type="button" variant="secondary" onClick={() => setPendingStage("")}>Cancel</Button>
                      </form>
                    )}
                  </div>
                )}

                {/* TAB 2: ACTIVITY & QUICK LOGGER */}
                {tab === "activity" && (
                  <div className="space-y-5">
                    {!isClosed && <form onSubmit={handleLogActivity} className="rounded-xl border border-[#E4E7EC] bg-[#FAF9F6] p-4 space-y-3">
                      <div className="text-sm font-semibold text-[#0E1B2A]">Log an interaction</div>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                        {(
                          [
                            { id: "call", label: "Phone call" },
                            { id: "email", label: "Email" },
                            { id: "meeting", label: "Visit / Meeting" },
                            { id: "note", label: "Note" },
                          ] as const
                        ).map((k) => (
                          <button
                            key={k.id}
                            type="button"
                            onClick={() => setLogKind(k.id)}
                            className={`min-h-[40px] rounded-lg border px-2 text-xs font-medium ${
                              logKind === k.id
                                ? "border-[#0D7A6F] bg-[#EAF4F2] text-[#0B5B53]"
                                : "border-[#CBD5E1] bg-white text-[#475569]"
                            }`}
                          >
                            {k.label}
                          </button>
                        ))}
                      </div>
                      <textarea
                        rows={2}
                        required
                        minLength={2}
                        maxLength={2000}
                        value={logNote}
                        onChange={(e) => setLogNote(e.target.value)}
                        placeholder="Summarize the conversation or agreed next step..."
                        className="w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-sm"
                      />
                      {logKind !== "note" && (
                        <label className="flex items-center gap-2 text-sm">
                          <input type="checkbox" checked={interactionCompleted} onChange={(event) => setInteractionCompleted(event.target.checked)} />
                          Customer interaction completed
                        </label>
                      )}
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                        <label className="flex items-center gap-2 text-xs text-[#475569]">
                          <span>Next follow-up:</span>
                          <select
                            disabled={!interactionCompleted || logKind === "note"}
                            value={nextDays}
                            onChange={(e) => setNextDays(e.target.value)}
                            className="min-h-[38px] rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-xs text-[#0E1B2A]"
                          >
                            <option value="1">In 1 day</option>
                            <option value="2">In 2 days</option>
                            <option value="3">In 3 days</option>
                            <option value="7">In 7 days</option>
                          </select>
                        </label>
                        <Button type="submit" variant="primary" size="sm" loading={busy}>
                          Save interaction
                        </Button>
                      </div>
                    </form>}

                    {detail.timeline && detail.timeline.length > 0 ? (
                      <ol className="space-y-3">
                        {detail.timeline.map((ev) => (
                          <li key={ev.id} className="rounded-xl border border-[#E4E7EC] bg-white p-3.5">
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="font-semibold text-[#0E1B2A]">{formatKey(ev.kind)}</span>
                              <span className="text-[#475569]">{formatDateTime(ev.occurred_at)}</span>
                            </div>
                            <p className="mt-1 text-sm text-[#475569]">{ev.note}</p>
                            {ev.next_due_at && (
                              <p className="mt-1 inline-flex items-center gap-1 text-xs text-[#0B5B53]">
                                <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
                                Next due: {formatShortDate(ev.next_due_at)}
                              </p>
                            )}
                          </li>
                        ))}
                      </ol>
                    ) : (
                      <EmptyState
                        title="No interactions logged yet"
                        description="Record a phone call, visit, or email above to start tracking follow-up progress."
                      />
                    )}
                  </div>
                )}

                {/* TAB 3: EVIDENCE WITH EXPANDABLE DRAWER */}
                {tab === "evidence" && (
                  <div className="space-y-4">
                    <div className="flex flex-col gap-2 rounded-xl border border-[#E4E7EC] bg-[#FAF9F6] p-4 sm:flex-row sm:items-center sm:justify-between">
                      <div>
                        <div className="text-sm font-semibold text-[#0E1B2A]">Verified source evidence</div>
                        <p className="text-xs text-[#475569]">
                          Inspect the original inquiry snippets supporting this deal without leaving the workspace.
                        </p>
                      </div>
                      <Button variant="secondary" size="sm" onClick={() => setEvidenceDrawerOpen(true)}>
                        <FileText className="h-4 w-4" aria-hidden="true" />
                        Open full evidence drawer
                      </Button>
                    </div>

                    {detail.evidence && detail.evidence.length > 0 ? (
                      <div className="space-y-2.5">
                        {detail.evidence.map((ev) => (
                          <div key={ev.id} className="rounded-lg border border-[#E4E7EC] p-3.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-semibold text-[#0E1B2A]">
                                {formatKey(ev.field_name)}
                              </span>
                              <StatusChip
                                label={formatKey(ev.verification_state)}
                                tone={ev.verification_state === "verified" ? "ok" : "teal"}
                                hideIcon
                              />
                            </div>
                            <p className="mt-1 text-sm text-[#475569]">{ev.observed_text}</p>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <EmptyState
                        title="No captured snippets on file"
                        description="Details were entered manually without separate extracted snippets."
                      />
                    )}
                  </div>
                )}

                {/* TAB 4: EMBEDDED AI COPILOT */}
                {tab === "ai" && (isClosed ? <p className="text-sm text-[#475569]">This opportunity is closed.</p> : (
                  <div className="space-y-3">
                    <div className="flex items-center gap-2 text-xs text-[#475569]">
                      <Sparkles className="h-4 w-4 text-[#0D7A6F]" aria-hidden="true" />
                      <span>AI recommendations always check buyer consent and verified source notes first.</span>
                    </div>
                    <CopilotPanel
                      token={token}
                      opportunity={detail}
                      canAcceptTask={canAcceptAiTask}
                      onTaskAccepted={() => loadDetail(detail.id)}
                    />
                  </div>
                ))}

                {/* TAB 5: HISTORY & ORIGIN */}
                {tab === "history" && (
                  <div className="space-y-4">
                    <div className="rounded-xl border border-[#E4E7EC] bg-[#FAF9F6] p-4 space-y-2">
                      <div className="flex items-center gap-2 text-sm font-semibold text-[#0E1B2A]">
                        <UserCheck className="h-4 w-4 text-[#0D7A6F]" aria-hidden="true" />
                        Ownership & assignment record
                      </div>
                      {detail.owner ? (
                        <p className="text-sm text-[#475569]">
                          Assigned to <span className="font-semibold text-[#0E1B2A]">{detail.owner.rep_name}</span> on{" "}
                          {formatDateTime(detail.owner.started_at)} (Match fit {detail.owner.match_score}/100 ·{" "}
                          {detail.owner.decision_mode === "optimized"
                            ? "Best recommended plan"
                            : "Standard assignment"}
                          ).
                        </p>
                      ) : (
                        <p className="text-sm text-[#475569]">{isClosed ? "No active assignment." : "No team member assigned yet."}</p>
                      )}
                    </div>

                    <div className="flex items-center justify-between rounded-xl border border-[#E4E7EC] p-4">
                      <div className="flex items-center gap-2.5">
                        <History className="h-4 w-4 text-[#475569]" aria-hidden="true" />
                        <div>
                          <div className="text-sm font-semibold text-[#0E1B2A]">Originating inquiry record</div>
                          <div className="text-xs text-[#475569]">Opened {formatDateTime(detail.opened_at)}</div>
                        </div>
                      </div>
                      <Button variant="secondary" size="sm" onClick={() => onOpenLead(detail.originating_lead_id)}>
                        View lead record
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Quick Log Interaction Slide-Over Drawer */}
      <Drawer
        open={quickDrawerOpen}
        onClose={() => setQuickDrawerOpen(false)}
        title={detail ? `Log interaction · ${detail.organization_name}` : "Log interaction"}
        subtitle={detail ? `${detail.department || "General"} · ${detail.product}` : undefined}
      >
        <form onSubmit={handleLogActivity} className="space-y-4">
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                { id: "call", label: "Phone call" },
                { id: "email", label: "Email" },
                { id: "meeting", label: "Hospital visit" },
                { id: "note", label: "Internal note" },
              ] as const
            ).map((k) => (
              <button
                key={k.id}
                type="button"
                onClick={() => setLogKind(k.id)}
                className={`min-h-[44px] rounded-lg border px-3 text-xs font-medium ${
                  logKind === k.id
                    ? "border-[#0D7A6F] bg-[#EAF4F2] text-[#0B5B53]"
                    : "border-[#CBD5E1] bg-white text-[#475569]"
                }`}
              >
                {k.label}
              </button>
            ))}
          </div>
          <textarea
            rows={3}
            required
            minLength={2}
            maxLength={2000}
            value={logNote}
            onChange={(e) => setLogNote(e.target.value)}
            placeholder="Write a brief note on what was discussed..."
            className="w-full rounded-lg border border-[#CBD5E1] px-3 py-2 text-sm"
          />
          {logKind !== "note" && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={interactionCompleted} onChange={(event) => setInteractionCompleted(event.target.checked)} />
              Customer interaction completed
            </label>
          )}
          <div>
            <label className="block text-xs font-semibold text-[#0E1B2A]">Next follow-up</label>
            <select
              disabled={!interactionCompleted || logKind === "note"}
              value={nextDays}
              onChange={(e) => setNextDays(e.target.value)}
              className="mt-1.5 min-h-[44px] w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm"
            >
              <option value="1">Tomorrow (1 day)</option>
              <option value="2">In 2 days</option>
              <option value="3">In 3 days</option>
              <option value="7">In 7 days</option>
            </select>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setQuickDrawerOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={busy}>
              Save interaction
            </Button>
          </div>
        </form>
      </Drawer>

      {/* Expandable Evidence Slide-Over Drawer */}
      <Drawer
        open={evidenceDrawerOpen}
        onClose={() => setEvidenceDrawerOpen(false)}
        title="Source snippets"
        subtitle={detail ? `${detail.organization_name} · ${detail.department || "General"}` : undefined}
      >
        {detail && detail.evidence && detail.evidence.length > 0 ? (
          <div className="space-y-3">
            {detail.evidence.map((ev) => (
              <div key={ev.id} className="rounded-lg border border-[#E4E7EC] bg-[#FAF9F6] p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#0E1B2A]">{formatKey(ev.field_name)}</span>
                  <StatusChip
                    label={formatKey(ev.verification_state)}
                    tone={ev.verification_state === "verified" ? "ok" : "teal"}
                    hideIcon
                  />
                </div>
                <p className="mt-1.5 text-sm text-[#0E1B2A]">{ev.observed_text}</p>
                <p className="mt-1 text-xs text-[#475569]">
                  Extracted via {formatKey(ev.extraction_method)}
                  {ev.page_row_span ? ` (${ev.page_row_span})` : ""}
                </p>
              </div>
            ))}
          </div>
        ) : (
          <EmptyState
            title="No external document snippets"
            description="Details were entered manually through the lead workspace."
          />
        )}
      </Drawer>
    </div>
  );
}
