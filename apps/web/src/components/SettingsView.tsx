"use client";

import React, { useCallback, useEffect, useState } from "react";
import { CheckCircle2, AlertCircle } from "lucide-react";
import { apiFetch, ApiClientError } from "@/lib/api";
import { formatDateTime } from "@/lib/labels";
import { TenantPolicy } from "@/lib/types";

interface Props {
  token: string;
  role: string;
}

const WEIGHT_LABELS: Record<string, string> = {
  explicit_intent: "Buyer request type",
  product_therapy_fit: "Product & therapy match",
  business_potential: "Estimated order size",
  engagement: "Engagement activity",
  urgency: "Requested timeline",
  territory_coverage: "Active team coverage",
  prior_interactions: "Past organization history",
};

export function SettingsView({ token, role }: Props) {
  const [policy, setPolicy] = useState<TenantPolicy | null>(null);
  const [policyVersion, setPolicyVersion] = useState(1);
  const [segment, setSegment] = useState("hospital");
  const [weights, setWeights] = useState<Record<string, number>>({});
  const [autoAssign, setAutoAssign] = useState(false);
  const [audits, setAudits] = useState<
    Array<{ id: string; actor_name: string; action: string; entity_type: string; entity_id: string; recorded_at: string }>
  >([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      const me = await apiFetch<{ policy: TenantPolicy; policy_version: number }>("/v1/auth/me", { token });
      setPolicy(me.policy);
      setPolicyVersion(me.policy_version);
      setWeights(me.policy.segment_weights[segment] || me.policy.segment_weights.hospital);
      setAutoAssign(Boolean(me.policy.routing?.auto_commit_single_candidate));
      if (role === "admin" || role === "operations" || role === "manager") {
        const a = await apiFetch<{ items: typeof audits }>("/v1/audit?limit=15", { token });
        setAudits(a.items);
      }
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Could not load rules.");
    }
  }, [token, role, segment]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    if (policy?.segment_weights?.[segment]) {
      setWeights(policy.segment_weights[segment]);
    }
  }, [segment, policy]);

  const weightSum = Object.values(weights).reduce((a, b) => a + Number(b || 0), 0);
  const canEdit = role === "admin" || role === "operations";

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    setErr(null);
    try {
      const res = await apiFetch<{ policy_version: number; policy: TenantPolicy }>("/v1/settings/policies", {
        method: "PUT",
        token,
        body: {
          expected_policy_version: policyVersion,
          segment_weights: { [segment]: weights },
          routing: { auto_commit_single_candidate: autoAssign },
        },
      });
      setPolicy(res.policy);
      setPolicyVersion(res.policy_version);
      setMsg(`Saved scoring rules (Version ${res.policy_version}). Past scored leads keep their snapshot.`);
      await loadData();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Could not save rules.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-[#0F172A]">Scoring rules & audit history</h1>
        <p className="text-sm text-[#475569]">
          Adjust how leads are scored for each customer type (weights must add up to 100) and inspect change history.
        </p>
      </div>

      {err && (
        <div className="flex items-center gap-2 rounded-lg border border-[#FECDD3] bg-[#FFF1F2] p-3 text-sm text-[#9F1239]">
          <AlertCircle className="h-4 w-4" />
          <span>{err}</span>
        </div>
      )}
      {msg && (
        <div className="flex items-center gap-2 rounded-lg border border-[#A7F3D0] bg-[#ECFDF5] p-3 text-sm text-[#065F46]">
          <CheckCircle2 className="h-4 w-4" />
          <span>{msg}</span>
        </div>
      )}

      <form onSubmit={handleSave} className="rounded-xl border border-[#E2E8F0] bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-sm font-semibold text-[#0F172A]">
            Scoring weights (Policy v{policyVersion})
          </div>
          <select
            value={segment}
            onChange={(e) => setSegment(e.target.value)}
            className="rounded-lg border border-[#CBD5E1] bg-white px-3 py-1.5 text-xs font-medium"
          >
            <option value="hospital">Hospital</option>
            <option value="laboratory">Diagnostic Lab</option>
            <option value="distributor">Distributor</option>
            <option value="hcp">Doctor / HCP</option>
            <option value="clinic">Clinic</option>
            <option value="research">Research Center</option>
          </select>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {Object.entries(weights).map(([k, val]) => (
            <label key={k} className="block rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-xs">
              <span className="font-medium text-[#0F172A]">{WEIGHT_LABELS[k] || k}</span>
              <input
                type="number"
                min={0}
                max={100}
                disabled={!canEdit}
                value={val}
                onChange={(e) => setWeights({ ...weights, [k]: Number(e.target.value) })}
                className="mt-1.5 w-full rounded border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-sm font-semibold tabular-nums"
              />
            </label>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <label className="inline-flex items-center gap-2 text-xs text-[#0F172A]">
            <input
              type="checkbox"
              disabled={!canEdit}
              checked={autoAssign}
              onChange={(e) => setAutoAssign(e.target.checked)}
              className="h-4 w-4 accent-[#0F766E]"
            />
            Automatically assign when only one eligible rep matches a qualified inquiry
          </label>
          <span className={`text-xs font-semibold tabular-nums ${Math.abs(weightSum - 100) < 0.01 ? "text-[#065F46]" : "text-[#9F1239]"}`}>
            Total points: {weightSum} / 100
          </span>
        </div>

        {canEdit ? (
          <button
            type="submit"
            disabled={busy || Math.abs(weightSum - 100) > 0.01}
            className="min-h-[44px] rounded-lg bg-[#0F766E] px-5 text-sm font-medium text-white hover:bg-[#0D645D] disabled:opacity-50"
          >
            {busy ? "Saving..." : "Publish New Scoring Rules"}
          </button>
        ) : (
          <p className="text-xs text-[#475569]">Switch to Operations or Workspace Admin role to edit rules.</p>
        )}
      </form>

      {audits.length > 0 && (
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-5 space-y-3">
          <h2 className="text-base font-semibold text-[#0F172A]">Recent activity & audit log</h2>
          <div className="divide-y divide-[#F1F5F9] text-xs">
            {audits.map((a) => (
              <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div>
                  <span className="font-semibold text-[#0F172A]">{a.actor_name}</span>{" "}
                  <span className="text-[#475569]">performed</span>{" "}
                  <span className="font-medium text-[#0F766E]">{a.action.replace(/_/g, " ")}</span>{" "}
                  <span className="text-[#475569]">on {a.entity_type}</span>
                </div>
                <span className="tabular-nums text-[#475569]">{formatDateTime(a.recorded_at)}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
