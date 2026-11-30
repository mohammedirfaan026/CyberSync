"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  GitMerge,
  Lightbulb,
  Plus,
  Search,
  Sparkles,
  Upload,
} from "lucide-react";
import { apiFetch, ApiClientError } from "@/lib/api";
import {
  buildCounterfactualInsight,
  buildWhyThisMatters,
  formatCurrency,
  formatKey,
  formatShortDate,
  INTENT_LABELS,
  LEAD_STATUS_LABELS,
  SEGMENT_LABELS,
  SOURCE_LABELS,
  TERRITORY_LABELS,
  URGENCY_LABELS,
} from "@/lib/labels";
import { LeadItem } from "@/lib/types";
import { NavDestination } from "./AppShell";
import { Button } from "./ui/Button";
import { Drawer } from "./ui/Drawer";
import { PageHeader } from "./ui/PageHeader";
import { EmptyState, ErrorState, LoadingSkeleton, NoPermissionState } from "./ui/StateViews";
import { ChipTone, StatusChip } from "./ui/StatusChip";

interface Props {
  token: string;
  role: string;
  selectedLeadId: string | null;
  onSelectLead: (leadId: string | null) => void;
  onOpenOpportunity: (oppId: string) => void;
  onNavigate: (tab: NavDestination) => void;
  onDataChanged: () => void;
}

const SAMPLE_CSV = `source,external_id,organization_name,contact_name,email,phone,city,territory,segment,department,product,therapy_area,intent,urgency,estimated_value,currency,consent_email,consent_phone,notes
conference,CONF-BLR-ONCO-001,Apex Oncology & Multispecialty Hospital,Dr. Nandini Deshpande,n.deshpande@apexhospital.in,+91-9845100401,Bengaluru,BLR-CENTRAL,hospital,Medical Oncology,OncoTrace Diagnostic Suite,Oncology,quotation_request,immediate,2850000,INR,true,true,Conference booth inquiry from Medical Oncology wing
conference,CONF-BLR-ONCO-001,Apex Oncology & Multispecialty Hospital,Dr. Nandini Deshpande,n.deshpande@apexhospital.in,+91-9845100401,Bengaluru,BLR-CENTRAL,hospital,Medical Oncology,OncoTrace Diagnostic Suite,Oncology,quotation_request,immediate,2850000,INR,true,true,Repeated spreadsheet row to demonstrate duplicate detection
website,,Unlisted Inquiry,,,,Bengaluru,BLR-CENTRAL,hospital,,,,product_inquiry,exploratory,0,INR,false,false,Incomplete row missing contact and organization name`;

const SAMPLE_TXT = `INDIA ONCOLOGY & DIAGNOSTICS SUMMIT - LEAD REGISTRATION
Event Reference: CONF-BLR-ONCO-001
Organization: Apex Oncology & Multispecialty Hospital
City: Bengaluru
Territory: BLR-CENTRAL
Segment: hospital
Department: Medical Oncology
Contact Name: Dr. Nandini Deshpande
Email: n.deshpande@apexhospital.in
Phone: +91-9845100401
Product Interest: OncoTrace Diagnostic Suite
Therapy Area: Oncology
Request Type: quotation_request
Urgency: immediate
Estimated Deal Value: 2850000 INR
Consent Email: yes
Consent Phone: yes
Notes: Looking for an oncology diagnostics discussion and quotation for the medical oncology wing.`;

function leadTone(status: string): ChipTone {
  if (status === "qualified") return "ok";
  if (status === "ready") return "teal";
  if (status === "review") return "warn";
  if (status === "merged_duplicate") return "muted";
  return "muted";
}

function priorityTone(band: string | null): { label: string; tone: ChipTone } {
  const normalized = (band || "").toLowerCase();
  if (normalized === "high") return { label: "High priority", tone: "teal" };
  if (normalized === "medium") return { label: "Medium priority", tone: "warn" };
  return { label: "Standard", tone: "muted" };
}

