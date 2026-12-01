"use client";

import React, { useCallback, useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronUp, RefreshCw, Sparkles, Users } from "lucide-react";
import { apiFetch, ApiClientError } from "@/lib/api";
import { findMissingRequeuedIds } from "@/lib/reassignment";
import { formatCurrency, TERRITORY_LABELS } from "@/lib/labels";
import { OpportunityItem, RepAvailabilityUpdateResponse, RoutingCommitResponse, RoutingPlanResult, RoutingPreviewResponse, TeamRep } from "@/lib/types";
import { NavDestination } from "./AppShell";
import { Button } from "./ui/Button";
import { PageHeader } from "./ui/PageHeader";
import { EmptyState, ErrorState, LoadingSkeleton, NoPermissionState } from "./ui/StateViews";
import { StatusChip } from "./ui/StatusChip";

interface Props {
  token: string;
  role: string;
  onCommitted: () => void;
  onNavigate: (tab: NavDestination) => void;
}

function buildPlainComparisonReason(optimized: RoutingPlanResult, greedy: RoutingPlanResult): string {
  const assignedDiff = optimized.metrics.assigned_count - greedy.metrics.assigned_count;
  if (assignedDiff > 0) {
    return `This option covers ${assignedDiff} more ${assignedDiff === 1 ? "inquiry" : "inquiries"} because it reserves specialists for departments that strictly require their expertise.`;
  }
  const matchDiff = optimized.metrics.mean_match_score - greedy.metrics.mean_match_score;
  if (matchDiff > 0) {
    return `This option increases average specialist-to-inquiry match quality (${optimized.metrics.mean_match_score} vs ${greedy.metrics.mean_match_score}) while respecting rep capacity.`;
  }
  const loadDiff = greedy.metrics.max_utilization_pct - optimized.metrics.max_utilization_pct;
  if (loadDiff > 0) {
    return `This option keeps team workload more balanced across territories (${optimized.metrics.max_utilization_pct}% peak load vs ${greedy.metrics.max_utilization_pct}%).`;
  }
  return "Both assignment options match the same representatives without overloading any territory.";
}

