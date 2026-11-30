"use client";

import React, { useState } from "react";
import { Upload, FileSpreadsheet, PlusCircle, CheckCircle2, AlertCircle } from "lucide-react";
import { apiFetch, ApiClientError } from "@/lib/api";
import { LeadItem } from "@/lib/types";
import { StatusPill } from "./StatusPill";

interface Props {
  token: string;
  onLeadCreated: (leadId?: string) => void;
  onOpenLead: (leadId: string) => void;
}

const SAMPLE_CONFERENCE_CSV = `source,external_id,organization_name,contact_name,email,phone,city,territory,segment,department,product,therapy_area,intent,urgency,estimated_value,currency,consent_email,consent_phone,notes
conference,CONF-BLR-ONCO-001,Apex Oncology & Multispecialty Hospital,Dr. Nandini Deshpande,n.deshpande@apexhospital.in,+91-9845100401,Bengaluru,BLR-CENTRAL,hospital,Medical Oncology,OncoTrace Diagnostic Suite,Oncology,quotation_request,immediate,2850000,INR,true,true,Conference booth inquiry from Medical Oncology wing
conference,CONF-BLR-ONCO-001,Apex Oncology & Multispecialty Hospital,Dr. Nandini Deshpande,n.deshpande@apexhospital.in,+91-9845100401,Bengaluru,BLR-CENTRAL,hospital,Medical Oncology,OncoTrace Diagnostic Suite,Oncology,quotation_request,immediate,2850000,INR,true,true,Repeated spreadsheet row to demonstrate duplicate detection
website,,Unlisted Inquiry,,,,Bengaluru,BLR-CENTRAL,hospital,,,,product_inquiry,exploratory,0,INR,false,false,Incomplete row missing contact and organization name`;