export function LeadsView({
  token,
  role,
  selectedLeadId,
  onSelectLead,
  onOpenOpportunity,
  onNavigate,
  onDataChanged,
}: Props) {
  const [leads, setLeads] = useState<LeadItem[]>([]);
  const [detail, setDetail] = useState<LeadItem | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [query, setQuery] = useState("");
  const [recordTab, setRecordTab] = useState<"overview" | "review">("overview");
  const [loadingList, setLoadingList] = useState(true);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [evidenceOpen, setEvidenceOpen] = useState(false);

  // Edit / complete missing details form
  const [editForm, setEditForm] = useState({
    organization_name: "",
    contact_name: "",
    department: "",
    product: "",
    intent: "",
    urgency: "",
    estimated_value: "",
  });

  // Intake drawer state
  const [intakeOpen, setIntakeOpen] = useState(false);
  const [intakeTab, setIntakeTab] = useState<"quick" | "file" | "csv">("quick");
  const [intakeBusy, setIntakeBusy] = useState(false);
  const [intakeError, setIntakeError] = useState<string | null>(null);
  const [intakeSuccess, setIntakeSuccess] = useState<string | null>(null);
  const [quickForm, setQuickForm] = useState({
    source: "conference",
    external_id: "",
    organization_name: "",
    contact_name: "",
    email: "",
    phone: "",
    city: "Bengaluru",
    territory: "BLR-CENTRAL",
    segment: "hospital",
    department: "",
    product: "OncoTrace Diagnostic Suite",
    intent: "quotation_request",
    urgency: "immediate",
    estimated_value: "",
    consent_email: true,
    consent_phone: true,
    notes: "",
  });
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadSource, setUploadSource] = useState("conference");
  const [csvText, setCsvText] = useState("");
  const [csvSummary, setCsvSummary] = useState<string | null>(null);

  const loadList = useCallback(async () => {
    if (role === "leadership") {
      setLoadingList(false);
      return;
    }
    setLoadingList(true);
    setError(null);
    try {
      const res = await apiFetch<{ items: LeadItem[] }>("/v1/leads", { token });
      setLeads(res.items);
      if (res.items.length > 0 && (!selectedLeadId || !res.items.some((l) => l.id === selectedLeadId))) {
        onSelectLead(res.items[0].id);
      }
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not load inquiries.");
    } finally {
      setLoadingList(false);
    }
  }, [token, role, selectedLeadId, onSelectLead]);

  const loadDetail = useCallback(
    async (id: string) => {
      if (role === "leadership") return;
      setLoadingDetail(true);
      try {
        const res = await apiFetch<LeadItem>(`/v1/leads/${id}`, { token });
        setDetail(res);
        setEditForm({
          organization_name: res.organization_name || res.raw_organization_name || "",
          contact_name: res.contact_name || "",
          department: res.department || "",
          product: res.product || "",
          intent: res.intent || "product_inquiry",
          urgency: res.urgency || "this_quarter",
          estimated_value: res.estimated_value ? String(res.estimated_value) : "",
        });
      } catch (err) {
        setError(err instanceof ApiClientError ? err.message : "Could not load inquiry details.");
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
    if (selectedLeadId && role !== "leadership") {
      loadDetail(selectedLeadId);
    } else {
      setDetail(null);
    }
  }, [selectedLeadId, role, loadDetail]);

  const filteredLeads = useMemo(() => {
    return leads.filter((l) => {
      if (statusFilter !== "all" && l.status !== statusFilter) return false;
      if (query.trim()) {
        const q = query.toLowerCase();
        const hay = `${l.organization_name || ""} ${l.raw_organization_name || ""} ${l.department || ""} ${l.product || ""} ${l.contact_name || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [leads, statusFilter, query]);

  const handleResolve = async (action: string, extra?: Record<string, unknown>) => {
    if (!detail) return;
    setBusy(true);
    setNotice(null);
    setError(null);
    try {
      await apiFetch(`/v1/leads/${detail.id}/resolve`, {
        method: "POST",
        token,
        body: {
          action,
          expected_version: detail.version,
          reason: "Updated from PharmaLead review workspace",
          ...extra,
        },
      });
      setNotice("Inquiry details updated and scored.");
      await Promise.all([loadList(), loadDetail(detail.id)]);
      onDataChanged();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not update inquiry.");
    } finally {
      setBusy(false);
    }
  };

  const handleApproveForSales = async () => {
    if (!detail) return;
    setBusy(true);
    setNotice(null);
    setError(null);
    try {
      const res = await apiFetch<{ opportunity: { id: string } }>(`/v1/leads/${detail.id}/qualify`, {
        method: "POST",
        token,
        body: { expected_version: detail.version },
      });
      setNotice("Approved for sales. Opening the opportunity workspace now.");
      await loadList();
      onDataChanged();
      onOpenOpportunity(res.opportunity.id);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not approve this inquiry for sales.");
    } finally {
      setBusy(false);
    }
  };

  // Intake actions
  const submitQuickEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    setIntakeBusy(true);
    setIntakeError(null);
    setIntakeSuccess(null);
    try {
      const res = await apiFetch<{ lead_id: string; outcome: string }>("/v1/leads", {
        method: "POST",
        token,
        body: {
          ...quickForm,
          external_id: quickForm.external_id.trim() || null,
          estimated_value: quickForm.estimated_value ? Number(quickForm.estimated_value) : null,
        },
      });
      setIntakeSuccess(
        res.outcome === "merged_duplicate"
          ? "Repeat submission detected and merged into the existing inquiry."
          : "New inquiry saved and scored."
      );
      await loadList();
      onSelectLead(res.lead_id);
      onDataChanged();
    } catch (err) {
      setIntakeError(err instanceof ApiClientError ? err.message : "Could not save inquiry.");
    } finally {
      setIntakeBusy(false);
    }
  };

  const submitFileUpload = async (fileToUpload?: File) => {
    const f = fileToUpload || selectedFile;
    if (!f) return;
    setIntakeBusy(true);
    setIntakeError(null);
    setIntakeSuccess(null);
    try {
      const fd = new FormData();
      fd.append("file", f);
      fd.append("source", uploadSource);
      const res = await apiFetch<{ lead: LeadItem }>("/v1/evidence/uploads", {
        method: "POST",
        token,
        body: fd,
        isFormData: true,
      });
      setIntakeSuccess(`Read details from "${f.name}" and added inquiry.`);
      await loadList();
      onSelectLead(res.lead.id);
      onDataChanged();
    } catch (err) {
      setIntakeError(err instanceof ApiClientError ? err.message : "Could not process attachment.");
    } finally {
      setIntakeBusy(false);
    }
  };

  const submitCsv = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!csvText.trim()) return;
    setIntakeBusy(true);
    setIntakeError(null);
    setCsvSummary(null);
    try {
      const res = await apiFetch<{
        result: { total_rows: number; counts: Record<string, number> };
      }>("/v1/imports", {
        method: "POST",
        token,
        body: { csv_text: csvText, default_source: "conference" },
      });
      const countsText = Object.entries(res.result.counts)
        .map(([k, v]) => `${v} ${formatKey(k).toLowerCase()}`)
        .join(", ");
      setCsvSummary(`Processed ${res.result.total_rows} spreadsheet rows: ${countsText}.`);
      await loadList();
      onDataChanged();
    } catch (err) {
      setIntakeError(err instanceof ApiClientError ? err.message : "Spreadsheet import failed.");
    } finally {
      setIntakeBusy(false);
    }
  };

  if (role === "leadership") {
    return (
      <div className="space-y-4">
        <PageHeader title="Leads" subtitle="Inbound inquiry intake and duplicate verification" />
        <NoPermissionState
          roleLabel="Leadership"
          explanation="Executive accounts see aggregate funnel counts, source conversion, and territory metrics without individual buyer intake records."
          actionLabel="Open Insights"
          onAction={() => onNavigate("insights")}
        />
      </div>
    );
  }

  const isManagerOrOps = role === "manager" || role === "operations" || role === "admin";
  const whySummary = detail ? buildWhyThisMatters(detail) : "";
  const whyPoints = detail?.score_breakdown?.contributions
    ? detail.score_breakdown.contributions
        .filter((c) => c.points > 0)
        .slice(0, 4)
        .map((c) => `${c.label}: +${c.points} points`)
    : [];
  const counterfactual = detail ? buildCounterfactualInsight(detail) : null;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Leads"
        subtitle="Verify new healthcare inquiries, catch duplicate requests safely, and approve ready deals for sales."
        actions={
          <>
            <a
              href="/inquiry"
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-4 text-sm font-medium text-[#0E1B2A] hover:bg-[#F2F4F3]"
            >
              Public form
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
            <Button variant="primary" onClick={() => setIntakeOpen(true)}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              Add inquiry
            </Button>
          </>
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

      {/* Search + filter strip */}
      <div className="flex flex-col gap-3 rounded-xl border border-[#E4E7EC] bg-white p-3.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#475569]" aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search hospital, department, contact, or product..."
            className="min-h-[40px] w-full rounded-lg border border-[#CBD5E1] bg-[#FAF9F6] pr-3 pl-9 text-sm text-[#0E1B2A] placeholder:text-[#64748B]"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {[
            { id: "all", label: "All" },
            { id: "review", label: "Needs review" },
            { id: "ready", label: "Ready for sales" },
            { id: "qualified", label: "Approved" },
            { id: "nurture", label: "Follow up later" },
          ].map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setStatusFilter(f.id)}
              className={`min-h-[36px] rounded-lg border px-3 text-xs font-medium transition-colors ${
                statusFilter === f.id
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
        <LoadingSkeleton label="Loading inquiries..." />
      ) : filteredLeads.length === 0 ? (
        <EmptyState
          title="No inquiries match this view"
          description="Try clearing your search filter or add a new hospital or laboratory inquiry."
          actionLabel="Add inquiry"
          onAction={() => setIntakeOpen(true)}
        />
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Lead List */}
          <div className="space-y-2.5 lg:col-span-5">
            {filteredLeads.map((item) => {
              const active = detail?.id === item.id;
              const prio = priorityTone(item.priority_band);
              const statusMeta = LEAD_STATUS_LABELS[item.status] || { label: formatKey(item.status), tone: "muted" as ChipTone };
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectLead(item.id)}
                  className={`w-full rounded-xl border p-4 text-left transition-colors ${
                    active
                      ? "border-[#0D7A6F] bg-[#EAF4F2]/40 shadow-[0_1px_2px_rgba(13,122,111,0.08)]"
                      : "border-[#E4E7EC] bg-white hover:border-[#CBD5E1]"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-display text-sm font-semibold text-[#0E1B2A]">
                        {item.organization_name || item.raw_organization_name || "Unlisted organization"}
                      </div>
                      <div className="mt-0.5 text-xs text-[#475569]">
                        {item.department || "Department needed"} · {item.product || "Product needed"}
                      </div>
                    </div>
                    <StatusChip label={statusMeta.label} tone={statusMeta.tone} />
                  </div>
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[#475569]">
                    <StatusChip label={prio.label} tone={prio.tone} hideIcon />
                    <span>
                      {SOURCE_LABELS[item.source] || formatKey(item.source)} · {formatShortDate(item.origin_time)}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Lead Record Workspace */}
          <div className="lg:col-span-7">
            {loadingDetail || !detail ? (
              <LoadingSkeleton label="Loading inquiry details..." />
            ) : (
              <div className="space-y-4 rounded-xl border border-[#E4E7EC] bg-white p-5 sm:p-6">
                {/* Clean Record Header */}
                <div className="flex flex-col gap-4 border-b border-[#F2F4F3] pb-4 sm:flex-row sm:items-start sm:justify-between">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusChip
                        label={(LEAD_STATUS_LABELS[detail.status] || { label: formatKey(detail.status) }).label}
                        tone={(LEAD_STATUS_LABELS[detail.status] || { tone: leadTone(detail.status) }).tone}
                      />
                      <StatusChip
                        label={priorityTone(detail.priority_band).label}
                        tone={priorityTone(detail.priority_band).tone}
                      />
                    </div>
                    <h2 className="mt-2 font-display text-xl font-semibold text-[#0E1B2A]">
                      {detail.organization_name || detail.raw_organization_name || "Unnamed organization"}
                    </h2>
                    <p className="mt-1 text-sm text-[#475569]">
                      {detail.department || "Department not confirmed"} · {detail.city || detail.territory || "Region needed"}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {detail.opportunity_id ? (
                      <Button variant="primary" onClick={() => onOpenOpportunity(detail.opportunity_id!)}>
                        Open opportunity
                      </Button>
                    ) : isManagerOrOps && detail.status !== "merged_duplicate" ? (
                      <Button variant="primary" loading={busy} onClick={handleApproveForSales}>
                        Approve for sales
                      </Button>
                    ) : null}
                    <Button variant="secondary" onClick={() => setEvidenceOpen(true)}>
                      <FileText className="h-4 w-4" aria-hidden="true" />
                      Evidence ({detail.evidence?.length ?? 0})
                    </Button>
                  </div>
                </div>

                {/* Duplicate & Hospital Department Separation Alerts */}
                {detail.identity_check && detail.identity_check.duplicate_lead_candidates.length > 0 && (
                  <div className="rounded-xl border border-[#F5D08A] bg-[#FEF6E7] p-4">
                    <div className="flex items-start gap-2.5">
                      <GitMerge className="mt-0.5 h-4 w-4 shrink-0 text-[#92400E]" aria-hidden="true" />
                      <div className="flex-1 text-xs text-[#92400E]">
                        <div className="font-semibold">Possible duplicate inquiry detected</div>
                        <p className="mt-1">
                          Another open inquiry matches this department and contact ({detail.identity_check.duplicate_lead_candidates[0].reason}).
                        </p>
                        {isManagerOrOps && detail.status !== "merged_duplicate" && (
                          <div className="mt-2.5">
                            <Button
                              variant="secondary"
                              size="sm"
                              loading={busy}
                              onClick={() =>
                                handleResolve("link_duplicate", {
                                  target_lead_id: detail.identity_check!.duplicate_lead_candidates[0].lead_id,
                                })
                              }
                            >
                              Merge as repeat inquiry
                            </Button>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {detail.identity_check &&
                  detail.identity_check.existing_open_opportunities.some((o) => !o.same_department) && (
                    <div className="rounded-xl border border-[#BFE3DC] bg-[#EAF4F2]/60 p-3.5 text-xs text-[#0B5B53]">
                      <div className="font-semibold">Separate department inquiry</div>
                      <p className="mt-0.5">
                        This hospital already has an open deal in{" "}
                        {detail.identity_check.existing_open_opportunities
                          .filter((o) => !o.same_department)
                          .map((o) => o.department || o.product)
                          .join(", ")}
                        . Keeping this department separate protects distinct buying teams.
                      </p>
                    </div>
                  )}

                {/* Record Tabs */}
                <div className="flex gap-2 border-b border-[#E4E7EC]">
                  {(
                    [
                      { id: "overview", label: "Overview" },
                      { id: "review", label: "Verify & complete details" },
                    ] as const
                  ).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setRecordTab(t.id)}
                      className={`border-b-2 px-3 py-2 text-sm font-medium transition-colors ${
                        recordTab === t.id
                          ? "border-[#0D7A6F] text-[#0B5B53]"
                          : "border-transparent text-[#475569] hover:text-[#0E1B2A]"
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>

                {recordTab === "overview" ? (
                  <div className="space-y-5">
                    {/* Key Facts Grid */}
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                      <div className="rounded-lg border border-[#E4E7EC] bg-[#FAF9F6] p-3">
                        <div className="text-xs text-[#475569]">Primary contact</div>
                        <div className="mt-1 text-sm font-semibold text-[#0E1B2A]">
                          {detail.contact_name || "Missing contact"}
                        </div>
                      </div>
                      <div className="rounded-lg border border-[#E4E7EC] bg-[#FAF9F6] p-3">
                        <div className="text-xs text-[#475569]">Estimated potential</div>
                        <div className="mt-1 text-sm font-semibold text-[#0E1B2A]">
                          {detail.estimated_value ? formatCurrency(detail.estimated_value, detail.currency) : "Not yet priced"}
                        </div>
                      </div>
                      <div className="rounded-lg border border-[#E4E7EC] bg-[#FAF9F6] p-3">
                        <div className="text-xs text-[#475569]">Information completeness</div>
                        <div className="mt-1 text-sm font-semibold text-[#0E1B2A]">
                          {detail.confidence_score ?? 0}%
                        </div>
                      </div>
                      <div className="rounded-lg border border-[#E4E7EC] bg-[#FAF9F6] p-3">
                        <div className="text-xs text-[#475569]">Requested timeline</div>
                        <div className="mt-1 text-sm font-medium text-[#0E1B2A]">
                          {detail.urgency ? URGENCY_LABELS[detail.urgency] || formatKey(detail.urgency) : "Unknown"}
                        </div>
                      </div>
                      <div className="rounded-lg border border-[#E4E7EC] bg-[#FAF9F6] p-3">
                        <div className="text-xs text-[#475569]">Buyer request</div>
                        <div className="mt-1 text-sm font-medium text-[#0E1B2A]">
                          {detail.intent ? INTENT_LABELS[detail.intent] || formatKey(detail.intent) : "General"}
                        </div>
                      </div>
                      <div className="rounded-lg border border-[#E4E7EC] bg-[#FAF9F6] p-3">
                        <div className="text-xs text-[#475569]">Customer segment</div>
                        <div className="mt-1 text-sm font-medium text-[#0E1B2A]">
                          {detail.segment ? SEGMENT_LABELS[detail.segment] || formatKey(detail.segment) : "Unset"}
                        </div>
                      </div>
                    </div>

                    {/* Why this matters */}
                    <section className="rounded-xl border border-[#E4E7EC] bg-[#FAF9F6] p-4">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="font-display text-sm font-semibold text-[#0E1B2A]">
                          Why this inquiry is {detail.priority_band || "Normal"} priority
                        </h3>
                        <span className="text-xs font-semibold text-[#0B5B53]">Score {detail.priority_score ?? 0} / 100</span>
                      </div>
                      <p className="mt-2 text-sm text-[#475569]">{whySummary}</p>
                      {whyPoints.length > 0 && (
                        <ul className="mt-2.5 space-y-1.5 text-sm text-[#475569]">
                          {whyPoints.map((pt, i) => (
                            <li key={i} className="flex items-start gap-2">
                              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#0D7A6F]" />
                              <span>{pt}</span>
                            </li>
                          ))}
                        </ul>
                      )}

                      {counterfactual && (
                        <div className="mt-3 flex items-start gap-2 rounded-lg border border-[#BFE3DC] bg-white p-3 text-xs text-[#0B5B53]">
                          <Lightbulb className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                          <span>{counterfactual}</span>
                        </div>
                      )}
                    </section>

                    {detail.notes && (
                      <section className="rounded-lg border border-[#E4E7EC] p-4">
                        <div className="text-xs font-semibold text-[#475569]">Submitted notes</div>
                        <p className="mt-1 text-sm text-[#0E1B2A]">{detail.notes}</p>
                      </section>
                    )}
                  </div>
                ) : (
                  <div className="space-y-4">
                    {/* Suggested Organization Match */}
                    {detail.candidate_matches && detail.candidate_matches.length > 0 && !detail.organization_id && (
                      <div className="rounded-xl border border-[#E4E7EC] bg-[#FAF9F6] p-4">
                        <div className="text-xs font-semibold text-[#0E1B2A]">Suggested hospital or clinic match</div>
                        <div className="mt-2 space-y-2">
                          {detail.candidate_matches.slice(0, 2).map((cand) => (
                            <div
                              key={cand.organization_id}
                              className="flex flex-col gap-2 rounded-lg border border-[#E4E7EC] bg-white p-3 sm:flex-row sm:items-center sm:justify-between"
                            >
                              <div>
                                <div className="text-sm font-semibold text-[#0E1B2A]">{cand.canonical_name}</div>
                                <div className="text-xs text-[#475569]">
                                  {cand.city} · {cand.reason}
                                </div>
                              </div>
                              {isManagerOrOps && (
                                <Button
                                  variant="subtle"
                                  size="sm"
                                  loading={busy}
                                  onClick={() => handleResolve("link_org", { organization_id: cand.organization_id })}
                                >
                                  Link record
                                </Button>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Missing / Editable Details Form */}
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        handleResolve("update_fields", {
                          fields: {
                            raw_organization_name: editForm.organization_name,
                            contact_name: editForm.contact_name,
                            department: editForm.department,
                            product: editForm.product,
                            intent: editForm.intent,
                            urgency: editForm.urgency,
                            estimated_value: editForm.estimated_value ? Number(editForm.estimated_value) : undefined,
                          },
                        });
                      }}
                      className="space-y-3"
                    >
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div>
                          <label className="block text-xs font-medium text-[#475569]">Organization</label>
                          <input
                            type="text"
                            value={editForm.organization_name}
                            onChange={(e) => setEditForm({ ...editForm, organization_name: e.target.value })}
                            className="mt-1 min-h-[40px] w-full rounded-lg border border-[#CBD5E1] px-3 text-sm"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-[#475569]">Department</label>
                          <input
                            type="text"
                            value={editForm.department}
                            onChange={(e) => setEditForm({ ...editForm, department: e.target.value })}
                            className="mt-1 min-h-[40px] w-full rounded-lg border border-[#CBD5E1] px-3 text-sm"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-[#475569]">Contact name</label>
                          <input
                            type="text"
                            value={editForm.contact_name}
                            onChange={(e) => setEditForm({ ...editForm, contact_name: e.target.value })}
                            className="mt-1 min-h-[40px] w-full rounded-lg border border-[#CBD5E1] px-3 text-sm"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-[#475569]">Product</label>
                          <input
                            type="text"
                            value={editForm.product}
                            onChange={(e) => setEditForm({ ...editForm, product: e.target.value })}
                            className="mt-1 min-h-[40px] w-full rounded-lg border border-[#CBD5E1] px-3 text-sm"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-[#475569]">Buyer request</label>
                          <select
                            value={editForm.intent}
                            onChange={(e) => setEditForm({ ...editForm, intent: e.target.value })}
                            className="mt-1 min-h-[40px] w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm"
                          >
                            {Object.entries(INTENT_LABELS).map(([k, v]) => (
                              <option key={k} value={k}>
                                {v}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-[#475569]">Timeline</label>
                          <select
                            value={editForm.urgency}
                            onChange={(e) => setEditForm({ ...editForm, urgency: e.target.value })}
                            className="mt-1 min-h-[40px] w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm"
                          >
                            {Object.entries(URGENCY_LABELS).map(([k, v]) => (
                              <option key={k} value={k}>
                                {v}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      {isManagerOrOps && (
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            loading={busy}
                            onClick={() => handleResolve("mark_nurture")}
                          >
                            Park for later follow-up
                          </Button>
                          <Button type="submit" variant="primary" size="sm" loading={busy}>
                            Save & refresh score
                          </Button>
                        </div>
                      )}
                    </form>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Expandable Evidence Drawer */}
      <Drawer
        open={evidenceOpen}
        onClose={() => setEvidenceOpen(false)}
        title="Source evidence"
        subtitle={
          detail
            ? `Captured snippets from ${SOURCE_LABELS[detail.source] || formatKey(detail.source)}`
            : undefined
        }
      >
        {detail && (
          <div className="space-y-4">
            {detail.raw_source_preview && (
              <div className="rounded-lg border border-[#E4E7EC] bg-[#FAF9F6] p-3">
                <div className="text-xs font-semibold text-[#0E1B2A]">Original message excerpt</div>
                <pre className="mt-2 whitespace-pre-wrap font-sans text-xs text-[#475569]">
                  {detail.raw_source_preview}
                </pre>
              </div>
            )}
            {detail.evidence && detail.evidence.length > 0 ? (
              <div className="space-y-2.5">
                {detail.evidence.map((ev) => (
                  <div key={ev.id} className="rounded-lg border border-[#E4E7EC] bg-white p-3">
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
                    <p className="mt-1 text-xs text-[#0E1B2A]">{ev.observed_text}</p>
                    <p className="mt-1 text-[11px] text-[#475569]">
                      Method: {formatKey(ev.extraction_method)}
                      {ev.page_row_span ? ` · ${ev.page_row_span}` : ""}
                    </p>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-[#475569]">No separate source lines recorded for this entry.</p>
            )}
          </div>
        )}
      </Drawer>

      {/* Add Inquiry Intake Drawer */}
      <Drawer
        open={intakeOpen}
        onClose={() => setIntakeOpen(false)}
        title="Add healthcare inquiry"
        subtitle="Enter a lead manually, extract details from an attachment, or import a spreadsheet."
      >
        <div className="space-y-4">
          <div className="flex gap-2 border-b border-[#E4E7EC] pb-2">
            {(
              [
                { id: "quick", label: "Quick form", Icon: Sparkles },
                { id: "file", label: "Upload file", Icon: Upload },
                { id: "csv", label: "Spreadsheet", Icon: FileSpreadsheet },
              ] as const
            ).map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setIntakeTab(id);
                  setIntakeError(null);
                  setIntakeSuccess(null);
                }}
                className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-3 text-xs font-medium ${
                  intakeTab === id
                    ? "bg-[#EAF4F2] text-[#0B5B53]"
                    : "text-[#475569] hover:bg-[#F2F4F3]"
                }`}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                {label}
              </button>
            ))}
          </div>

          {intakeError && <ErrorState message={intakeError} />}
          {intakeSuccess && (
            <div className="rounded-lg border border-[#A7F3D0] bg-[#ECFDF5] p-3 text-xs text-[#065F46]">
              {intakeSuccess}
            </div>
          )}

          {intakeTab === "quick" && (
            <form onSubmit={submitQuickEntry} className="space-y-3">
              <div className="flex justify-end">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    setQuickForm({
                      ...quickForm,
                      external_id: `CONF-BLR-${Math.floor(100 + Math.random() * 899)}`,
                      organization_name: "Apex Oncology & Multispecialty Hospital",
                      contact_name: "Dr. Nandini Deshpande",
                      email: "n.deshpande@apexhospital.in",
                      phone: "+91-9845100401",
                      department: "Medical Oncology",
                      estimated_value: "2850000",
                      notes: "Requested oncology diagnostics pricing during the Bengaluru medical summit.",
                    })
                  }
                >
                  Fill sample inquiry
                </Button>
              </div>
              <input
                type="text"
                required
                placeholder="Hospital or clinic name"
                value={quickForm.organization_name}
                onChange={(e) => setQuickForm({ ...quickForm, organization_name: e.target.value })}
                className="min-h-[42px] w-full rounded-lg border border-[#CBD5E1] px-3 text-sm"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  placeholder="Department (e.g. Oncology)"
                  value={quickForm.department}
                  onChange={(e) => setQuickForm({ ...quickForm, department: e.target.value })}
                  className="min-h-[42px] w-full rounded-lg border border-[#CBD5E1] px-3 text-sm"
                />
                <input
                  type="text"
                  placeholder="Contact person"
                  value={quickForm.contact_name}
                  onChange={(e) => setQuickForm({ ...quickForm, contact_name: e.target.value })}
                  className="min-h-[42px] w-full rounded-lg border border-[#CBD5E1] px-3 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="email"
                  placeholder="Work email"
                  value={quickForm.email}
                  onChange={(e) => setQuickForm({ ...quickForm, email: e.target.value })}
                  className="min-h-[42px] w-full rounded-lg border border-[#CBD5E1] px-3 text-sm"
                />
                <select
                  value={quickForm.territory}
                  onChange={(e) => setQuickForm({ ...quickForm, territory: e.target.value })}
                  className="min-h-[42px] w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm"
                >
                  {Object.entries(TERRITORY_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
              <textarea
                rows={2}
                placeholder="Context or product notes..."
                value={quickForm.notes}
                onChange={(e) => setQuickForm({ ...quickForm, notes: e.target.value })}
                className="w-full rounded-lg border border-[#CBD5E1] px-3 py-2 text-sm"
              />
              <div className="flex flex-wrap gap-4 text-xs text-[#475569]">
                <label className="inline-flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={quickForm.consent_email}
                    onChange={(e) => setQuickForm({ ...quickForm, consent_email: e.target.checked })}
                  />
                  Email permission confirmed
                </label>
                <label className="inline-flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={quickForm.consent_phone}
                    onChange={(e) => setQuickForm({ ...quickForm, consent_phone: e.target.checked })}
                  />
                  Phone permission confirmed
                </label>
              </div>
              <Button type="submit" variant="primary" loading={intakeBusy} className="w-full">
                Save inquiry
              </Button>
            </form>
          )}

          {intakeTab === "file" && (
            <div className="space-y-3">
              <p className="text-xs text-[#475569]">
                Upload a text note, CSV sheet, or text-readable PDF registration form. Details are extracted with source links.
              </p>
              <select
                value={uploadSource}
                onChange={(e) => setUploadSource(e.target.value)}
                className="min-h-[40px] w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm"
              >
                {Object.entries(SOURCE_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
              <input
                type="file"
                accept=".txt,.csv,.pdf"
                onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                className="block w-full text-xs text-[#475569]"
              />
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="primary"
                  disabled={!selectedFile}
                  loading={intakeBusy}
                  onClick={() => submitFileUpload()}
                >
                  Extract & save file
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  loading={intakeBusy}
                  onClick={() => {
                    const sample = new File([SAMPLE_TXT], "hospital_oncology_registration.txt", {
                      type: "text/plain",
                    });
                    setSelectedFile(sample);
                    submitFileUpload(sample);
                  }}
                >
                  Try sample conference note
                </Button>
              </div>
            </div>
          )}

          {intakeTab === "csv" && (
            <form onSubmit={submitCsv} className="space-y-3">
              <div className="flex justify-end">
                <Button type="button" variant="ghost" size="sm" onClick={() => setCsvText(SAMPLE_CSV)}>
                  Load sample spreadsheet
                </Button>
              </div>
              <textarea
                rows={6}
                placeholder="Paste spreadsheet CSV rows with headers..."
                value={csvText}
                onChange={(e) => setCsvText(e.target.value)}
                className="w-full rounded-lg border border-[#CBD5E1] p-3 font-mono text-xs"
              />
              {csvSummary && (
                <div className="rounded-lg border border-[#BFE3DC] bg-[#EAF4F2] p-3 text-xs text-[#0B5B53]">
                  {csvSummary}
                </div>
              )}
              <Button type="submit" variant="primary" loading={intakeBusy} disabled={!csvText.trim()} className="w-full">
                Import rows
              </Button>
            </form>
          )}
        </div>
      </Drawer>
    </div>
  );
}