export function AssignmentsView({ token, role, onCommitted, onNavigate }: Props) {
  const [unassigned, setUnassigned] = useState<OpportunityItem[]>([]);
  const [reps, setReps] = useState<TeamRep[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [preview, setPreview] = useState<RoutingPreviewResponse | null>(null);
  const [selectedMode, setSelectedMode] = useState<"optimized" | "greedy">("optimized");
  const [showSideBySide, setShowSideBySide] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [commitSuccess, setCommitSuccess] = useState<string | null>(null);
  const [commitSummary, setCommitSummary] = useState<{
    totalAssigned: number;
    highPriorityAssigned: number;
    reassignedFromLeave: number;
    backupAssignments: number;
    unassignedCount: number;
    exceptions: Array<{ opportunity_id: string; reason: string }>;
  } | null>(null);
  const [allowAdjacentTerritory, setAllowAdjacentTerritory] = useState(false);
  const [availabilityBusyId, setAvailabilityBusyId] = useState<string | null>(null);
  const [pendingLeaveRep, setPendingLeaveRep] = useState<TeamRep | null>(null);
  const [leaveNotice, setLeaveNotice] = useState<string | null>(null);
  const [changes, setChanges] = useState<Record<string, string>>({});
  const [decisionReason, setDecisionReason] = useState("");
  const [rejectOpen, setRejectOpen] = useState(false);
  const canDecide = role === "manager" || role === "admin";
  const hasChanges = Object.keys(changes).length > 0;

  const loadData = useCallback(async () => {
    if (role === "leadership" || role === "rep") {
      setLoading(false);
      return;
    }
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
      setError(err instanceof ApiClientError ? err.message : "Could not load team assignments.");
    } finally {
      setLoading(false);
    }
  }, [token, role]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleAvailabilityUpdate = async (rep: TeamRep, nextAvailability: "available" | "unavailable") => {
    setAvailabilityBusyId(rep.membership_id);
    setError(null);
    setLeaveNotice(null);
    try {
      let res: RepAvailabilityUpdateResponse;
      try {
        res = await apiFetch<RepAvailabilityUpdateResponse>(`/v1/team/${rep.membership_id}/availability`, {
          method: "PATCH",
          token,
          body: {
            availability: nextAvailability,
            requeue_open_deals: nextAvailability === "unavailable",
          },
        });
      } catch (err) {
        // Older API deployments do not have the dedicated availability route
        // yet. Restoring availability is safe through the existing profile
        // update endpoint because it does not reassign or requeue deals.
        if (!(err instanceof ApiClientError) || err.status !== 404 || nextAvailability !== "available") throw err;
        const fallback = await apiFetch<{ id: string; availability: "available" | "unavailable" }>(
          `/v1/company/representatives/${rep.membership_id}`,
          {
            method: "PUT",
            token,
            body: {
              capacity: rep.capacity,
              availability: "available",
              territories: rep.territory_set,
            },
          }
        );
        res = {
          membership_id: fallback.id,
          full_name: rep.full_name,
          previous_availability: rep.availability,
          availability: fallback.availability,
          requeued_count: 0,
          requeued_opportunity_ids: [],
        };
      }
      setPendingLeaveRep(null);
      setPreview(null);
      if (nextAvailability === "unavailable") {
        setLeaveNotice(
          `${res.full_name} marked on leave. ${res.requeued_count} open ${res.requeued_count === 1 ? "opportunity" : "opportunities"} returned to the reassignment queue.`
        );
      } else {
        setLeaveNotice(`${res.full_name} is now available for new assignments.`);
      }
      await loadData();
      onCommitted();
      if (nextAvailability === "unavailable" && res.requeued_count > 0) {
        const oppsAfter = await apiFetch<{ items: OpportunityItem[] }>("/v1/opportunities?unassigned_only=true", { token });
        const openUnassignedIds = new Set(oppsAfter.items.map((o) => o.id));
        const missingIds = findMissingRequeuedIds(res.requeued_opportunity_ids, openUnassignedIds);
        if (missingIds.length > 0) {
          setError(
            `Reconciliation warning: ${missingIds.length} re-queued ${missingIds.length === 1 ? "opportunity is" : "opportunities are"} no longer open or unassigned (${missingIds.join(", ")}). Refresh the queue before previewing.`
          );
          return;
        }
        const autoPreview = await apiFetch<RoutingPreviewResponse>("/v1/routing/previews", {
          method: "POST",
          token,
          body: {
            opportunity_ids: res.requeued_opportunity_ids,
            mode: "compare",
            allow_adjacent_territory: allowAdjacentTerritory,
          },
        });
        setPreview(autoPreview);
        setSelectedMode("optimized");
        setChanges({});
        setDecisionReason("");
        setRejectOpen(false);
      }
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not update representative availability.");
    } finally {
      setAvailabilityBusyId(null);
    }
  };

  const handlePreview = async () => {
    if (selectedIds.length === 0) return;
    setBusy(true);
    setError(null);
    setCommitSuccess(null);
    setCommitSummary(null);
    try {
      const res = await apiFetch<RoutingPreviewResponse>("/v1/routing/previews", {
        method: "POST",
        token,
        body: {
          opportunity_ids: selectedIds,
          mode: "compare",
          allow_adjacent_territory: allowAdjacentTerritory,
        },
      });
      setPreview(res);
      setSelectedMode("optimized");
      setChanges({});
      setDecisionReason("");
      setRejectOpen(false);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not build assignment plan.");
    } finally {
      setBusy(false);
    }
  };

  const handleCommit = async () => {
    if (!preview || (hasChanges && decisionReason.trim().length < 3)) return;
    setBusy(true);
    setError(null);
    try {
      const preCommitOppMap = new Map(unassigned.map((o) => [o.id, o]));
      const res = await apiFetch<RoutingCommitResponse>(`/v1/routing/runs/${preview.run_id}/commit`, {
        method: "POST",
        token,
        body: {
          expected_version: preview.version,
          selected_mode: selectedMode,
          selected_proposals: hasChanges ? preview[selectedMode].allocations.map((item) => ({
            opportunity_id: item.opportunity_id,
            rep_membership_id: changes[item.opportunity_id] || item.rep_membership_id,
          })) : undefined,
          override_reason: hasChanges ? decisionReason.trim() : undefined,
        },
      });
      const highPriorityAssigned = res.committed_assignments.filter((c) => {
        const score = c.priority_score ?? preCommitOppMap.get(c.opportunity_id)?.priority_score ?? 0;
        return score >= 70;
      }).length;
      const reassignedFromLeave = res.committed_assignments.filter(
        (c) => preCommitOppMap.get(c.opportunity_id)?.reassignment_reason === "reassigned_on_leave"
      ).length;
      const backupAssignments = res.committed_assignments.filter((c) => Boolean(c.backup_coverage)).length;
      setCommitSummary({
        totalAssigned: res.committed_assignments.length,
        highPriorityAssigned,
        reassignedFromLeave,
        backupAssignments,
        unassignedCount: res.exceptions.length,
        exceptions: res.exceptions,
      });
      setCommitSuccess(
        `Approved ${res.committed_assignments.length} ${res.committed_assignments.length === 1 ? "assignment" : "assignments"} and notified the assigned team members.` +
          (res.exceptions.length > 0
            ? ` ${res.exceptions.length} ${res.exceptions.length === 1 ? "request remains" : "requests remain"} waiting because no matching team member is available right now.`
            : "")
      );
      setPreview(null);
      await loadData();
      onCommitted();
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 409) {
        setError(
          "Team capacity or assignment state changed before your approval completed. Click Refresh & preview again to see updated options."
        );
      } else {
        setError(err instanceof ApiClientError ? err.message : "Could not confirm assignments.");
      }
    } finally {
      setBusy(false);
    }
  };

  const handleReject = async () => {
    if (!preview || decisionReason.trim().length < 3) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/v1/routing/runs/${preview.run_id}/reject`, {
        method: "POST", token, body: { expected_version: preview.version, reason: decisionReason.trim() },
      });
      setPreview(null);
      setRejectOpen(false);
      setCommitSuccess("Assignment plan rejected. The leads are still in the assignment queue.");
    } catch (err) { setError((err as Error).message); }
    finally { setBusy(false); }
  };

  const changeMode = (mode: "optimized" | "greedy") => {
    setSelectedMode(mode);
    setChanges({});
    setDecisionReason("");
    setRejectOpen(false);
  };

  if (role === "leadership") {
    return (
      <div className="space-y-4">
        <PageHeader title="Team assignments" subtitle="Territory workload and assignment approvals" />
        <NoPermissionState
          roleLabel="Leadership"
          explanation="Assignment approvals are managed by Territory Managers and Operations. You can review workload balance inside Insights."
          actionLabel="Open Insights"
          onAction={() => onNavigate("insights")}
        />
      </div>
    );
  }

  if (role === "rep") {
    return (
      <div className="space-y-4">
        <PageHeader title="Team assignments" subtitle="Territory workload and assignment approvals" />
        <NoPermissionState
          roleLabel="Field Representative"
          explanation="Territory Managers assign new hospital inquiries based on territory coverage and open weekly capacity."
          actionLabel="Return to My day"
          onAction={() => onNavigate("today")}
        />
      </div>
    );
  }

  const oppMap = new Map(unassigned.map((o) => [o.id, o]));
  const requeuedOpps = unassigned.filter((o) => o.reassignment_reason === "reassigned_on_leave");
  const activePlan = preview ? (selectedMode === "optimized" ? preview.optimized : preview.greedy) : null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="AI lead assignment"
        subtitle="Match uncovered hospital inquiries to the right specialists without overloading anyone on your team."
        actions={
          <Button variant="secondary" size="sm" onClick={loadData}>
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Refresh queue
          </Button>
        }
      />

      {error && <ErrorState message={error} onRetry={handlePreview} />}
      {leaveNotice && (
        <div className="flex items-center gap-2 rounded-xl border border-[#C7D2FE] bg-[#EEF2FF] px-4 py-3 text-sm text-[#3730A3]">
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{leaveNotice}</span>
        </div>
      )}
      {commitSuccess && (
        <div className="rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] px-4 py-3 text-sm text-[#065F46] space-y-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{commitSuccess}</span>
          </div>
          {commitSummary && (
            <div className="grid grid-cols-2 gap-2 pt-1 text-xs sm:grid-cols-5">
              <div className="rounded-lg bg-white/80 px-2.5 py-1.5">
                <div className="text-[#475569]">Assigned</div>
                <div className="font-semibold text-[#0E1B2A]">{commitSummary.totalAssigned}</div>
              </div>
              <div className="rounded-lg bg-white/80 px-2.5 py-1.5">
                <div className="text-[#475569]">High-priority</div>
                <div className="font-semibold text-[#0E1B2A]">{commitSummary.highPriorityAssigned}</div>
              </div>
              <div className="rounded-lg bg-white/80 px-2.5 py-1.5">
                <div className="text-[#475569]">From leave</div>
                <div className="font-semibold text-[#0E1B2A]">{commitSummary.reassignedFromLeave}</div>
              </div>
              <div className="rounded-lg bg-white/80 px-2.5 py-1.5">
                <div className="text-[#475569]">Adjacent backup</div>
                <div className="font-semibold text-[#0E1B2A]">{commitSummary.backupAssignments}</div>
              </div>
              <div className="rounded-lg bg-white/80 px-2.5 py-1.5">
                <div className="text-[#475569]">Still unassigned</div>
                <div className="font-semibold text-[#0E1B2A]">{commitSummary.unassignedCount}</div>
              </div>
            </div>
          )}
        </div>
      )}

      {loading ? (
        <LoadingSkeleton label="Checking team capacity and unassigned deals..." />
      ) : (
        <>
          {/* Visual Team Capacity Overview */}
          <section className="rounded-xl border border-[#E4E7EC] bg-white p-5">
            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 text-[#0D7A6F]" aria-hidden="true" />
              <h2 className="font-display text-base font-semibold text-[#0E1B2A]">Current team workload</h2>
            </div>
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {reps.map((rep) => {
                const pct = rep.capacity > 0 ? Math.min(100, Math.round((rep.active_assignments / rep.capacity) * 100)) : 100;
                const unavailable = rep.availability !== "available";
                return (
                  <div key={rep.membership_id} className="rounded-lg border border-[#E4E7EC] bg-[#FAF9F6] p-3.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-sm font-semibold text-[#0E1B2A]">{rep.full_name}</div>
                        <div className="text-xs text-[#475569]">
                          {rep.territory_set.map((t) => TERRITORY_LABELS[t] || t).join(", ")} · {rep.skills.join(", ")}
                        </div>
                      </div>
                      {unavailable ? (
                        <StatusChip label="Out of office" tone="risk" />
                      ) : rep.free_slots === 0 ? (
                        <StatusChip label="Full" tone="warn" />
                      ) : (
                        <StatusChip label={`${rep.free_slots} free`} tone="ok" />
                      )}
                    </div>
                    <div className="mt-3 flex items-center gap-2">
                      <div className="h-2 flex-1 overflow-hidden rounded-full bg-[#E4E7EC]">
                        <div
                          className={`h-full rounded-full ${unavailable ? "bg-[#991B1B]" : "bg-[#0D7A6F]"}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <span className="text-xs font-medium text-[#475569]">
                        {rep.active_assignments}/{rep.capacity}
                      </span>
                    </div>
                    {canDecide && (
                      <div className="mt-3 flex items-center justify-between gap-2 border-t border-[#E4E7EC] pt-2.5">
                        <span className="text-[11px] text-[#475569]">
                          {unavailable ? "On leave" : "Available"}
                        </span>
                        {unavailable ? (
                          <Button
                            variant="secondary"
                            size="sm"
                            loading={availabilityBusyId === rep.membership_id}
                            onClick={() => handleAvailabilityUpdate(rep, "available")}
                          >
                            Restore available
                          </Button>
                        ) : (
                          <Button
                            variant="secondary"
                            size="sm"
                            disabled={availabilityBusyId !== null}
                            onClick={() => setPendingLeaveRep(rep)}
                          >
                            Mark on leave
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            {pendingLeaveRep && (
              <div className="mt-4 flex flex-col gap-3 rounded-lg border border-[#F5D08A] bg-[#FEF6E7] p-3.5 sm:flex-row sm:items-center sm:justify-between">
                <div className="text-xs text-[#92400E]">
                  <span className="font-semibold">Confirm leave for {pendingLeaveRep.full_name}:</span>{" "}
                  {pendingLeaveRep.active_assignments} active open{" "}
                  {pendingLeaveRep.active_assignments === 1 ? "opportunity" : "opportunities"} will be ended and moved to{" "}
                  <span className="font-semibold">Reassignment required</span>.
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={availabilityBusyId !== null}
                    onClick={() => setPendingLeaveRep(null)}
                  >
                    Cancel
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    loading={availabilityBusyId === pendingLeaveRep.membership_id}
                    onClick={() => handleAvailabilityUpdate(pendingLeaveRep, "unavailable")}
                  >
                    Confirm leave
                  </Button>
                </div>
              </div>
            )}
          </section>

          {/* Reassignment Required Section */}
          {requeuedOpps.length > 0 && (
            <section className="rounded-xl border border-[#F5D08A] bg-[#FEF6E7]/60 p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-base font-semibold text-[#92400E]">
                    Reassignment required ({requeuedOpps.length})
                  </h2>
                  <p className="text-xs text-[#92400E]/90">
                    Open opportunities returned to the queue after their previous representative went on leave.
                  </p>
                </div>
                <StatusChip label="Owner on leave" tone="warn" hideIcon />
              </div>
              <div className="space-y-2">
                {requeuedOpps.map((opp) => (
                  <div
                    key={opp.id}
                    className="flex flex-col gap-2 rounded-lg border border-[#F5D08A] bg-white p-3.5 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div>
                      <div className="text-sm font-semibold text-[#0E1B2A]">
                        {opp.organization_name} {opp.department ? `· ${opp.department}` : ""}
                      </div>
                      <div className="text-xs text-[#475569]">
                        Previous rep: {opp.previous_owner?.full_name || "Previous owner"} ·{" "}
                        {TERRITORY_LABELS[opp.territory] || opp.territory} · Reason: Representative on leave
                      </div>
                    </div>
                    <StatusChip label={`Priority ${opp.priority_score}`} tone={opp.priority_score >= 70 ? "teal" : "muted"} />
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Unassigned Inquiries Queue */}
          {unassigned.length === 0 ? (
            <EmptyState
              title="All active opportunities are assigned"
              description="Every approved hospital or lab deal currently has a specialist owner. Approve new inquiries from Leads when ready."
              actionLabel="Review Leads"
              onAction={() => onNavigate("leads")}
            />
          ) : (
            <section className="rounded-xl border border-[#E4E7EC] bg-white p-5 space-y-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="font-display text-base font-semibold text-[#0E1B2A]">
                    Inquiries waiting for an owner ({unassigned.length})
                  </h2>
                  <p className="text-xs text-[#475569]">
                    Select the inquiries you want to assign, then review our recommended assignment plan before approving.
                  </p>
                </div>
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-[#E4E7EC] bg-[#FAF9F6] px-3 py-2 text-xs font-medium text-[#0E1B2A]">
                    <input
                      type="checkbox"
                      checked={allowAdjacentTerritory}
                      onChange={(e) => {
                        setAllowAdjacentTerritory(e.target.checked);
                        setPreview(null);
                      }}
                      className="h-4 w-4 accent-[#4F46E5]"
                    />
                    Allow adjacent-territory backup
                  </label>
                  <Button
                    variant="primary"
                    disabled={selectedIds.length === 0}
                    loading={busy}
                    onClick={handlePreview}
                  >
                    <Sparkles className="h-4 w-4" aria-hidden="true" />
                    Preview recommended plan ({selectedIds.length})
                  </Button>
                </div>
              </div>

              <div className="space-y-2">
                {unassigned.map((opp) => {
                  const checked = selectedIds.includes(opp.id);
                  return (
                    <label
                      key={opp.id}
                      className={`flex cursor-pointer flex-col gap-2 rounded-lg border p-3.5 transition-colors sm:flex-row sm:items-center sm:justify-between ${
                        checked ? "border-[#0D7A6F] bg-[#EAF4F2]/40" : "border-[#E4E7EC] bg-white"
                      }`}
                    >
                      <div className="flex items-start gap-3">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            setPreview(null);
                            if (e.target.checked) setSelectedIds((p) => [...p, opp.id]);
                            else setSelectedIds((p) => p.filter((id) => id !== opp.id));
                          }}
                          className="mt-1 h-4 w-4 accent-[#0D7A6F]"
                        />
                        <div>
                          <div className="text-sm font-semibold text-[#0E1B2A]">
                            {opp.organization_name} {opp.department ? `· ${opp.department}` : ""}
                          </div>
                          <div className="text-xs text-[#475569]">
                            {opp.product} · {TERRITORY_LABELS[opp.territory] || opp.territory}
                            {opp.amount ? ` · ${formatCurrency(opp.amount, opp.currency)}` : ""}
                          </div>
                        </div>
                      </div>
                      <StatusChip label={`Priority ${opp.priority_score}`} tone={opp.priority_score >= 70 ? "teal" : "muted"} />
                    </label>
                  );
                })}
              </div>
            </section>
          )}

          {/* Assignment Preview & Comparison */}
          {preview && activePlan && (
            <section className="rounded-xl border border-[#BFE3DC] bg-white p-5 sm:p-6 space-y-5 animate-panel-enter">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <h2 className="font-display text-lg font-semibold text-[#0E1B2A]">
                    Review assignment recommendation
                  </h2>
                  <p className="mt-1 text-sm text-[#475569]">
                    {buildPlainComparisonReason(preview.optimized, preview.greedy)}
                  </p>
                </div>
                {canDecide && <div className="flex flex-wrap gap-2">
                  <Button variant="secondary" type="button" onClick={() => { setRejectOpen(!rejectOpen); setDecisionReason(""); }}>{rejectOpen ? "Cancel rejection" : "Reject plan"}</Button>
                  <Button variant="primary" type="button" loading={busy} disabled={rejectOpen || !activePlan.allocations.length || (hasChanges && decisionReason.trim().length < 3)} onClick={handleCommit}>Approve & notify team</Button>
                </div>}
              </div>
              {canDecide && (rejectOpen || hasChanges) && <div className="crm-edit-form">
                <label>{rejectOpen ? "Reason for rejecting the plan" : "Reason for changing the recommendation"}
                  <input className="crm-select" maxLength={300} value={decisionReason} onChange={(event) => setDecisionReason(event.target.value)} />
                </label>
                {rejectOpen && <Button variant="danger" type="button" loading={busy} disabled={decisionReason.trim().length < 3} onClick={handleReject}>Confirm rejection</Button>}
              </div>}

              {/* Plain-language Plan Picker */}
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <button
                  type="button"
                  onClick={() => changeMode("optimized")}
                  className={`rounded-xl border p-4 text-left transition-colors ${
                    selectedMode === "optimized"
                      ? "border-[#0D7A6F] bg-[#EAF4F2]/50"
                      : "border-[#E4E7EC] bg-[#FAF9F6] hover:border-[#CBD5E1]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-display text-sm font-semibold text-[#0E1B2A]">
                      Best recommended assignment
                    </span>
                    <StatusChip label="Recommended" tone="teal" hideIcon />
                  </div>
                  <p className="mt-1.5 text-xs text-[#475569]">
                    Covers {preview.optimized.metrics.assigned_count} of {preview.optimized.metrics.total_leads} inquiries ·
                    Average match {preview.optimized.metrics.mean_match_score}/100 · Peak load{" "}
                    {preview.optimized.metrics.max_utilization_pct}%
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => changeMode("greedy")}
                  className={`rounded-xl border p-4 text-left transition-colors ${
                    selectedMode === "greedy"
                      ? "border-[#0D7A6F] bg-[#EAF4F2]/50"
                      : "border-[#E4E7EC] bg-[#FAF9F6] hover:border-[#CBD5E1]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-display text-sm font-semibold text-[#0E1B2A]">Standard assignment</span>
                    <StatusChip label="Priority order" tone="muted" hideIcon />
                  </div>
                  <p className="mt-1.5 text-xs text-[#475569]">
                    Covers {preview.greedy.metrics.assigned_count} of {preview.greedy.metrics.total_leads} inquiries ·
                    Average match {preview.greedy.metrics.mean_match_score}/100 · Peak load{" "}
                    {preview.greedy.metrics.max_utilization_pct}%
                  </p>
                </button>
              </div>

              {/* Selected Plan Allocations */}
              <div className="space-y-2.5">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-[#475569]">
                  Proposed owner assignments ({selectedMode === "optimized" ? "Best recommended" : "Standard"})
                </h3>
                {activePlan.allocations.map((alloc) => {
                  const opp = oppMap.get(alloc.opportunity_id);
                  const candidates = (preview.candidates[alloc.opportunity_id] ?? []).filter((candidate) => candidate.eligible);
                  const selected = candidates.find((candidate) => candidate.rep_membership_id === (changes[alloc.opportunity_id] || alloc.rep_membership_id));
                  const rep = reps.find((member) => member.membership_id === (selected?.rep_membership_id || alloc.rep_membership_id));
                  return (
                    <div
                      key={alloc.opportunity_id}
                      className="flex flex-col gap-2 rounded-lg border border-[#E4E7EC] bg-[#FAF9F6] p-3.5 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div>
                        <div className="text-sm font-semibold text-[#0E1B2A]">
                          {opp ? `${opp.organization_name} (${opp.department || opp.product})` : alloc.opportunity_id}
                        </div>
                        <div className="mt-0.5 text-xs text-[#475569]">
                          {(selected?.breakdown || alloc.breakdown).map((b) => `${b.factor}: +${b.points}`).join(" · ")}
                        </div>
                        {rep && <p className="mt-1 text-xs text-[#475569]">{rep.territory_set.join(", ")} · {rep.skills.join(", ")} · {rep.active_assignments}/{rep.capacity} active · {rep.availability}</p>}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {canDecide && candidates.length > 1 ? <select className="crm-select" aria-label={`Reassign ${opp?.organization_name || "opportunity"}`} value={selected?.rep_membership_id || alloc.rep_membership_id} onChange={(event) => {
                          const next = { ...changes };
                          if (event.target.value === alloc.rep_membership_id) delete next[alloc.opportunity_id];
                          else next[alloc.opportunity_id] = event.target.value;
                          setChanges(next);
                        }} disabled={rejectOpen || busy}>{candidates.map((entry) => <option key={entry.rep_membership_id} value={entry.rep_membership_id}>{entry.rep_name}</option>)}</select> : <span className="text-sm font-semibold text-[#0B5B53]">{selected?.rep_name || alloc.rep_name}</span>}
                        {(selected?.backup_coverage ?? alloc.backup_coverage) && (
                          <StatusChip label="Adjacent backup" tone="warn" hideIcon />
                        )}
                        <StatusChip label={`${selected?.match_score ?? alloc.match_score}/100 match`} tone="ok" hideIcon />
                      </div>
                    </div>
                  );
                })}

                {activePlan.unassigned.map((u) => {
                  const opp = oppMap.get(u.opportunity_id);
                  return (
                    <div
                      key={u.opportunity_id}
                      className="flex items-start gap-2.5 rounded-lg border border-[#F5D08A] bg-[#FEF6E7] p-3.5 text-xs text-[#92400E]"
                    >
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      <div>
                        <div className="font-semibold">
                          No available team member matches this request:{" "}
                          {opp ? `${opp.organization_name} (${opp.department || opp.product})` : u.opportunity_id}
                        </div>
                        <p className="mt-0.5">
                          {u.details.length > 0 ? u.details.join(" · ") : "All matching specialists are full or out of office."}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Optional Side-by-Side Comparison */}
              <div className="border-t border-[#F2F4F3] pt-3">
                <button
                  type="button"
                  onClick={() => setShowSideBySide((s) => !s)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0B5B53] hover:underline"
                >
                  {showSideBySide ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                  {showSideBySide ? "Hide side-by-side team load comparison" : "Compare team workload side by side"}
                </button>

                {showSideBySide && (
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-[#E4E7EC] text-[#475569]">
                          <th className="py-2 pr-3 font-medium">Representative</th>
                          <th className="py-2 pr-3 font-medium">Before</th>
                          <th className="py-2 pr-3 font-medium">Best recommended after</th>
                          <th className="py-2 font-medium">Standard after</th>
                        </tr>
                      </thead>
                      <tbody>
                        {preview.optimized.workloads.map((row) => {
                          const gRow = preview.greedy.workloads.find((g) => g.rep_membership_id === row.rep_membership_id);
                          return (
                            <tr key={row.rep_membership_id} className="border-b border-[#F2F4F3]">
                              <td className="py-2 pr-3 font-medium text-[#0E1B2A]">{row.rep_name}</td>
                              <td className="py-2 pr-3 text-[#475569]">
                                {row.active_before}/{row.capacity}
                              </td>
                              <td className="py-2 pr-3 text-[#0B5B53]">
                                {row.active_after}/{row.capacity} ({row.utilization_after_pct}%)
                              </td>
                              <td className="py-2 text-[#475569]">
                                {gRow ? `${gRow.active_after}/${gRow.capacity} (${gRow.utilization_after_pct}%)` : "-"}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