const SAMPLE_TXT_REGISTRATION = `INDIA ONCOLOGY & DIAGNOSTICS SUMMIT - LEAD REGISTRATION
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

export function CaptureView({ token, onLeadCreated, onOpenLead }: Props) {
  const [tab, setTab] = useState<"quick" | "file" | "csv">("quick");
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Quick Entry State
  const [form, setForm] = useState({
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
  const [createdResult, setCreatedResult] = useState<{ lead_id: string; status: string; outcome: string } | null>(null);

  // File Upload State
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadSource, setUploadSource] = useState("conference");
  const [uploadResult, setUploadResult] = useState<{
    lead: LeadItem;
    extraction: {
      readable: boolean;
      extracted_fields?: Record<string, string>;
      unknown_fields?: string[];
      conflicts?: string[];
    };
  } | null>(null);

  // CSV State
  const [csvText, setCsvText] = useState("");
  const [csvResult, setCsvResult] = useState<{
    counts: Record<string, number>;
    total_rows: number;
    rows: Array<{ row_index: number; outcome: string; lead_id: string | null; organization_name?: string; department?: string; reason: string }>;
  } | null>(null);

  const loadSampleQuick = () => {
    setForm({
      source: "conference",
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
    });
  };

  const handleQuickSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    setCreatedResult(null);
    try {
      const payload = {
        ...form,
        external_id: form.external_id.trim() || null,
        estimated_value: form.estimated_value ? Number(form.estimated_value) : null,
      };
      const res = await apiFetch<{ lead_id: string; status: string; outcome: string }>("/v1/leads", {
        method: "POST",
        token,
        body: payload,
      });
      setCreatedResult(res);
      onLeadCreated(res.lead_id);
    } catch (err) {
      setErrorMsg(err instanceof ApiClientError ? err.message : "Could not save inquiry.");
    } finally {
      setBusy(false);
    }
  };

  const handleFileUpload = async (fileToUpload?: File) => {
    const f = fileToUpload || selectedFile;
    if (!f) return;
    setBusy(true);
    setErrorMsg(null);
    setUploadResult(null);
    try {
      const fd = new FormData();
      fd.append("file", f);
      fd.append("source", uploadSource);
      const res = await apiFetch<{
        lead: LeadItem;
        extraction: { readable: boolean; extracted_fields?: Record<string, string>; unknown_fields?: string[]; conflicts?: string[] };
      }>("/v1/evidence/uploads", {
        method: "POST",
        token,
        body: fd,
        isFormData: true,
      });
      setUploadResult(res);
      onLeadCreated(res.lead.id);
    } catch (err) {
      setErrorMsg(err instanceof ApiClientError ? err.message : "Could not read uploaded file.");
    } finally {
      setBusy(false);
    }
  };

  const handleSampleRegistrationUpload = async () => {
    const sampleFile = new File([SAMPLE_TXT_REGISTRATION], "hospital_oncology_registration.txt", {
      type: "text/plain",
    });
    setSelectedFile(sampleFile);
    await handleFileUpload(sampleFile);
  };

  const handleCsvSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!csvText.trim()) return;
    setBusy(true);
    setErrorMsg(null);
    setCsvResult(null);
    try {
      const res = await apiFetch<{
        result: {
          counts: Record<string, number>;
          total_rows: number;
          rows: Array<{ row_index: number; outcome: string; lead_id: string | null; organization_name?: string; department?: string; reason: string }>;
        };
      }>("/v1/imports", {
        method: "POST",
        token,
        body: { csv_text: csvText, default_source: "conference" },
      });
      setCsvResult(res.result);
      onLeadCreated();
    } catch (err) {
      setErrorMsg(err instanceof ApiClientError ? err.message : "CSV import failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-[#0F172A]">Capture a new healthcare inquiry</h1>
          <p className="text-sm text-[#475569]">
            Add a hospital, lab, doctor, or distributor inquiry manually, from an attachment, or from a spreadsheet.
          </p>
        </div>
        <a
          href="/inquiry"
          target="_blank"
          rel="noreferrer"
          className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-[#CBD5E1] bg-white px-4 text-sm font-medium text-[#0F172A] hover:bg-[#F8FAFC]"
        >
          Open public website form
        </a>
      </div>

      {/* Mode Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-[#E2E8F0] pb-3" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "quick"}
          onClick={() => setTab("quick")}
          className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg px-4 text-sm font-medium transition-colors ${
            tab === "quick" ? "bg-[#0F766E] text-white" : "bg-white text-[#475569] border border-[#E2E8F0] hover:bg-[#F8FAFC]"
          }`}
        >
          <PlusCircle className="h-4 w-4" />
          Quick Entry Form
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "file"}
          onClick={() => setTab("file")}
          className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg px-4 text-sm font-medium transition-colors ${
            tab === "file" ? "bg-[#0F766E] text-white" : "bg-white text-[#475569] border border-[#E2E8F0] hover:bg-[#F8FAFC]"
          }`}
        >
          <Upload className="h-4 w-4" />
          Upload Registration (PDF / Text)
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "csv"}
          onClick={() => setTab("csv")}
          className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg px-4 text-sm font-medium transition-colors ${
            tab === "csv" ? "bg-[#0F766E] text-white" : "bg-white text-[#475569] border border-[#E2E8F0] hover:bg-[#F8FAFC]"
          }`}
        >
          <FileSpreadsheet className="h-4 w-4" />
          Bulk Spreadsheet (CSV)
        </button>
      </div>

      {errorMsg && (
        <div className="flex items-start gap-2 rounded-lg border border-[#FECDD3] bg-[#FFF1F2] p-3 text-sm text-[#9F1239]" role="alert">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {tab === "quick" && (
        <form onSubmit={handleQuickSubmit} className="rounded-xl border border-[#E2E8F0] bg-white p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-[#0F172A]">Inquiry details</h2>
            <button
              type="button"
              onClick={loadSampleQuick}
              className="min-h-[38px] rounded-md border border-[#CBD5E1] bg-[#F8FAFC] px-3 text-xs font-medium text-[#0F172A] hover:bg-[#EEF2F6]"
            >
              Fill sample Bengaluru hospital inquiry
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <label className="block text-sm">
              <span className="font-medium text-[#0F172A]">Hospital / Organization name</span>
              <input
                required
                value={form.organization_name}
                onChange={(e) => setForm({ ...form, organization_name: e.target.value })}
                placeholder="Hospital or clinic name"
                className="mt-1 w-full rounded-lg border border-[#CBD5E1] px-3 py-2 text-sm text-[#0F172A]"
              />
            </label>
            <label className="block text-sm">
              <span className="font-medium text-[#0F172A]">Contact person</span>
              <input
                required
                value={form.contact_name}
                onChange={(e) => setForm({ ...form, contact_name: e.target.value })}
                placeholder="Doctor or buyer name"
                className="mt-1 w-full rounded-lg border border-[#CBD5E1] px-3 py-2 text-sm text-[#0F172A]"
              />
            </label>
            <label className="block text-sm">
              <span className="font-medium text-[#0F172A]">Department</span>
              <input
                value={form.department}
                onChange={(e) => setForm({ ...form, department: e.target.value })}
                placeholder="e.g. Medical Oncology"
                className="mt-1 w-full rounded-lg border border-[#CBD5E1] px-3 py-2 text-sm text-[#0F172A]"
              />
            </label>
            <label className="block text-sm">
              <span className="font-medium text-[#0F172A]">Email</span>
              <input
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                placeholder="contact@hospital.org"
                className="mt-1 w-full rounded-lg border border-[#CBD5E1] px-3 py-2 text-sm text-[#0F172A]"
              />
            </label>
            <label className="block text-sm">
              <span className="font-medium text-[#0F172A]">Phone</span>
              <input
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                placeholder="+91-98450..."
                className="mt-1 w-full rounded-lg border border-[#CBD5E1] px-3 py-2 text-sm text-[#0F172A]"
              />
            </label>
            <label className="block text-sm">
              <span className="font-medium text-[#0F172A]">Where did this come from?</span>
              <select
                value={form.source}
                onChange={(e) => setForm({ ...form, source: e.target.value })}
                className="mt-1 w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-[#0F172A]"
              >
                <option value="conference">Medical conference</option>
                <option value="website">Website inquiry</option>
                <option value="field_rep">Field visit / rep</option>
                <option value="webinar">Webinar</option>
                <option value="distributor_portal">Distributor portal</option>
              </select>
            </label>
            <label className="block text-sm">
              <span className="font-medium text-[#0F172A]">Customer type</span>
              <select
                value={form.segment}
                onChange={(e) => setForm({ ...form, segment: e.target.value })}
                className="mt-1 w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-[#0F172A]"
              >
                <option value="hospital">Hospital</option>
                <option value="laboratory">Diagnostic Lab</option>
                <option value="distributor">Distributor</option>
                <option value="hcp">Doctor / HCP</option>
                <option value="clinic">Clinic</option>
                <option value="research">Research Center</option>
              </select>
            </label>
            <label className="block text-sm">
              <span className="font-medium text-[#0F172A]">Region / Territory</span>
              <select
                value={form.territory}
                onChange={(e) => setForm({ ...form, territory: e.target.value })}
                className="mt-1 w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-[#0F172A]"
              >
                <option value="BLR-CENTRAL">Bengaluru Central</option>
                <option value="BLR-SOUTH">Bengaluru South</option>
                <option value="KA-SOUTH">Mysuru & South Karnataka</option>
                <option value="TS-HYD">Hyderabad & Telangana</option>
                <option value="MH-WEST">Pune & Western Region</option>
              </select>
            </label>
            <label className="block text-sm">
              <span className="font-medium text-[#0F172A]">Product interest</span>
              <select
                value={form.product}
                onChange={(e) => setForm({ ...form, product: e.target.value })}
                className="mt-1 w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-[#0F172A]"
              >
                <option value="OncoTrace Diagnostic Suite">OncoTrace Diagnostic Suite (Oncology)</option>
                <option value="OncoScreen NGS Panel">OncoScreen NGS Panel (Oncology)</option>
                <option value="Targeted Biologic Support">Targeted Biologic Support (Oncology)</option>
                <option value="Automated Hematology Analyzer">Automated Hematology Analyzer (Diagnostics)</option>
                <option value="ImmunoPulse Reagent Pack">ImmunoPulse Reagent Pack (Diagnostics)</option>
                <option value="CardioFlow Biomarker Assay">CardioFlow Biomarker Assay (Cardiology)</option>
                <option value="OncoVax Cold-Chain Kit">OncoVax Cold-Chain Kit (Vaccines)</option>
              </select>
            </label>
            <label className="block text-sm">
              <span className="font-medium text-[#0F172A]">What are they asking for?</span>
              <select
                value={form.intent}
                onChange={(e) => setForm({ ...form, intent: e.target.value })}
                className="mt-1 w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-[#0F172A]"
              >
                <option value="quotation_request">Price quote request</option>
                <option value="demo_request">Product demo request</option>
                <option value="product_inquiry">General product info</option>
                <option value="scientific_inquiry">Clinical / scientific question</option>
              </select>
            </label>
            <label className="block text-sm">
              <span className="font-medium text-[#0F172A]">Timeline / Urgency</span>
              <select
                value={form.urgency}
                onChange={(e) => setForm({ ...form, urgency: e.target.value })}
                className="mt-1 w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-[#0F172A]"
              >
                <option value="immediate">Immediate need</option>
                <option value="this_quarter">This quarter</option>
                <option value="exploratory">Early exploration</option>
              </select>
            </label>
            <label className="block text-sm">
              <span className="font-medium text-[#0F172A]">Estimated value (INR, optional)</span>
              <input
                type="number"
                min={0}
                value={form.estimated_value}
                onChange={(e) => setForm({ ...form, estimated_value: e.target.value })}
                placeholder="e.g. 2500000"
                className="mt-1 w-full rounded-lg border border-[#CBD5E1] px-3 py-2 text-sm text-[#0F172A]"
              />
            </label>
          </div>

          <div className="flex flex-wrap gap-6 pt-1">
            <label className="inline-flex items-center gap-2 text-sm text-[#0F172A]">
              <input
                type="checkbox"
                checked={form.consent_email}
                onChange={(e) => setForm({ ...form, consent_email: e.target.checked })}
                className="h-4 w-4 accent-[#0F766E]"
              />
              Contact agreed to email follow-up
            </label>
            <label className="inline-flex items-center gap-2 text-sm text-[#0F172A]">
              <input
                type="checkbox"
                checked={form.consent_phone}
                onChange={(e) => setForm({ ...form, consent_phone: e.target.checked })}
                className="h-4 w-4 accent-[#0F766E]"
              />
              Contact agreed to phone calls
            </label>
          </div>

          <label className="block text-sm">
            <span className="font-medium text-[#0F172A]">Notes</span>
            <textarea
              rows={2}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              placeholder="Add any context from the conversation..."
              className="mt-1 w-full rounded-lg border border-[#CBD5E1] px-3 py-2 text-sm text-[#0F172A]"
            />
          </label>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={busy}
              className="min-h-[44px] rounded-lg bg-[#0F766E] px-5 text-sm font-medium text-white hover:bg-[#0D645D] disabled:opacity-50"
            >
              {busy ? "Saving..." : "Save Inquiry"}
            </button>

            {createdResult && (
              <div className="flex flex-wrap items-center gap-3 rounded-lg border border-[#A7F3D0] bg-[#ECFDF5] px-4 py-2 text-sm text-[#065F46]">
                <CheckCircle2 className="h-4 w-4" />
                <span>
                  {createdResult.outcome === "duplicate"
                    ? "Matched to an existing inquiry and linked as extra evidence."
                    : "Inquiry saved and scored."}
                </span>
                <button
                  type="button"
                  onClick={() => onOpenLead(createdResult.lead_id)}
                  className="font-semibold underline hover:no-underline"
                >
                  Open record
                </button>
              </div>
            )}
          </div>
        </form>
      )}

      {tab === "file" && (
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-5 space-y-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-base font-semibold text-[#0F172A]">Upload registration sheet (PDF or Text)</h2>
              <p className="text-sm text-[#475569]">
                We read the document, pull out matching fields, cite exact line numbers, and leave anything unmentioned blank.
              </p>
            </div>
            <button
              type="button"
              onClick={handleSampleRegistrationUpload}
              disabled={busy}
              className="min-h-[44px] rounded-lg border border-[#0F766E] bg-[#F0FDFA] px-4 text-sm font-medium text-[#115E59] hover:bg-[#CCFBF1]"
            >
              Test with sample conference registration
            </button>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <label className="block text-sm flex-1">
              <span className="font-medium text-[#0F172A]">Select .pdf or .txt file</span>
              <input
                type="file"
                accept=".pdf,.txt"
                onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                className="mt-1 block w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-sm"
              />
            </label>
            <label className="block text-sm">
              <span className="font-medium text-[#0F172A]">Channel</span>
              <select
                value={uploadSource}
                onChange={(e) => setUploadSource(e.target.value)}
                className="mt-1 rounded-lg border border-[#CBD5E1] bg-white px-3 py-2.5 text-sm"
              >
                <option value="conference">Medical conference</option>
                <option value="field_rep">Field team scan</option>
                <option value="website">Website upload</option>
              </select>
            </label>
            <button
              type="button"
              disabled={busy || !selectedFile}
              onClick={() => handleFileUpload()}
              className="min-h-[44px] rounded-lg bg-[#0F766E] px-5 text-sm font-medium text-white hover:bg-[#0D645D] disabled:opacity-50"
            >
              {busy ? "Reading file..." : "Extract & Save"}
            </button>
          </div>

          {uploadResult && (
            <div className="rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold text-[#0F172A]">Extracted values</span>
                  <StatusPill
                    label={uploadResult.lead.status === "review" ? "Needs quick check" : "Ready"}
                    tone={uploadResult.lead.status === "review" ? "warn" : "ok"}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => onOpenLead(uploadResult.lead.id)}
                  className="min-h-[38px] rounded-lg bg-[#0F766E] px-3.5 text-xs font-medium text-white hover:bg-[#0D645D]"
                >
                  Inspect & Match Hospital
                </button>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 text-sm">
                {Object.entries(uploadResult.extraction.extracted_fields || {}).map(([k, v]) => (
                  <div key={k} className="rounded border border-[#E2E8F0] bg-white px-3 py-2">
                    <div className="text-xs text-[#475569]">{k.replace(/_/g, " ")}</div>
                    <div className="font-medium text-[#0F172A]">{v}</div>
                  </div>
                ))}
              </div>
              {uploadResult.extraction.unknown_fields && uploadResult.extraction.unknown_fields.length > 0 && (
                <p className="text-xs text-[#92400E]">
                  Left blank (not listed in document): {uploadResult.extraction.unknown_fields.join(", ")}
                </p>
              )}
              {uploadResult.extraction.conflicts && uploadResult.extraction.conflicts.length > 0 && (
                <p className="text-xs text-[#9F1239]">
                  Needs review: {uploadResult.extraction.conflicts.join(" ")}
                </p>
              )}
            </div>
          )}
        </div>
      )}

      {tab === "csv" && (
        <form onSubmit={handleCsvSubmit} className="rounded-xl border border-[#E2E8F0] bg-white p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-[#0F172A]">Import spreadsheet rows (CSV)</h2>
              <p className="text-sm text-[#475569]">
                Repeated inquiries link cleanly to their original record; incomplete rows are flagged individually.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setCsvText(SAMPLE_CONFERENCE_CSV)}
                className="min-h-[38px] rounded-md border border-[#CBD5E1] bg-[#F8FAFC] px-3 text-xs font-medium text-[#0F172A] hover:bg-[#EEF2F6]"
              >
                Load sample CSV (valid + repeat + invalid)
              </button>
              <label className="inline-flex min-h-[38px] cursor-pointer items-center rounded-md border border-[#CBD5E1] bg-white px-3 text-xs font-medium text-[#0F172A] hover:bg-[#F8FAFC]">
                Choose .csv file
                <input
                  type="file"
                  accept=".csv"
                  className="sr-only"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (f) setCsvText(await f.text());
                  }}
                />
              </label>
            </div>
          </div>

          <textarea
            rows={6}
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            placeholder="Paste CSV content here (header row + data rows)..."
            className="w-full rounded-lg border border-[#CBD5E1] p-3 text-xs text-[#0F172A]"
          />

          <button
            type="submit"
            disabled={busy || !csvText.trim()}
            className="min-h-[44px] rounded-lg bg-[#0F766E] px-5 text-sm font-medium text-white hover:bg-[#0D645D] disabled:opacity-50"
          >
            {busy ? "Importing..." : "Run Import"}
          </button>

          {csvResult && (
            <div className="rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] p-4 space-y-3">
              <div className="flex flex-wrap items-center gap-3 text-sm">
                <span className="font-semibold text-[#0F172A]">Import Summary ({csvResult.total_rows} rows):</span>
                <StatusPill label={`${csvResult.counts.accepted || 0} Accepted`} tone="ok" />
                <StatusPill label={`${csvResult.counts.pending_review || 0} Needs Check`} tone="warn" />
                <StatusPill label={`${csvResult.counts.duplicate || 0} Repeat Merged`} tone="teal" />
                <StatusPill label={`${csvResult.counts.rejected || 0} Skipped`} tone="urgent" />
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#E2E8F0] text-[#475569]">
                      <th className="py-2 pr-3 font-medium">Row</th>
                      <th className="py-2 pr-3 font-medium">Hospital / Organization</th>
                      <th className="py-2 pr-3 font-medium">Department</th>
                      <th className="py-2 pr-3 font-medium">Result</th>
                      <th className="py-2 pr-3 font-medium">Details</th>
                    </tr>
                  </thead>
                  <tbody>
                    {csvResult.rows.map((r) => (
                      <tr key={r.row_index} className="border-b border-[#E2E8F0] last:border-none">
                        <td className="py-2 pr-3 tabular-nums">#{r.row_index}</td>
                        <td className="py-2 pr-3 font-medium text-[#0F172A]">{r.organization_name || "Missing"}</td>
                        <td className="py-2 pr-3">{r.department || "Not listed"}</td>
                        <td className="py-2 pr-3">
                          <StatusPill
                            label={r.outcome.replace("_", " ")}
                            tone={r.outcome === "accepted" ? "ok" : r.outcome === "duplicate" ? "teal" : r.outcome === "rejected" ? "urgent" : "warn"}
                          />
                        </td>
                        <td className="py-2 pr-3 text-[#475569]">
                          {r.reason}{" "}
                          {r.lead_id && (
                            <button type="button" onClick={() => onOpenLead(r.lead_id!)} className="ml-1 font-medium text-[#0F766E] underline">
                              Open
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </form>
      )}
    </div>
  );
}
