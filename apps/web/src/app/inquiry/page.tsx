"use client";

import React, { useState } from "react";
import { CheckCircle2, AlertCircle } from "lucide-react";
import { apiFetch, ApiClientError } from "@/lib/api";

export default function PublicInquiryPage() {
  const [form, setForm] = useState({
    organization_name: "",
    contact_name: "",
    email: "",
    phone: "",
    city: "",
    department: "",
    product: "OncoTrace Diagnostic Suite",
    segment: "hospital",
    territory: "BLR-CENTRAL",
    intent: "demo_request",
    urgency: "this_quarter",
    notes: "",
    consent_email: true,
    consent_phone: false,
  });
  const [busy, setBusy] = useState(false);
  const [receipt, setReceipt] = useState<{ receipt_id: string; message: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch<{ receipt_id: string; message: string }>(
        "/v1/public/forms/bls-web-intake-2026/inquiries",
        {
          method: "POST",
          body: form,
        }
      );
      setReceipt(res);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not send inquiry.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F6F8FA] px-4 py-10">
      <div className="mx-auto max-w-2xl space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-[#0F172A]">Request product information</h1>
            <p className="mt-1 text-sm text-[#475569]">
              Public healthcare inquiry portal for hospitals, labs, clinics, and distributors.
            </p>
          </div>
          <a href="/" className="text-sm font-medium text-[#0F766E] underline">
            Staff login
          </a>
        </div>

        {receipt ? (
          <div className="rounded-xl border border-[#A7F3D0] bg-white p-6 space-y-3">
            <div className="flex items-center gap-2 text-[#065F46] font-semibold">
              <CheckCircle2 className="h-5 w-5" />
              <span>Inquiry submitted</span>
            </div>
            <p className="text-sm text-[#334155]">{receipt.message}</p>
            <div className="rounded-lg bg-[#ECFDF5] px-4 py-2 text-sm font-semibold text-[#065F46] tabular-nums">
              Confirmation reference: {receipt.receipt_id}
            </div>
            <button
              type="button"
              onClick={() => {
                setReceipt(null);
                setForm({ ...form, organization_name: "", contact_name: "", email: "", phone: "", notes: "" });
              }}
              className="min-h-[44px] rounded-lg border border-[#CBD5E1] px-4 text-sm font-medium text-[#0F172A]"
            >
              Submit another request
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="rounded-xl border border-[#E2E8F0] bg-white p-6 space-y-4">
            {error && (
              <div className="flex items-center gap-2 rounded-lg border border-[#FECDD3] bg-[#FFF1F2] p-3 text-sm text-[#9F1239]">
                <AlertCircle className="h-4 w-4" />
                <span>{error}</span>
              </div>
            )}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <label className="block text-sm">
                <span className="font-medium text-[#0F172A]">Hospital or organization name</span>
                <input
                  required
                  value={form.organization_name}
                  onChange={(e) => setForm({ ...form, organization_name: e.target.value })}
                  placeholder="Your hospital or clinic name"
                  className="mt-1 w-full rounded-lg border border-[#CBD5E1] px-3 py-2 text-sm"
                />
              </label>
              <label className="block text-sm">
                <span className="font-medium text-[#0F172A]">Your name</span>
                <input
                  required
                  value={form.contact_name}
                  onChange={(e) => setForm({ ...form, contact_name: e.target.value })}
                  placeholder="Your full name"
                  className="mt-1 w-full rounded-lg border border-[#CBD5E1] px-3 py-2 text-sm"
                />
              </label>
              <label className="block text-sm">
                <span className="font-medium text-[#0F172A]">Work email</span>
                <input
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  placeholder="name@hospital.org"
                  className="mt-1 w-full rounded-lg border border-[#CBD5E1] px-3 py-2 text-sm"
                />
              </label>
              <label className="block text-sm">
                <span className="font-medium text-[#0F172A]">Phone</span>
                <input
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  placeholder="+91-..."
                  className="mt-1 w-full rounded-lg border border-[#CBD5E1] px-3 py-2 text-sm"
                />
              </label>
              <label className="block text-sm">
                <span className="font-medium text-[#0F172A]">Department</span>
                <input
                  value={form.department}
                  onChange={(e) => setForm({ ...form, department: e.target.value })}
                  placeholder="e.g. Cardiology or Pathology"
                  className="mt-1 w-full rounded-lg border border-[#CBD5E1] px-3 py-2 text-sm"
                />
              </label>
              <label className="block text-sm">
                <span className="font-medium text-[#0F172A]">Product interest</span>
                <select
                  value={form.product}
                  onChange={(e) => setForm({ ...form, product: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-sm"
                >
                  <option value="OncoTrace Diagnostic Suite">OncoTrace Diagnostic Suite</option>
                  <option value="OncoScreen NGS Panel">OncoScreen NGS Panel</option>
                  <option value="Automated Hematology Analyzer">Automated Hematology Analyzer</option>
                  <option value="CardioFlow Biomarker Assay">CardioFlow Biomarker Assay</option>
                  <option value="OncoVax Cold-Chain Kit">OncoVax Cold-Chain Kit</option>
                </select>
              </label>
            </div>

            <div className="flex flex-wrap gap-5 pt-1">
              <label className="inline-flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={form.consent_email}
                  onChange={(e) => setForm({ ...form, consent_email: e.target.checked })}
                  className="h-4 w-4 accent-[#0F766E]"
                />
                Contact me by email
              </label>
              <label className="inline-flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={form.consent_phone}
                  onChange={(e) => setForm({ ...form, consent_phone: e.target.checked })}
                  className="h-4 w-4 accent-[#0F766E]"
                />
                Contact me by phone
              </label>
            </div>

            <label className="block text-sm">
              <span className="font-medium text-[#0F172A]">How can our team help?</span>
              <textarea
                rows={3}
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                placeholder="Share your requirements or preferred time..."
                className="mt-1 w-full rounded-lg border border-[#CBD5E1] px-3 py-2 text-sm"
              />
            </label>

            <button
              type="submit"
              disabled={busy}
              className="min-h-[44px] rounded-lg bg-[#0F766E] px-6 text-sm font-medium text-white hover:bg-[#0D645D] disabled:opacity-50"
            >
              {busy ? "Sending..." : "Submit Inquiry"}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
