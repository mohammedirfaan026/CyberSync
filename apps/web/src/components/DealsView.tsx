"use client";

import React, { useCallback, useEffect, useState } from "react";
import { PhoneCall, Calendar, ShieldAlert, CheckCircle2, Sparkles } from "lucide-react";
import { apiFetch, ApiClientError } from "@/lib/api";
import {
  CHANNEL_LABELS,
  formatCurrency,
  formatDateTime,
  humanizeLabel,
  SLA_LABELS,
  SOURCE_LABELS,
  STAGE_LABELS,
  TERRITORY_LABELS,
} from "@/lib/labels";
import { AssistantRecommendation, OpportunityItem } from "@/lib/types";
import { StatusPill } from "./StatusPill";

interface Props {
  token: string;
  role: string;
  selectedOppId: string | null;
  onSelectOpp: (id: string | null) => void;
}

const ACTIVE_STAGES = ["qualified", "contacted", "evaluation", "proposal"] as const;

export function DealsView({ token, role, selectedOppId, onSelectOpp }: Props) {
  const [opps, setOpps] = useState<OpportunityItem[]>([]);
  const [detail, setDetail] = useState<OpportunityItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Quick 2-tap interaction form
  const [actKind, setActKind] = useState<"call" | "meeting" | "email" | "note">("call");
  const [completedOutreach, setCompletedOutreach] = useState(true);
  const [actNote, setActNote] = useState("");
  const [nextDueDays, setNextDueDays] = useState("2");

  // Stage transition / Close reason
  const [closeReason, setCloseReason] = useState("");
  const [showLostBox, setShowLostBox] = useState(false);

  // Assistant recommendation
  const [activeRec, setActiveRec] = useState<AssistantRecommendation | null>(null);

  const loadList = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ items: OpportunityItem[] }>("/v1/opportunities", { token });
      setOpps(res.items);
      if (!selectedOppId && res.items.length > 0) {
        onSelectOpp(res.items[0].id);
      }
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not load opportunities.");
    } finally {
      setLoading(false);
    }
  }, [token, selectedOppId, onSelectOpp]);

  const loadDetail = useCallback(
    async (id: string, preserveRec = false) => {
      setError(null);
      if (!preserveRec) {
        setActiveRec(null);
      }
      try {
        const res = await apiFetch<OpportunityItem>(`/v1/opportunities/${id}`, { token });
        setDetail(res);
      } catch (err) {
        setError(err instanceof ApiClientError ? err.message : "Could not load deal details.");
      }
    },
    [token]
  );

  useEffect(() => {
    loadList();
  }, [loadList]);

  useEffect(() => {
    if (selectedOppId) {
      loadDetail(selectedOppId);
    }
  }, [selectedOppId, loadDetail]);

  const handleLogActivity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || !actNote.trim()) return;
    setBusy(true);
    setError(null);
    setStatusMsg(null);
    try {
      const days = Math.max(1, Number(nextDueDays) || 2);
      const baseMs = new Date(detail.opened_at).getTime();
      const nowRef = Math.max(Date.now(), baseMs);
      const nextDueIso = new Date(nowRef + days * 24 * 3600 * 1000).toISOString();
      await apiFetch(`/v1/opportunities/${detail.id}/activities`, {
        method: "POST",
        token,
        body: {
          kind: actKind,
          is_completed_interaction: completedOutreach,
          note: actNote.trim(),
          next_due_at: nextDueIso,
        },
      });
      setActNote("");
      setStatusMsg(
        completedOutreach
          ? `Interaction logged. Next follow-up set in ${days} day(s).`
          : "Note recorded on timeline."
      );
      await loadDetail(detail.id);
      await loadList();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not save interaction.");
    } finally {
      setBusy(false);
    }
  };

  const handleTransition = async (targetStage: string, reasonText?: string) => {
    if (!detail) return;
    setBusy(true);
    setError(null);
    setStatusMsg(null);
    try {
      await apiFetch(`/v1/opportunities/${detail.id}/transition`, {
        method: "POST",
        token,
        body: {
          target_stage: targetStage,
          expected_version: detail.version,
          close_reason: targetStage === "lost" || targetStage === "won" ? reasonText || "Deal completed" : null,
          reopen_reason: detail.stage === "won" || detail.stage === "lost" ? reasonText || "Manager reopened" : null,
        },
      });
      setShowLostBox(false);
      setCloseReason("");
      setStatusMsg(`Stage updated to ${humanizeLabel(STAGE_LABELS, targetStage)}.`);
      await loadDetail(detail.id);
      await loadList();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not change stage.");
    } finally {
      setBusy(false);
    }
  };

  const handleAskAssistant = async (intent: "summary" | "next_action") => {
    if (!detail) return;
    setBusy(true);
    setError(null);
    try {
      const rec = await apiFetch<AssistantRecommendation>("/v1/assistant/recommendations", {
        method: "POST",
        token,
        body: { opportunity_id: detail.id, intent },
      });
      setActiveRec(rec);
      await loadDetail(detail.id, true);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not generate suggestion.");
    } finally {
      setBusy(false);
    }
  };

  const handleAcceptRec = async (rec: AssistantRecommendation) => {
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/v1/recommendations/${rec.id}/accept`, {
        method: "POST",
        token,
        body: { expected_version: rec.version },
      });
      setStatusMsg("Added suggested action as a task on your deal timeline.");
      setActiveRec({ ...rec, status: "accepted" });
      if (detail) await loadDetail(detail.id, true);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not accept suggestion.");
    } finally {
      setBusy(false);
    }
  };

  const canWork = role === "rep" || role === "manager" || role === "admin";

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold text-[#0F172A]">
          {role === "rep" ? "My assigned deals" : "Active deals & follow-ups"}
        </h1>
        <p className="text-sm text-[#475569]">
          Open any opportunity to log a call, check consent rules, ask for a summary, or move stages forward.
        </p>
      </div>

      {error && (
        <div className="rounded-lg border border-[#FECDD3] bg-[#FFF1F2] p-3 text-sm text-[#9F1239]" role="alert">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left Opportunity List */}
        <div className="lg:col-span-4 rounded-xl border border-[#E2E8F0] bg-white overflow-hidden">
          {loading ? (
            <div className="p-6 text-sm text-[#475569]">Loading deals...</div>
          ) : opps.length === 0 ? (
            <div className="p-6 text-sm text-[#475569]">
              No active deals assigned yet. Once a manager assigns leads, they appear here.
            </div>
          ) : (
            <div className="divide-y divide-[#E2E8F0] max-h-[700px] overflow-y-auto">
              {opps.map((o) => {
                const sla = SLA_LABELS[o.sla_status] || { label: o.sla_status, tone: "muted" as const };
                const active = selectedOppId === o.id;
                return (
                  <button
                    key={o.id}
                    type="button"
                    onClick={() => onSelectOpp(o.id)}
                    className={`w-full text-left p-4 transition-colors hover:bg-[#F8FAFC] ${
                      active ? "bg-[#F0FDFA] border-l-4 border-l-[#0F766E]" : ""
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="font-semibold text-sm text-[#0F172A]">{o.organization_name}</div>
                      <StatusPill label={sla.label} tone={sla.tone} />
                    </div>
                    <div className="mt-1 text-xs text-[#475569]">
                      {o.department ? `${o.department} · ` : ""}
                      {o.product}
                    </div>
                    <div className="mt-2 flex items-center justify-between text-xs text-[#475569]">
                      <span>{humanizeLabel(STAGE_LABELS, o.stage)}</span>
                      <span className="tabular-nums font-medium text-[#0F172A]">
                        {o.owner ? o.owner.rep_name : "Unassigned"}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Right Deal Workspace */}
        <div className="lg:col-span-8">
          {!detail ? (
            <div className="rounded-xl border border-[#E2E8F0] bg-white p-8 text-sm text-[#475569]">
              Select a deal from the list to view its timeline and log follow-ups.
            </div>
          ) : (
            <div className="space-y-5">
              {/* Shared Header Card */}
              <div className="rounded-xl border border-[#E2E8F0] bg-white p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-lg font-semibold text-[#0F172A]">{detail.organization_name}</h2>
                      <StatusPill
                        label={(SLA_LABELS[detail.sla_status] || { label: detail.sla_status }).label}
                        tone={(SLA_LABELS[detail.sla_status] || { tone: "muted" as const }).tone}
                      />
                    </div>
                    <p className="mt-1 text-sm text-[#475569]">
                      {detail.department || "General"} · {detail.product} ·{" "}
                      {humanizeLabel(TERRITORY_LABELS, detail.territory)}
                    </p>
                    <p className="mt-1 text-xs text-[#475569]">
                      Source: {humanizeLabel(SOURCE_LABELS, detail.lead_source)} · Owner:{" "}
                      <strong>{detail.owner ? detail.owner.rep_name : "Unassigned"}</strong> · Value:{" "}
                      <strong>{formatCurrency(detail.amount, detail.currency)}</strong>
                    </p>
                  </div>

                  {/* Simulated 60-day prediction pill */}
                  {detail.prediction && (
                    <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2 text-right">
                      <div className="text-[11px] font-medium text-[#475569]">60-day likelihood to close</div>
                      <div className="text-lg font-bold tabular-nums text-[#0F172A]">
                        {detail.prediction.available && detail.prediction.probability !== null
                          ? `${Math.round(detail.prediction.probability * 100)}%`
                          : "Unavailable"}
                      </div>
                      <div className="text-[10px] text-[#475569]">{detail.prediction.synthetic_label}</div>
                    </div>
                  )}
                </div>

                {/* Sibling hospital departments banner */}
                {detail.other_department_opportunities && detail.other_department_opportunities.length > 0 && (
                  <div className="rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] px-3.5 py-2.5 text-xs text-[#334155]">
                    <span className="font-semibold text-[#0F172A]">Other active buying decisions at this hospital: </span>
                    {detail.other_department_opportunities.map((peer, idx) => (
                      <React.Fragment key={peer.id}>
                        {idx > 0 && " · "}
                        <button
                          type="button"
                          onClick={() => onSelectOpp(peer.id)}
                          className="font-medium text-[#0F766E] underline"
                        >
                          {peer.department || "Other unit"} ({peer.product}, {humanizeLabel(STAGE_LABELS, peer.stage)})
                        </button>
                      </React.Fragment>
                    ))}
                  </div>
                )}

                {/* Stage Bar */}
                <div className="space-y-2 border-t border-[#E2E8F0] pt-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-[#475569]">
                      Current stage: <strong className="text-[#0F172A]">{humanizeLabel(STAGE_LABELS, detail.stage)}</strong>
                    </span>
                    <span className="flex items-center gap-1 text-[#475569]">
                      <Calendar className="h-3.5 w-3.5" />
                      Next follow-up due: <strong className="text-[#0F172A]">{formatDateTime(detail.followup_due_at)}</strong>
                    </span>
                  </div>

                  {canWork && detail.stage !== "won" && detail.stage !== "lost" && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      {ACTIVE_STAGES.map((st, idx) => {
                        const currentIdx = ACTIVE_STAGES.indexOf(detail.stage as (typeof ACTIVE_STAGES)[number]);
                        const isPast = currentIdx > idx && !(detail.stage === "proposal" && st === "evaluation");
                        const isCurrent = detail.stage === st;
                        return (
                          <button
                            key={st}
                            type="button"
                            disabled={busy || isCurrent || isPast}
                            onClick={() => handleTransition(st)}
                            className={`min-h-[36px] rounded-lg px-3 text-xs font-medium ${
                              isCurrent
                                ? "bg-[#0F766E] text-white"
                                : isPast
                                  ? "border border-[#E2E8F0] bg-[#F8FAFC] text-[#475569] opacity-60 cursor-not-allowed"
                                  : "border border-[#CBD5E1] bg-white text-[#0F172A] hover:bg-[#F8FAFC]"
                            }`}
                          >
                            {humanizeLabel(STAGE_LABELS, st)}
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleTransition("won", "Customer confirmed purchase order.")}
                        className="min-h-[36px] rounded-lg bg-[#065F46] px-3 text-xs font-medium text-white hover:bg-[#047857]"
                      >
                        Mark Won
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setShowLostBox(!showLostBox)}
                        className="min-h-[36px] rounded-lg border border-[#FECDD3] bg-[#FFF1F2] px-3 text-xs font-medium text-[#9F1239]"
                      >
                        Mark Lost
                      </button>
                    </div>
                  )}

                  {(detail.stage === "won" || detail.stage === "lost") && (
                    <div className="rounded-lg bg-[#F8FAFC] p-3 text-xs text-[#334155] flex flex-wrap items-center justify-between gap-2">
                      <span>
                        Closed ({detail.stage}): {detail.close_reason || "No closure note."}
                      </span>
                      {role === "manager" && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleTransition("evaluation", "Reopened by sales manager for follow-up")}
                          className="font-semibold text-[#0F766E] underline"
                        >
                          Reopen deal
                        </button>
                      )}
                    </div>
                  )}

                  {showLostBox && (
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center rounded-lg border border-[#FECDD3] bg-[#FFF1F2] p-3">
                      <input
                        value={closeReason}
                        onChange={(e) => setCloseReason(e.target.value)}
                        placeholder="Why was this opportunity lost? (required)"
                        className="flex-1 rounded border border-[#CBD5E1] bg-white px-3 py-1.5 text-xs"
                      />
                      <button
                        type="button"
                        disabled={busy || !closeReason.trim()}
                        onClick={() => handleTransition("lost", closeReason)}
                        className="min-h-[36px] rounded bg-[#9F1239] px-4 text-xs font-medium text-white disabled:opacity-50"
                      >
                        Confirm Lost
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {statusMsg && (
                <div className="flex items-center gap-2 rounded-lg border border-[#A7F3D0] bg-[#ECFDF5] p-3 text-sm text-[#065F46]">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>{statusMsg}</span>
                </div>
              )}

              {/* Quick 2-tap Log Interaction Card */}
              {canWork && detail.stage !== "won" && detail.stage !== "lost" && (
                <form onSubmit={handleLogActivity} className="rounded-xl border border-[#E2E8F0] bg-white p-5 space-y-3">
                  <div className="flex items-center gap-2 text-sm font-semibold text-[#0F172A]">
                    <PhoneCall className="h-4 w-4 text-[#0F766E]" />
                    Log interaction or schedule next follow-up
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <select
                      value={actKind}
                      onChange={(e) => setActKind(e.target.value as "call" | "meeting" | "email" | "note")}
                      className="rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-xs font-medium"
                    >
                      <option value="call">Phone call</option>
                      <option value="meeting">Hospital / lab visit</option>
                      <option value="email">Email sent</option>
                      <option value="note">Internal note</option>
                    </select>
                    <select
                      value={nextDueDays}
                      onChange={(e) => setNextDueDays(e.target.value)}
                      className="rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-xs font-medium"
                    >
                      <option value="1">Next follow-up: Tomorrow (+1 day)</option>
                      <option value="2">Next follow-up: In 2 days</option>
                      <option value="3">Next follow-up: In 3 days</option>
                      <option value="5">Next follow-up: In 5 days</option>
                    </select>
                    <label className="inline-flex items-center gap-2 text-xs text-[#0F172A]">
                      <input
                        type="checkbox"
                        checked={completedOutreach}
                        onChange={(e) => setCompletedOutreach(e.target.checked)}
                        className="h-4 w-4 accent-[#0F766E]"
                      />
                      Completed outreach with contact
                    </label>
                  </div>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <input
                      required
                      value={actNote}
                      onChange={(e) => setActNote(e.target.value)}
                      placeholder="What happened during the conversation or next step planned?"
                      className="flex-1 rounded-lg border border-[#CBD5E1] px-3 py-2 text-sm"
                    />
                    <button
                      type="submit"
                      disabled={busy || !actNote.trim()}
                      className="min-h-[44px] rounded-lg bg-[#0F766E] px-5 text-sm font-medium text-white hover:bg-[#0D645D] disabled:opacity-50"
                    >
                      Log Interaction
                    </button>
                  </div>
                </form>
              )}

              {/* Grounded Assistant Card */}
              <div className="rounded-xl border border-[#E2E8F0] bg-white p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-[#0F172A]">Sales Assistant (fact-checked)</div>
                    <div className="text-xs text-[#475569]">
                      Checks hospital records and contact consent before recommending an outreach channel.
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleAskAssistant("summary")}
                      className="min-h-[38px] rounded-lg border border-[#CBD5E1] bg-white px-3.5 text-xs font-medium text-[#0F172A] hover:bg-[#F8FAFC]"
                    >
                      Summarize Deal
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleAskAssistant("next_action")}
                      className="min-h-[38px] rounded-lg bg-[#0F766E] px-3.5 text-xs font-medium text-white hover:bg-[#0D645D]"
                    >
                      Suggest Next Step
                    </button>
                  </div>
                </div>

                {activeRec && (
                  <div className="rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] p-4 space-y-3">
                    {activeRec.channel === "internal_task" && (
                      <div className="flex items-start gap-2 rounded border border-[#FECDD3] bg-[#FFF1F2] p-2.5 text-xs text-[#9F1239]">
                        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                        <span>
                          <strong>Outbound contact paused:</strong> Contact has not consented to email or phone outreach.
                          Created an internal verification task instead.
                        </span>
                      </div>
                    )}
                    <div className="text-sm font-medium text-[#0F172A]">{activeRec.summary_text}</div>
                    <div className="text-xs text-[#334155]">{activeRec.rationale}</div>
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <StatusPill
                        label={`Channel: ${humanizeLabel(CHANNEL_LABELS, activeRec.channel)}`}
                        tone={activeRec.channel === "internal_task" ? "warn" : "teal"}
                      />
                      <span className="text-[#475569]">Source: {activeRec.generation_status.replace(/_/g, " ")}</span>
                    </div>
                    {activeRec.evidence_refs.length > 0 && (
                      <div className="space-y-1 border-t border-[#E2E8F0] pt-2">
                        <div className="text-[11px] font-semibold text-[#475569]">Evidence cited:</div>
                        <div className="flex flex-wrap gap-1.5">
                          {activeRec.evidence_refs.map((ev) => (
                            <span
                              key={ev.evidence_id}
                              className="rounded border border-[#E2E8F0] bg-white px-2 py-1 text-[11px] text-[#334155]"
                            >
                              {ev.field}: {ev.value} ({ev.span})
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                    {activeRec.status === "generated" && canWork && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleAcceptRec(activeRec)}
                        className="min-h-[38px] rounded-lg border border-[#0F766E] bg-white px-4 text-xs font-medium text-[#0F766E] hover:bg-[#F0FDFA]"
                      >
                        Add as Task to Timeline
                      </button>
                    )}
                    {activeRec.status === "accepted" && (
                      <div className="text-xs font-medium text-[#065F46]">Task added to timeline.</div>
                    )}
                  </div>
                )}
              </div>

              {/* Chronological Activity Timeline */}
              <div className="rounded-xl border border-[#E2E8F0] bg-white p-5 space-y-3">
                <div className="text-sm font-semibold text-[#0F172A]">Timeline & alert history</div>
                <div className="space-y-2.5">
                  {(detail.timeline || []).map((item) => (
                    <div key={item.id} className="flex flex-col gap-1 rounded-lg border border-[#F1F5F9] bg-[#F8FAFC] p-3 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#0F172A] capitalize">
                          {item.kind.replace(/_/g, " ")}
                          {item.is_completed_interaction ? " (completed outreach)" : ""}
                        </span>
                        <span className="tabular-nums text-[#475569]">{formatDateTime(item.occurred_at)}</span>
                      </div>
                      <div className="text-[#334155]">{item.note}</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
