"use client";

import React, { useState } from "react";
import Link from "next/link";
import { CheckCircle2, HeartHandshake } from "lucide-react";
import { apiFetch, ApiClientError } from "@/lib/api";
import { Button } from "@/components/ui/Button";
import { ErrorState } from "@/components/ui/StateViews";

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
    <div className="min-h-screen bg-[#FAF9F6] px-4 py-10">
      <div className="mx-auto max-w-2xl space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#0B5B53]">
              <HeartHandshake className="h-4 w-4" aria-hidden="true" />
              PharmaLead Commercial Operations
            </div>
            <h1 className="mt-1 font-display text-2xl font-semibold text-[#0E1B2A]">Request product information</h1>
            <p className="mt-1 text-sm text-[#475569]">
              Public healthcare inquiry portal for hospitals, labs, clinics, and distributors.
            </p>
          </div>
          <Link
            href="/"
            className="inline-flex min-h-[40px] items-center justify-center rounded-lg border border-[#CBD5E1] bg-white px-4 text-sm font-medium text-[#0E1B2A] hover:bg-[#F2F4F3]"
          >
            Team workspace
          </Link>
        </div>

        {receipt ? (
          <div className="space-y-4 rounded-xl border border-[#A7F3D0] bg-white p-6">
            <div className="flex items-center gap-2 font-semibold text-[#065F46]">
              <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
              <span>Inquiry submitted</span>
            </div>
            <p className="text-sm text-[#475569]">{receipt.message}</p>
            <div className="rounded-lg bg-[#ECFDF5] px-4 py-2.5 text-sm font-semibold tabular-nums text-[#065F46]">
              Confirmation reference: {receipt.receipt_id}
            </div>
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setReceipt(null);
                setForm({ ...form, organization_name: "", contact_name: "", email: "", phone: "", notes: "" });
              }}
            >
              Submit another request
            </Button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4 rounded-xl border border-[#E4E7EC] bg-white p-6">
            {error && <ErrorState message={error} />}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <label className="block text-sm">
                <span className="font-medium text-[#0E1B2A]">Hospital or organization name</span>
                <input
                  required
                  value={form.organization_name}
                  onChange={(e) => setForm({ ...form, organization_name: e.target.value })}
                  placeholder="Your hospital or clinic name"
                  className="mt-1.5 min-h-[42px] w-full rounded-lg border border-[#CBD5E1] px-3 text-sm text-[#0E1B2A]"
                />
              </label>
              <label className="block text-sm">
                <span className="font-medium text-[#0E1B2A]">Your name</span>
                <input
                  required
                  value={form.contact_name}
                  onChange={(e) => setForm({ ...form, contact_name: e.target.value })}
                  placeholder="Your full name"
                  className="mt-1.5 min-h-[42px] w-full rounded-lg border border-[#CBD5E1] px-3 text-sm text-[#0E1B2A]"
                />
              </label>
              <label className="block text-sm">
                <span className="font-medium text-[#0E1B2A]">Work email</span>
                <input
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  placeholder="name@hospital.org"
                  className="mt-1.5 min-h-[42px] w-full rounded-lg border border-[#CBD5E1] px-3 text-sm text-[#0E1B2A]"
                />
              </label>
              <label className="block text-sm">
                <span className="font-medium text-[#0E1B2A]">Phone</span>
                <input
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  placeholder="+91-..."
                  className="mt-1.5 min-h-[42px] w-full rounded-lg border border-[#CBD5E1] px-3 text-sm text-[#0E1B2A]"
                />
              </label>
              <label className="block text-sm">
                <span className="font-medium text-[#0E1B2A]">Department</span>
                <input
                  value={form.department}
                  onChange={(e) => setForm({ ...form, department: e.target.value })}
                  placeholder="e.g. Cardiology or Pathology"
                  className="mt-1.5 min-h-[42px] w-full rounded-lg border border-[#CBD5E1] px-3 text-sm text-[#0E1B2A]"
                />
              </label>
              <label className="block text-sm">
                <span className="font-medium text-[#0E1B2A]">Product interest</span>
                <select
                  value={form.product}
                  onChange={(e) => setForm({ ...form, product: e.target.value })}
                  className="mt-1.5 min-h-[42px] w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm text-[#0E1B2A]"
                >
                  <option value="OncoTrace Diagnostic Suite">OncoTrace Diagnostic Suite</option>
                  <option value="OncoScreen NGS Panel">OncoScreen NGS Panel</option>
                  <option value="Automated Hematology Analyzer">Automated Hematology Analyzer</option>
                  <option value="CardioFlow Biomarker Assay">CardioFlow Biomarker Assay</option>
                  <option value="OncoVax Cold-Chain Kit">OncoVax Cold-Chain Kit</option>
                </select>
              </label>
            </div>

            <div className="flex flex-wrap gap-5 pt-1 text-sm text-[#0E1B2A]">
              <label className="inline-flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={form.consent_email}
                  onChange={(e) => setForm({ ...form, consent_email: e.target.checked })}
                  className="h-4 w-4 accent-[#0D7A6F]"
                />
                Contact me by email
              </label>
              <label className="inline-flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={form.consent_phone}
                  onChange={(e) => setForm({ ...form, consent_phone: e.target.checked })}
                  className="h-4 w-4 accent-[#0D7A6F]"
                />
                Contact me by phone
              </label>
            </div>

            <label className="block text-sm">
              <span className="font-medium text-[#0E1B2A]">How can our team help?</span>
              <textarea
                rows={3}
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                placeholder="Share your requirements or preferred follow-up window..."
                className="mt-1.5 w-full rounded-lg border border-[#CBD5E1] px-3 py-2 text-sm text-[#0E1B2A]"
              />
            </label>

            <Button type="submit" variant="primary" size="lg" loading={busy}>
              Submit inquiry
            </Button>
          </form>
        )}
      </div>
    </div>
  );
}
