"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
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
import { LeadItem, OpportunityItem } from "@/lib/types";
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
  initialStatus?: string;
  initialSearch?: string;
  openIntake?: boolean;
  initialIntakeTab?: "quick" | "file" | "csv";
}

const pageSize = 10;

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
  initialStatus = "all",
  initialSearch = "",
  openIntake = false,
  initialIntakeTab = "quick",
}: Props) {
  const [leads, setLeads] = useState<LeadItem[]>([]);
  const [detail, setDetail] = useState<LeadItem | null>(null);
  const [related, setRelated] = useState<OpportunityItem | null>(null);
  const [statusFilter, setStatusFilter] = useState(initialStatus);
  const [query, setQuery] = useState(initialSearch);
  const [source, setSource] = useState("");
  const [sort, setSort] = useState(initialStatus === "new" ? "newest" : "priority");
  const [offset, setOffset] = useState(0);
  const [total, setTotal] = useState(0);
  const listRequest = useRef(0);
  const detailRef = useRef<HTMLDivElement>(null);
  const [recordTab, setRecordTab] = useState<"overview" | "review">("overview");
  const [loadingList, setLoadingList] = useState(true);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [evidenceOpen, setEvidenceOpen] = useState(false);
  const [createNewOrganization, setCreateNewOrganization] = useState(false);

  // Edit / complete missing details form
  const [editForm, setEditForm] = useState({
    organization_name: "",
    contact_name: "",
    city: "",
    department: "",
    product: "",
    segment: "",
    territory: "",
    intent: "",
    urgency: "",
    estimated_value: "",
  });

  // Intake drawer state
  const [intakeOpen, setIntakeOpen] = useState(openIntake);
  const [intakeTab, setIntakeTab] = useState<"quick" | "file" | "csv">(initialIntakeTab);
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
    city: "",
    territory: "",
    segment: "",
    department: "",
    product: "",
    intent: "product_inquiry",
    urgency: "exploratory",
    estimated_value: "",
    consent_email: false,
    consent_phone: false,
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
    const request = ++listRequest.current;
    try {
      const params = new URLSearchParams({ limit: String(pageSize), offset: String(offset), sort });
      if (statusFilter !== "all") params.set("status", statusFilter);
      if (source) params.set("source", source);
      if (query.trim()) params.set("q", query.trim());
      const res = await apiFetch<{ items: LeadItem[]; total: number }>(`/v1/leads?${params}`, { token });
      if (request !== listRequest.current) return;
      setLeads(res.items);
      setTotal(res.total);
    } catch (err) {
      if (request === listRequest.current) setError(err instanceof ApiClientError ? err.message : "Could not load inquiries.");
    } finally {
      if (request === listRequest.current) setLoadingList(false);
    }
  }, [token, role, offset, query, sort, source, statusFilter]);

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
          city: res.city || "",
          department: res.department || "",
          product: res.product || "",
          segment: res.segment || "",
          territory: res.territory || "",
          intent: res.intent || "product_inquiry",
          urgency: res.urgency || "this_quarter",
          estimated_value: res.estimated_value ? String(res.estimated_value) : "",
        });
        setCreateNewOrganization(!res.organization_id && (res.candidate_matches?.length ?? 0) === 0);
      } catch (err) {
        setError(err instanceof ApiClientError ? err.message : "Could not load inquiry details.");
      } finally {
        setLoadingDetail(false);
      }
    },
    [token, role]
  );

  useEffect(() => {
    const timer = setTimeout(() => { void loadList(); }, 180);
    return () => { clearTimeout(timer); listRequest.current++; };
  }, [loadList]);

  useEffect(() => {
    if (selectedLeadId && role !== "leadership") {
      loadDetail(selectedLeadId);
      requestAnimationFrame(() => detailRef.current?.scrollIntoView({ block: "start" }));
    } else {
      setDetail(null);
    }
  }, [selectedLeadId, role, loadDetail]);

  const relatedId = detail?.id === selectedLeadId ? detail.opportunity_id : null;
  useEffect(() => {
    let current = true;
    setRelated(null);
    if (relatedId) apiFetch<OpportunityItem>(`/v1/opportunities/${relatedId}`, { token }).then((opportunity) => {
      if (current) setRelated(opportunity);
    }).catch(() => {});
    return () => { current = false; };
  }, [token, relatedId]);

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
          expected_version: detail.version,
          reason: "Updated from PharmaLead review workspace",
          duplicate_action: action === "link_duplicate" ? "link_duplicate" : action === "mark_nurture" ? "defer" : undefined,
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
      const res = await apiFetch<{ opportunity_id: string | null; explanation: string }>(`/v1/leads/${detail.id}/qualify`, {
        method: "POST",
        token,
        body: { expected_version: detail.version },
      });
      setNotice(res.opportunity_id ? "Approved for sales." : res.explanation);
      await loadList();
      if (res.opportunity_id) {
        onDataChanged();
        onOpenOpportunity(res.opportunity_id);
      } else await loadDetail(detail.id);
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
      setIntakeOpen(false);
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
      const res = await apiFetch<{ lead_id: string }>("/v1/evidence/uploads", {
        method: "POST",
        token,
        body: fd,
        isFormData: true,
      });
      setIntakeSuccess(`Read details from "${f.name}" and added inquiry.`);
      await loadList();
      setIntakeOpen(false);
      onSelectLead(res.lead_id);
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
        title="Lead management"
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
            onChange={(e) => { setQuery(e.target.value); setOffset(0); }}
            placeholder="Search hospital, department, contact, or product..."
            className="min-h-[40px] w-full rounded-lg border border-[#CBD5E1] bg-[#FAF9F6] pr-3 pl-9 text-sm text-[#0E1B2A] placeholder:text-[#64748B]"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {[
            { id: "all", label: "All" },
            { id: "canonical", label: "Unique" },
            { id: "new", label: "New" },
            { id: "pending", label: "Needs review" },
            { id: "qualified", label: "Approved" },
            { id: "converted", label: "Converted" },
          ].map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => { setStatusFilter(f.id); setOffset(0); }}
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

      <div className="crm-table-controls">
        <select className="crm-select" aria-label="Lead source" value={source} onChange={(event) => { setSource(event.target.value); setOffset(0); }}>
          <option value="">All sources</option>
          {Object.entries(SOURCE_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
        <select className="crm-select" aria-label="Sort leads" value={sort} onChange={(event) => { setSort(event.target.value); setOffset(0); }}>
          <option value="priority">Highest priority</option><option value="confidence">Highest confidence</option><option value="newest">Newest first</option><option value="oldest">Oldest first</option>
        </select>
      </div>

      {loadingList ? (
        <LoadingSkeleton label="Loading inquiries..." />
      ) : leads.length === 0 ? (
        <EmptyState
          title="No inquiries match this view"
          description="Try clearing your search filter or add a new hospital or laboratory inquiry."
          actionLabel="Add inquiry"
          onAction={() => setIntakeOpen(true)}
        />
      ) : (
        <div className="crm-panel crm-panel--table">
          <div className="crm-table-scroll"><table className="crm-table crm-table--wide">
            <thead><tr><th>Lead ID</th><th>Organization & contact</th><th>Product / therapy</th><th>Source</th><th>Priority</th><th>Confidence</th><th>Status</th><th>Representative</th><th>Created</th><th>Action</th></tr></thead>
            <tbody>{leads.map((item) => {
              const statusMeta = LEAD_STATUS_LABELS[item.status];
              return (
                <tr key={item.id} data-selected={selectedLeadId === item.id}>
                  <td>{item.external_id || item.id.slice(0, 8).toUpperCase()}</td>
                  <td><strong>{item.organization_name || item.raw_organization_name || "Organization pending"}</strong><small>{item.contact_name || "Contact pending"}</small></td>
                  <td>{item.product || item.therapy_area || "Pending"}</td><td>{SOURCE_LABELS[item.source] || formatKey(item.source)}</td>
                  <td>{item.priority_score ?? "?"}</td><td>{item.confidence_score ?? "?"}</td><td><StatusChip label={statusMeta?.label || formatKey(item.status)} tone={statusMeta?.tone || "muted"} /></td>
                  <td>{item.assigned_representative || "Unassigned"}</td><td>{formatShortDate(item.created_at)}</td>
                  <td><button className="crm-record-link" type="button" onClick={() => { onSelectLead(item.id); requestAnimationFrame(() => detailRef.current?.scrollIntoView({ block: "start" })); }}>Open</button></td>
                </tr>
              );
            })}</tbody>
          </table></div>
        </div>
      )}

      {total > 0 && <div className="crm-pagination"><span>{Math.min(offset + 1, total)}?{Math.min(offset + pageSize, total)} of {total} inquiries</span><div>
        <Button variant="secondary" size="sm" disabled={offset === 0 || loadingList} onClick={() => setOffset(Math.max(0, offset - pageSize))}>Previous</Button>
        <Button variant="secondary" size="sm" disabled={offset + pageSize >= total || loadingList} onClick={() => setOffset(offset + pageSize)}>Next</Button>
      </div></div>}

      {selectedLeadId && (
        <div ref={detailRef} className="scroll-mt-24">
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
              ) : isManagerOrOps && detail.status !== "duplicate" ? (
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
                  {isManagerOrOps && detail.status !== "duplicate" && (
                    <div className="mt-2.5">
                      <Button
                        variant="secondary"
                        size="sm"
                        loading={busy}
                        onClick={() =>
                          handleResolve("link_duplicate", {
                            canonical_lead_id: detail.identity_check!.duplicate_lead_candidates[0].lead_id,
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
                    field_corrections: {
                      raw_organization_name: editForm.organization_name,
                      raw_contact_name: editForm.contact_name,
                      raw_city: editForm.city,
                      department: editForm.department,
                      product: editForm.product,
                      segment: editForm.segment,
                      territory: editForm.territory,
                      intent: editForm.intent,
                      urgency: editForm.urgency,
                      estimated_value: editForm.estimated_value ? Number(editForm.estimated_value) : undefined,
                    },
                    create_new_organization: createNewOrganization,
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
                    <label className="block text-xs font-medium text-[#475569]">City</label>
                    <input
                      type="text"
                      value={editForm.city}
                      onChange={(e) => setEditForm({ ...editForm, city: e.target.value })}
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
                    <label className="block text-xs font-medium text-[#475569]">Customer type</label>
                    <select value={editForm.segment} onChange={(e) => setEditForm({ ...editForm, segment: e.target.value })} className="mt-1 min-h-[40px] w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm">
                      <option value="">Select customer type</option>
                      {Object.entries(SEGMENT_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#475569]">Sales territory</label>
                    <select value={editForm.territory} onChange={(e) => setEditForm({ ...editForm, territory: e.target.value })} className="mt-1 min-h-[40px] w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm">
                      <option value="">Select territory</option>
                      {Object.entries(TERRITORY_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                    </select>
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

                {!detail.organization_id && isManagerOrOps && (
                  <label className="flex items-start gap-2 rounded-lg border border-[#BFE3DC] bg-[#EAF4F2]/50 p-3 text-xs text-[#0B5B53]">
                    <input type="checkbox" checked={createNewOrganization} onChange={(e) => setCreateNewOrganization(e.target.checked)} className="mt-0.5" />
                    <span><strong>Create a new organization record</strong><br />Use this only after confirming this is not an existing hospital or clinic.</span>
                  </label>
                )}

                {isManagerOrOps && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                    {!detail.opportunity_id && <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      loading={busy}
                      onClick={() => handleResolve("mark_nurture")}
                    >
                      Return to review
                    </Button>}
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
      )}

      {related && related.id === relatedId && <section className="crm-panel">
        <div className="crm-panel-title"><div><h2>Related opportunity</h2><p>{formatKey(related.stage)} · {related.owner?.rep_name || "No active owner"}</p></div><button className="crm-text-button" type="button" onClick={() => onOpenOpportunity(related.id)}>Open opportunity</button></div>
        <ul className="crm-detail-list">
          {related.followup_due_at && <li className="py-2 text-sm"><strong>Next follow-up</strong><small>{formatShortDate(related.followup_due_at)}</small></li>}
          {related.timeline?.slice(0, 5).map((event) => <li className="py-2 text-sm" key={event.id}><strong>{formatKey(event.kind)}</strong><small>{event.note} · {formatShortDate(event.occurred_at)}</small></li>)}
        </ul>
      </section>}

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
                      city: "Bengaluru",
                      territory: "BLR-CENTRAL",
                      segment: "hospital",
                      department: "Medical Oncology",
                      product: "OncoTrace Diagnostic Suite",
                      intent: "quotation_request",
                      urgency: "immediate",
                      estimated_value: "2850000",
                      consent_email: true,
                      consent_phone: true,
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
                  aria-label="Sales territory"
                  value={quickForm.territory}
                  onChange={(e) => setQuickForm({ ...quickForm, territory: e.target.value })}
                  className="min-h-[42px] w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm"
                >
                  <option value="">Territory not confirmed</option>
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
