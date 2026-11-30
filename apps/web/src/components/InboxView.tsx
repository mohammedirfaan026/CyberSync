"use client";

import React, { useCallback, useEffect, useState } from "react";
import { ChevronDown, ChevronUp, Link2, Check, AlertTriangle } from "lucide-react";
import { apiFetch, ApiClientError } from "@/lib/api";
import {
  formatCurrency,
  humanizeLabel,
  INTENT_LABELS,
  LEAD_STATUS_LABELS,
  SEGMENT_LABELS,
  SOURCE_LABELS,
  TERRITORY_LABELS,
} from "@/lib/labels";
import { LeadItem } from "@/lib/types";
import { StatusPill } from "./StatusPill";

interface Props {
  token: string;
  role: string;
  selectedLeadId: string | null;
  onSelectLead: (id: string | null) => void;
  onOpenOpportunity: (oppId: string) => void;
}

export function InboxView({ token, role, selectedLeadId, onSelectLead, onOpenOpportunity }: Props) {
  const [leads, setLeads] = useState<LeadItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [detail, setDetail] = useState<LeadItem | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [showBreakdown, setShowBreakdown] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [actionMessage, setActionMessage] = useState<string | null>(null);

  // Editable review form state
  const [editProduct, setEditProduct] = useState("");
  const [editTerritory, setEditTerritory] = useState("");
  const [editDepartment, setEditDepartment] = useState("");
  const [editSpecialty, setEditSpecialty] = useState("");
  const [overrideReason, setOverrideReason] = useState("");

  const fetchLeads = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = statusFilter !== "all" ? `?status=${encodeURIComponent(statusFilter)}` : "";
      const res = await apiFetch<{ items: LeadItem[] }>(`/v1/leads${qs}`, { token });
      setLeads(res.items);
      if (!selectedLeadId && res.items.length > 0) {
        onSelectLead(res.items[0].id);
      }
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not load leads.");
    } finally {
      setLoading(false);
    }
  }, [token, statusFilter, selectedLeadId, onSelectLead]);

  const fetchDetail = useCallback(
    async (id: string) => {
      setDetailLoading(true);
      setActionMessage(null);
      try {
        const res = await apiFetch<LeadItem>(`/v1/leads/${id}`, { token });
        setDetail(res);
        setEditProduct(res.product || "");
        setEditTerritory(res.territory || "");
        setEditDepartment(res.department || "");
        setEditSpecialty(res.specialty || "");
      } catch (err) {
        setError(err instanceof ApiClientError ? err.message : "Could not load lead details.");
      } finally {
        setDetailLoading(false);
      }
    },
    [token]
  );

  useEffect(() => {
    fetchLeads();
  }, [fetchLeads]);

  useEffect(() => {
    if (selectedLeadId) {
      fetchDetail(selectedLeadId);
    }
  }, [selectedLeadId, fetchDetail]);

  const handleResolve = async (opts: {
    organization_id?: string;
    create_new_organization?: boolean;
    duplicate_action?: string;
    canonical_lead_id?: string;
    reason: string;
    saveFields?: boolean;
  }) => {
    if (!detail) return;
    setActionBusy(true);
    setError(null);
    setActionMessage(null);
    try {
      const corrections: Record<string, string> = {};
      if (opts.saveFields) {
        if (editProduct !== (detail.product || "")) corrections.product = editProduct;
        if (editTerritory !== (detail.territory || "")) corrections.territory = editTerritory;
        if (editDepartment !== (detail.department || "")) corrections.department = editDepartment;
        if (editSpecialty !== (detail.specialty || "")) corrections.specialty = editSpecialty;
      }
      await apiFetch<LeadItem>(`/v1/leads/${detail.id}/resolve`, {
        method: "POST",
        token,
        body: {
          expected_version: detail.version,
          field_corrections: corrections,
          organization_id: opts.organization_id || null,
          create_new_organization: Boolean(opts.create_new_organization),
          duplicate_action: opts.duplicate_action || null,
          canonical_lead_id: opts.canonical_lead_id || null,
          reason: opts.reason,
        },
      });
      await fetchDetail(detail.id);
      await fetchLeads();
      setActionMessage("Saved updates and recalculated score.");
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not save changes.");
    } finally {
      setActionBusy(false);
    }
  };

  const handleQualify = async (overrideDecision?: string) => {
    if (!detail) return;
    setActionBusy(true);
    setError(null);
    setActionMessage(null);
    try {
      const res = await apiFetch<{
        status: string;
        explanation: string;
        opportunity_id: string | null;
      }>(`/v1/leads/${detail.id}/qualify`, {
        method: "POST",
        token,
        body: {
          expected_version: detail.version,
          override_decision: overrideDecision || null,
          override_reason: overrideDecision ? overrideReason : null,
        },
      });
      setActionMessage(res.explanation);
      setOverrideReason("");
      await fetchDetail(detail.id);
      await fetchLeads();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not qualify inquiry.");
    } finally {
      setActionBusy(false);
    }
  };

  const canModify = role === "operations" || role === "manager" || role === "admin";

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-[#0F172A]">Inquiries & review queue</h1>
          <p className="text-sm text-[#475569]">
            Check incoming inquiries, resolve possible hospital matches, and approve high-fit leads for sales.
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {[
            { id: "all", label: "All" },
            { id: "review", label: "Needs check" },
            { id: "ready", label: "Ready" },
            { id: "qualified", label: "Approved" },
            { id: "nurture", label: "Keep in touch" },
            { id: "duplicate", label: "Merged repeats" },
          ].map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setStatusFilter(f.id)}
              className={`min-h-[38px] rounded-lg px-3 text-xs font-medium ${
                statusFilter === f.id
                  ? "bg-[#0F766E] text-white"
                  : "border border-[#E2E8F0] bg-white text-[#475569] hover:bg-[#F8FAFC]"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-[#FECDD3] bg-[#FFF1F2] p-3 text-sm text-[#9F1239]" role="alert">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left List */}
        <div className="lg:col-span-5 rounded-xl border border-[#E2E8F0] bg-white overflow-hidden">
          {loading ? (
            <div className="p-6 text-sm text-[#475569]">Loading inquiries...</div>
          ) : leads.length === 0 ? (
            <div className="p-6 text-sm text-[#475569]">
              No inquiries match this filter. Try switching filters or adding a new inquiry.
            </div>
          ) : (
            <div className="divide-y divide-[#E2E8F0] max-h-[680px] overflow-y-auto">
              {leads.map((ld) => {
                const st = LEAD_STATUS_LABELS[ld.status] || { label: ld.status, tone: "muted" as const };
                const active = selectedLeadId === ld.id;
                return (
                  <button
                    key={ld.id}
                    type="button"
                    onClick={() => onSelectLead(ld.id)}
                    className={`w-full text-left p-4 transition-colors hover:bg-[#F8FAFC] ${
                      active ? "bg-[#F0FDFA] border-l-4 border-l-[#0F766E]" : ""
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="font-semibold text-sm text-[#0F172A]">
                        {ld.organization_name || ld.contact_name || "Unlisted organization"}
                      </div>
                      <StatusPill label={st.label} tone={st.tone} />
                    </div>
                    <div className="mt-1 text-xs text-[#475569]">
                      {ld.department ? `${ld.department} · ` : ""}
                      {ld.product || "Product not listed"}
                    </div>
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[#475569]">
                      <span>{humanizeLabel(SOURCE_LABELS, ld.source)}</span>
                      <span className="tabular-nums font-semibold text-[#0F172A]">
                        {ld.priority_score !== null ? `Score ${ld.priority_score}/100` : "Not scored"}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Right Detail Panel */}
        <div className="lg:col-span-7">
          {!detail && !detailLoading ? (
            <div className="rounded-xl border border-[#E2E8F0] bg-white p-8 text-sm text-[#475569]">
              Select an inquiry on the left to inspect its details, sources, and score.
            </div>
          ) : detailLoading || !detail ? (
            <div className="rounded-xl border border-[#E2E8F0] bg-white p-8 text-sm text-[#475569]">
              Loading inquiry details...
            </div>
          ) : (
            <div className="rounded-xl border border-[#E2E8F0] bg-white p-5 space-y-5">
              {/* Shared Header */}
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E2E8F0] pb-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-lg font-semibold text-[#0F172A]">
                      {detail.organization_name || "Unmatched organization"}
                    </h2>
                    <StatusPill
                      label={(LEAD_STATUS_LABELS[detail.status] || { label: detail.status }).label}
                      tone={(LEAD_STATUS_LABELS[detail.status] || { tone: "muted" as const }).tone}
                    />
                  </div>
                  <p className="mt-1 text-sm text-[#475569]">
                    {detail.department || "Department not listed"} · {detail.product || "Product not listed"} ·{" "}
                    {humanizeLabel(TERRITORY_LABELS, detail.territory, "Region not set")}
                  </p>
                  <p className="mt-0.5 text-xs text-[#475569]">
                    From {humanizeLabel(SOURCE_LABELS, detail.source)}
                    {detail.external_id ? ` (Ref: ${detail.external_id})` : ""} · Contact:{" "}
                    {detail.contact_name || "Not listed"}
                  </p>
                </div>
                {detail.opportunity_id && (
                  <button
                    type="button"
                    onClick={() => onOpenOpportunity(detail.opportunity_id!)}
                    className="min-h-[40px] rounded-lg bg-[#0F766E] px-4 text-xs font-medium text-white hover:bg-[#0D645D]"
                  >
                    Open Active Deal
                  </button>
                )}
              </div>

              {actionMessage && (
                <div className="flex items-center gap-2 rounded-lg border border-[#A7F3D0] bg-[#ECFDF5] px-3 py-2 text-sm text-[#065F46]">
                  <Check className="h-4 w-4 shrink-0" />
                  <span>{actionMessage}</span>
                </div>
              )}

              {/* Duplicate link banner if merged */}
              {detail.status === "duplicate" && detail.canonical_lead_id && (
                <div className="rounded-lg border border-[#99F6E4] bg-[#F0FDFA] p-3 text-sm text-[#115E59] flex items-center justify-between gap-2">
                  <span>This repeat inquiry is linked to its primary record so no duplicate outreach happens.</span>
                  <button
                    type="button"
                    onClick={() => onSelectLead(detail.canonical_lead_id)}
                    className="font-semibold underline"
                  >
                    View primary inquiry
                  </button>
                </div>
              )}

              {/* Two clear score tiles */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3.5">
                  <div className="text-xs font-medium text-[#475569]">Urgency & Fit Score</div>
                  <div className="mt-1 flex items-baseline gap-2">
                    <span className="text-2xl font-bold tabular-nums text-[#0F172A]">
                      {detail.priority_score !== null ? detail.priority_score : "—"}
                    </span>
                    <span className="text-xs text-[#475569]">/ 100</span>
                    {detail.priority_band && (
                      <StatusPill
                        label={`${detail.priority_band} priority`}
                        tone={detail.priority_band === "high" ? "ok" : detail.priority_band === "medium" ? "warn" : "muted"}
                      />
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowBreakdown(!showBreakdown)}
                    className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-[#0F766E] hover:underline"
                  >
                    {showBreakdown ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                    {showBreakdown ? "Hide score calculation" : "See how this score adds up"}
                  </button>
                </div>

                <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3.5">
                  <div className="text-xs font-medium text-[#475569]">Profile Completeness</div>
                  <div className="mt-1 flex items-baseline gap-2">
                    <span className="text-2xl font-bold tabular-nums text-[#0F172A]">
                      {detail.confidence_score !== null ? `${Math.round(detail.confidence_score)}%` : "—"}
                    </span>
                    <span className="text-xs text-[#475569]">verified details</span>
                  </div>
                  <div className="mt-2 text-xs text-[#475569]">
                    {detail.confidence_breakdown?.gaps && detail.confidence_breakdown.gaps.length > 0
                      ? `Missing: ${detail.confidence_breakdown.gaps.join(", ")}`
                      : "All required routing details are present."}
                  </div>
                </div>
              </div>

              {/* Expandable Factor Breakdown */}
              {showBreakdown && detail.score_breakdown && (
                <div className="rounded-lg border border-[#E2E8F0] p-4 space-y-2">
                  <div className="text-xs font-semibold text-[#0F172A]">
                    Score breakdown ({humanizeLabel(SEGMENT_LABELS, detail.segment)} rules)
                  </div>
                  <div className="space-y-1.5">
                    {detail.score_breakdown.contributions.map((c) => (
                      <div key={c.key} className="flex items-center justify-between text-xs border-b border-[#F1F5F9] pb-1">
                        <div>
                          <span className="font-medium text-[#0F172A]">{c.label}</span>{" "}
                          <span className="text-[#475569]">({c.source})</span>
                        </div>
                        <div className="tabular-nums font-medium text-[#0F172A]">
                          +{c.points} / {c.weight}
                        </div>
                      </div>
                    ))}
                  </div>
                  <p className="text-[11px] text-[#475569]">
                    Note: Doctor prescribing volume is never used in scoring per industry compliance policy.
                  </p>
                </div>
              )}

              {/* Identity & Multi-Department Check */}
              {detail.identity_check && (
                <div className="space-y-3">
                  {detail.identity_check.existing_open_opportunities.length > 0 && (
                    <div className="rounded-lg border border-[#FDE68A] bg-[#FFFBEB] p-3.5 text-sm text-[#92400E] space-y-1">
                      <div className="font-semibold flex items-center gap-1.5">
                        <AlertTriangle className="h-4 w-4" />
                        Another department at this hospital already has an open deal
                      </div>
                      {detail.identity_check.existing_open_opportunities.map((o) => (
                        <div key={o.opportunity_id} className="text-xs flex items-center justify-between">
                          <span>
                            {o.department || "General"} ({o.product}) · Stage: {o.stage}
                          </span>
                          <button
                            type="button"
                            onClick={() => onOpenOpportunity(o.opportunity_id)}
                            className="font-semibold underline"
                          >
                            View existing deal
                          </button>
                        </div>
                      ))}
                      <p className="text-xs">
                        Separate hospital departments stay independent unless you manually link them as the same inquiry.
                      </p>
                    </div>
                  )}

                  {/* Possible Organization Match */}
                  {!detail.organization_id && detail.identity_check.organization_candidates.length > 0 && canModify && (
                    <div className="rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] p-3.5 space-y-2">
                      <div className="text-sm font-semibold text-[#0F172A]">Possible hospital match found</div>
                      {detail.identity_check.organization_candidates.slice(0, 2).map((cand) => (
                        <div key={cand.organization_id} className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#E2E8F0] bg-white p-2.5 text-xs">
                          <div>
                            <div className="font-semibold text-[#0F172A]">
                              {cand.canonical_name} ({cand.city})
                            </div>
                            <div className="text-[#475569]">{cand.reason}</div>
                          </div>
                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={() =>
                              handleResolve({
                                organization_id: cand.organization_id,
                                reason: `Linked to ${cand.canonical_name} (${cand.reason})`,
                              })
                            }
                            className="min-h-[36px] inline-flex items-center gap-1 rounded-md bg-[#0F766E] px-3 font-medium text-white hover:bg-[#0D645D]"
                          >
                            <Link2 className="h-3.5 w-3.5" />
                            Use this hospital
                          </button>
                        </div>
                      ))}
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() =>
                          handleResolve({
                            create_new_organization: true,
                            reason: "Confirmed as a separate new organization",
                          })
                        }
                        className="text-xs font-medium text-[#475569] underline"
                      >
                        No, create a new hospital record instead
                      </button>
                    </div>
                  )}

                  {/* Possible Duplicate Inquiry */}
                  {detail.status !== "duplicate" && detail.identity_check.duplicate_lead_candidates.length > 0 && canModify && (
                    <div className="rounded-lg border border-[#FECDD3] bg-[#FFF1F2] p-3.5 space-y-2">
                      <div className="text-sm font-semibold text-[#9F1239]">Possible duplicate inquiry detected</div>
                      {detail.identity_check.duplicate_lead_candidates.map((dup) => (
                        <div key={dup.lead_id} className="flex flex-wrap items-center justify-between gap-2 rounded bg-white p-2.5 text-xs border border-[#FECDD3]">
                          <div>
                            <div className="font-semibold text-[#0F172A]">
                              {dup.department || "Unspecified"} · {dup.product} ({dup.source})
                            </div>
                            <div className="text-[#475569]">{dup.reason}</div>
                          </div>
                          <div className="flex gap-2">
                            <button
                              type="button"
                              disabled={actionBusy}
                              onClick={() =>
                                handleResolve({
                                  duplicate_action: "link_duplicate",
                                  canonical_lead_id: dup.lead_id,
                                  reason: dup.reason,
                                })
                              }
                              className="min-h-[36px] rounded bg-[#9F1239] px-3 font-medium text-white"
                            >
                              Link as repeat
                            </button>
                            <button
                              type="button"
                              disabled={actionBusy}
                              onClick={() =>
                                handleResolve({
                                  duplicate_action: "keep_separate",
                                  reason: "Verified as separate buying decision",
                                })
                              }
                              className="min-h-[36px] rounded border border-[#CBD5E1] px-3 font-medium text-[#0F172A]"
                            >
                              Keep separate
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Quick Edit & Evidence Side-by-Side */}
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="rounded-lg border border-[#E2E8F0] p-3.5 space-y-3">
                  <div className="text-xs font-semibold text-[#0F172A]">Verify or fill missing details</div>
                  <div className="space-y-2.5 text-xs">
                    <label className="block">
                      <span className="text-[#475569]">Department</span>
                      <input
                        value={editDepartment}
                        disabled={!canModify}
                        onChange={(e) => setEditDepartment(e.target.value)}
                        placeholder="e.g. Medical Oncology"
                        className="mt-1 w-full rounded border border-[#CBD5E1] px-2.5 py-1.5 text-xs"
                      />
                    </label>
                    <label className="block">
                      <span className="text-[#475569]">Clinician Specialty (stays blank if unknown)</span>
                      <input
                        value={editSpecialty}
                        disabled={!canModify}
                        onChange={(e) => setEditSpecialty(e.target.value)}
                        placeholder="Unknown"
                        className="mt-1 w-full rounded border border-[#CBD5E1] px-2.5 py-1.5 text-xs"
                      />
                    </label>
                    <label className="block">
                      <span className="text-[#475569]">Product</span>
                      <select
                        value={editProduct}
                        disabled={!canModify}
                        onChange={(e) => setEditProduct(e.target.value)}
                        className="mt-1 w-full rounded border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-xs"
                      >
                        <option value="">Not selected</option>
                        <option value="OncoTrace Diagnostic Suite">OncoTrace Diagnostic Suite</option>
                        <option value="OncoScreen NGS Panel">OncoScreen NGS Panel</option>
                        <option value="Targeted Biologic Support">Targeted Biologic Support</option>
                        <option value="Automated Hematology Analyzer">Automated Hematology Analyzer</option>
                        <option value="ImmunoPulse Reagent Pack">ImmunoPulse Reagent Pack</option>
                        <option value="CardioFlow Biomarker Assay">CardioFlow Biomarker Assay</option>
                        <option value="OncoVax Cold-Chain Kit">OncoVax Cold-Chain Kit</option>
                      </select>
                    </label>
                    <label className="block">
                      <span className="text-[#475569]">Region / Territory</span>
                      <select
                        value={editTerritory}
                        disabled={!canModify}
                        onChange={(e) => setEditTerritory(e.target.value)}
                        className="mt-1 w-full rounded border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-xs"
                      >
                        <option value="">Not selected</option>
                        <option value="BLR-CENTRAL">Bengaluru Central</option>
                        <option value="BLR-SOUTH">Bengaluru South</option>
                        <option value="KA-SOUTH">Mysuru & South Karnataka</option>
                        <option value="TS-HYD">Hyderabad & Telangana</option>
                        <option value="MH-WEST">Pune & Western Region</option>
                      </select>
                    </label>
                    {canModify && (
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() =>
                          handleResolve({
                            saveFields: true,
                            reason: "Updated missing or corrected inquiry fields",
                          })
                        }
                        className="min-h-[38px] w-full rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] font-medium text-[#0F172A] hover:bg-[#EEF2F6]"
                      >
                        Save Edits & Recalculate
                      </button>
                    )}
                  </div>
                </div>

                {/* Source Evidence */}
                <div className="rounded-lg border border-[#E2E8F0] p-3.5 space-y-2">
                  <div className="text-xs font-semibold text-[#0F172A]">Where these details came from</div>
                  {detail.raw_source_preview && (
                    <pre className="max-h-32 overflow-y-auto whitespace-pre-wrap rounded bg-[#F8FAFC] p-2 text-[11px] text-[#334155] border border-[#E2E8F0]">
                      {detail.raw_source_preview}
                    </pre>
                  )}
                  <div className="max-h-40 overflow-y-auto space-y-1.5">
                    {(detail.evidence || []).map((ev) => (
                      <div key={ev.id} className="rounded border border-[#F1F5F9] bg-[#F8FAFC] px-2.5 py-1.5 text-[11px]">
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-[#0F172A]">{ev.field_name.replace(/_/g, " ")}</span>
                          <span className="text-[#475569]">{ev.page_row_span || ev.extraction_method}</span>
                        </div>
                        <div className="text-[#334155] truncate">{ev.observed_text}</div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Qualification Actions */}
              {canModify && detail.status !== "qualified" && detail.status !== "duplicate" && (
                <div className="border-t border-[#E2E8F0] pt-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="text-xs text-[#475569]">
                      Request: <strong>{humanizeLabel(INTENT_LABELS, detail.intent)}</strong> · Value:{" "}
                      <strong>{formatCurrency(detail.estimated_value, detail.currency)}</strong>
                    </div>
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => handleQualify()}
                      className="min-h-[44px] rounded-lg bg-[#0F766E] px-5 text-sm font-medium text-white hover:bg-[#0D645D] disabled:opacity-50"
                    >
                      Score & Approve for Sales
                    </button>
                  </div>

                  {/* Optional Manager Override */}
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center rounded-lg bg-[#F8FAFC] p-3 border border-[#E2E8F0]">
                    <input
                      value={overrideReason}
                      onChange={(e) => setOverrideReason(e.target.value)}
                      placeholder="Optional override reason (e.g., Executive referral, approve despite gap)..."
                      className="flex-1 rounded border border-[#CBD5E1] bg-white px-3 py-1.5 text-xs"
                    />
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={actionBusy || !overrideReason.trim()}
                        onClick={() => handleQualify("qualified")}
                        className="min-h-[36px] rounded border border-[#0F766E] px-3 text-xs font-medium text-[#0F766E] disabled:opacity-40"
                      >
                        Force Approve
                      </button>
                      <button
                        type="button"
                        disabled={actionBusy || !overrideReason.trim()}
                        onClick={() => handleQualify("nurture")}
                        className="min-h-[36px] rounded border border-[#CBD5E1] px-3 text-xs font-medium text-[#475569] disabled:opacity-40"
                      >
                        Send to Keep-in-Touch
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
