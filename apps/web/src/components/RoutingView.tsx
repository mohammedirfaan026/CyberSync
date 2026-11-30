"use client";

import React, { useCallback, useEffect, useState } from "react";
import { CheckCircle2, AlertTriangle, Users, RefreshCw } from "lucide-react";
import { apiFetch, ApiClientError } from "@/lib/api";
import { humanizeLabel, TERRITORY_LABELS } from "@/lib/labels";
import { OpportunityItem, RoutingPreviewResponse, TeamRep } from "@/lib/types";
import { StatusPill } from "./StatusPill";

interface Props {
  token: string;
  role: string;
  onCommitted: () => void;
}

export function RoutingView({ token, role, onCommitted }: Props) {
  const [unassigned, setUnassigned] = useState<OpportunityItem[]>([]);
  const [reps, setReps] = useState<TeamRep[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [preview, setPreview] = useState<RoutingPreviewResponse | null>(null);
  const [selectedMode, setSelectedMode] = useState<"optimized" | "greedy">("optimized");
  const [expandedOpp, setExpandedOpp] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [commitSuccess, setCommitSuccess] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [oppsRes, teamRes] = await Promise.all([
        apiFetch<{ items: OpportunityItem[] }>("/v1/opportunities?unassigned_only=true", { token }),
        apiFetch<{ reps: TeamRep[] }>("/v1/team", { token }),
      ]);
      setUnassigned(oppsRes.items);
      setReps(teamRes.reps);
      setSelectedIds(oppsRes.items.map((o) => o.id));
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not load assignment queue.");
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handlePreview = async () => {
    if (selectedIds.length === 0) return;
    setBusy(true);
    setError(null);
    setCommitSuccess(null);
    try {
      const res = await apiFetch<RoutingPreviewResponse>("/v1/routing/previews", {
        method: "POST",
        token,
        body: { opportunity_ids: selectedIds, mode: "compare" },
      });
      setPreview(res);
      setSelectedMode("optimized");
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not calculate team assignments.");
    } finally {
      setBusy(false);
    }
  };

  const handleCommit = async () => {
    if (!preview) return;
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch<{
        committed_assignments: Array<{ rep_name: string; opportunity_id: string }>;
        exceptions: Array<{ opportunity_id: string; reason: string }>;
      }>(`/v1/routing/runs/${preview.run_id}/commit`, {
        method: "POST",
        token,
        body: {
          expected_version: preview.version,
          selected_mode: selectedMode,
        },
      });
      setCommitSuccess(
        `Assigned ${res.committed_assignments.length} leads and sent notifications to reps.` +
          (res.exceptions.length > 0 ? ` ${res.exceptions.length} stayed unassigned for later review.` : "")
      );
      setPreview(null);
      await loadData();
      onCommitted();
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 409) {
        setError(`${err.message} Click "Compare Assignment Plans" to refresh.`);
      } else {
        setError(err instanceof ApiClientError ? err.message : "Could not confirm assignments.");
      }
    } finally {
      setBusy(false);
    }
  };

  const oppMap = Object.fromEntries(unassigned.map((o) => [o.id, o]));
  const canCommit = role === "manager" || role === "admin";

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-[#0F172A]">Assign leads to the right rep</h1>
          <p className="text-sm text-[#475569]">
            Compare simple priority order against smart team balancing so scarce specialists are saved for the inquiries only they can handle.
          </p>
        </div>
        <button
          type="button"
          onClick={loadData}
          disabled={loading || busy}
          className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-[#CBD5E1] bg-white px-3.5 text-xs font-medium text-[#0F172A] hover:bg-[#F8FAFC]"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh queue
        </button>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-lg border border-[#FECDD3] bg-[#FFF1F2] p-3 text-sm text-[#9F1239]" role="alert">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {commitSuccess && (
        <div className="flex items-center gap-2 rounded-lg border border-[#A7F3D0] bg-[#ECFDF5] p-3 text-sm text-[#065F46]">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{commitSuccess}</span>
        </div>
      )}

      {/* Team Capacity Strip */}
      <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 space-y-3">
        <div className="flex items-center gap-2 text-sm font-semibold text-[#0F172A]">
          <Users className="h-4 w-4 text-[#0F766E]" />
          Current team availability
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {reps.map((r) => (
            <div key={r.membership_id} className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-[#0F172A]">{r.full_name}</span>
                {r.availability !== "available" ? (
                  <StatusPill label="On leave" tone="urgent" />
                ) : r.free_slots === 0 ? (
                  <StatusPill label="Full capacity" tone="warn" />
                ) : (
                  <StatusPill label={`${r.free_slots} open slot${r.free_slots === 1 ? "" : "s"}`} tone="ok" />
                )}
              </div>
              <div className="mt-1 text-[#475569]">
                Covers: {(r.skills || []).join(", ")} · {r.territory_set.map((t) => humanizeLabel(TERRITORY_LABELS, t)).join(", ")}
              </div>
              <div className="mt-2 h-1.5 w-full rounded-full bg-[#E2E8F0]">
                <div
                  className="h-1.5 rounded-full bg-[#0F766E]"
                  style={{ width: `${Math.min(100, (r.active_assignments / Math.max(1, r.capacity)) * 100)}%` }}
                />
              </div>
              <div className="mt-1 tabular-nums text-[11px] text-[#475569]">
                {r.active_assignments} / {r.capacity} active deals
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Unassigned Queue */}
      <div className="rounded-xl border border-[#E2E8F0] bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[#0F172A]">
              Unassigned ready inquiries ({unassigned.length})
            </h2>
            <p className="text-xs text-[#475569]">Select the inquiries to include in this assignment preview.</p>
          </div>
          <button
            type="button"
            disabled={busy || selectedIds.length === 0}
            onClick={handlePreview}
            className="min-h-[44px] rounded-lg bg-[#0F766E] px-5 text-sm font-medium text-white hover:bg-[#0D645D] disabled:opacity-50"
          >
            {busy ? "Calculating..." : `Compare Assignment Plans (${selectedIds.length})`}
          </button>
        </div>

        {loading ? (
          <div className="text-sm text-[#475569]">Loading unassigned inquiries...</div>
        ) : unassigned.length === 0 ? (
          <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-5 text-sm text-[#475569]">
            All qualified opportunities currently have an owner. New inquiries approved from the inbox will appear here.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#E2E8F0] text-[#475569]">
                  <th className="py-2 pr-2 font-medium">
                    <input
                      type="checkbox"
                      aria-label="Select all unassigned leads"
                      checked={selectedIds.length === unassigned.length}
                      onChange={(e) => setSelectedIds(e.target.checked ? unassigned.map((o) => o.id) : [])}
                      className="h-4 w-4 accent-[#0F766E]"
                    />
                  </th>
                  <th className="py-2 pr-3 font-medium">Hospital / Account</th>
                  <th className="py-2 pr-3 font-medium">Product & Therapy</th>
                  <th className="py-2 pr-3 font-medium">Region</th>
                  <th className="py-2 pr-3 font-medium">Priority Score</th>
                </tr>
              </thead>
              <tbody>
                {unassigned.map((o) => (
                  <tr key={o.id} className="border-b border-[#F1F5F9] last:border-none">
                    <td className="py-2.5 pr-2">
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(o.id)}
                        onChange={(e) =>
                          setSelectedIds(
                            e.target.checked ? [...selectedIds, o.id] : selectedIds.filter((x) => x !== o.id)
                          )
                        }
                        className="h-4 w-4 accent-[#0F766E]"
                      />
                    </td>
                    <td className="py-2.5 pr-3 font-medium text-[#0F172A]">
                      {o.organization_name}
                      {o.department ? <span className="text-[#475569] font-normal"> · {o.department}</span> : null}
                    </td>
                    <td className="py-2.5 pr-3">
                      {o.product} <span className="text-[#475569]">({o.therapy_area})</span>
                    </td>
                    <td className="py-2.5 pr-3">{humanizeLabel(TERRITORY_LABELS, o.territory)}</td>
                    <td className="py-2.5 pr-3 tabular-nums font-semibold text-[#0F172A]">{o.priority_score}/100</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Preview Comparison Results */}
      {preview && (
        <div className="rounded-xl border-2 border-[#0F766E] bg-white p-5 space-y-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-base font-semibold text-[#0F172A]">Assignment plan comparison</h2>
              <p className="text-sm text-[#475569]">
                {preview.comparison.assigned_count_diff > 0
                  ? `Smart Team Match covers ${preview.comparison.assigned_count_diff} more inquiry than standard priority order while respecting everyone's capacity and skills.`
                  : "Both methods achieve the same coverage on this batch; Smart Team Match minimizes peak rep load."}
              </p>
            </div>
            <div className="text-xs text-[#475569]">Engine: {preview.comparison.solver_engine}</div>
          </div>

          {/* Method Summary Cards */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {(
              [
                { key: "greedy" as const, title: "Standard Order (Greedy)", data: preview.greedy },
                { key: "optimized" as const, title: "Smart Team Match (Recommended)", data: preview.optimized },
              ] as const
            ).map(({ key, title, data }) => {
              const chosen = selectedMode === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setSelectedMode(key)}
                  className={`text-left rounded-xl border p-4 transition-colors ${
                    chosen ? "border-[#0F766E] bg-[#F0FDFA]" : "border-[#E2E8F0] bg-[#F8FAFC] hover:bg-white"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-sm text-[#0F172A]">{title}</span>
                    {chosen && <StatusPill label="Selected" tone="teal" />}
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-3 text-xs">
                    <div>
                      <div className="text-[#475569]">Leads covered</div>
                      <div className="text-lg font-bold tabular-nums text-[#0F172A]">
                        {data.metrics.assigned_count} / {data.metrics.total_leads}
                      </div>
                    </div>
                    <div>
                      <div className="text-[#475569]">Average fit score</div>
                      <div className="text-lg font-bold tabular-nums text-[#0F172A]">
                        {data.metrics.mean_match_score} / 100
                      </div>
                    </div>
                    <div>
                      <div className="text-[#475569]">Total priority covered</div>
                      <div className="font-semibold tabular-nums text-[#0F172A]">
                        {data.metrics.total_covered_priority}
                      </div>
                    </div>
                    <div>
                      <div className="text-[#475569]">Highest rep load after</div>
                      <div className="font-semibold tabular-nums text-[#0F172A]">
                        {data.metrics.max_utilization_pct}%
                      </div>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Per-lead side-by-side comparison */}
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#E2E8F0] text-[#475569]">
                  <th className="py-2 pr-3 font-medium">Hospital & Need</th>
                  <th className="py-2 pr-3 font-medium">Standard Order Picks</th>
                  <th className="py-2 pr-3 font-medium">Smart Team Match Picks</th>
                  <th className="py-2 pr-3 font-medium">Eligibility Check</th>
                </tr>
              </thead>
              <tbody>
                {Object.keys(preview.candidates).map((oppId) => {
                  const o = oppMap[oppId];
                  const gPick = preview.greedy.allocations.find((a) => a.opportunity_id === oppId);
                  const oPick = preview.optimized.allocations.find((a) => a.opportunity_id === oppId);
                  const oUnassigned = preview.optimized.unassigned.find((u) => u.opportunity_id === oppId);
                  const cands = preview.candidates[oppId] || [];
                  const changed = gPick?.rep_membership_id !== oPick?.rep_membership_id;
                  return (
                    <React.Fragment key={oppId}>
                      <tr className={`border-b border-[#F1F5F9] ${changed ? "bg-[#FFFBEB]/60" : ""}`}>
                        <td className="py-2.5 pr-3">
                          <div className="font-semibold text-[#0F172A]">
                            {o ? o.organization_name : oppId}
                          </div>
                          <div className="text-[#475569]">
                            {o?.therapy_area} · {o?.product}
                          </div>
                        </td>
                        <td className="py-2.5 pr-3">
                          {gPick ? (
                            <span className="font-medium text-[#0F172A]">
                              {gPick.rep_name} ({gPick.match_score})
                            </span>
                          ) : (
                            <StatusPill label="Left unassigned" tone="urgent" />
                          )}
                        </td>
                        <td className="py-2.5 pr-3">
                          {oPick ? (
                            <span className="font-semibold text-[#065F46]">
                              {oPick.rep_name} ({oPick.match_score})
                            </span>
                          ) : (
                            <div>
                              <StatusPill label="Needs manager review" tone="warn" />
                              <div className="mt-1 text-[11px] text-[#92400E]">{oUnassigned?.reason}</div>
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 pr-3">
                          <button
                            type="button"
                            onClick={() => setExpandedOpp(expandedOpp === oppId ? null : oppId)}
                            className="text-xs font-medium text-[#0F766E] underline"
                          >
                            {expandedOpp === oppId ? "Hide reasons" : `Inspect ${cands.length} reps`}
                          </button>
                        </td>
                      </tr>
                      {expandedOpp === oppId && (
                        <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0]">
                          <td colSpan={4} className="p-3">
                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                              {cands.map((c) => (
                                <div key={c.rep_membership_id} className="rounded border border-[#E2E8F0] bg-white p-2.5 text-[11px]">
                                  <div className="flex items-center justify-between font-semibold">
                                    <span>{c.rep_name}</span>
                                    {c.eligible ? (
                                      <span className="text-[#065F46] tabular-nums">Score {c.match_score}/100</span>
                                    ) : (
                                      <span className="text-[#9F1239]">Not eligible</span>
                                    )}
                                  </div>
                                  {c.eligible ? (
                                    <div className="mt-1 text-[#475569]">
                                      {c.breakdown.map((b) => `${b.factor}: ${b.points}`).join(" · ")}
                                    </div>
                                  ) : (
                                    <div className="mt-1 text-[#9F1239]">{c.exclusions.join("; ")}</div>
                                  )}
                                </div>
                              ))}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E2E8F0] pt-4">
            <div className="text-xs text-[#475569]">
              Approving locks capacity safely, opens 48-hour follow-up deadlines, and alerts each rep.
            </div>
            {canCommit ? (
              <button
                type="button"
                disabled={busy}
                onClick={handleCommit}
                className="min-h-[44px] rounded-lg bg-[#0F766E] px-6 text-sm font-medium text-white hover:bg-[#0D645D] disabled:opacity-50"
              >
                {busy
                  ? "Assigning..."
                  : `Approve ${selectedMode === "optimized" ? "Smart Team Match" : "Standard Order"}`}
              </button>
            ) : (
              <span className="text-xs font-medium text-[#92400E]">
                Switch to Sales Manager role to approve and commit assignments.
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
