"use client";

import React, { useCallback, useEffect, useState } from "react";
import { CheckCircle2 } from "lucide-react";
import { apiFetch, ApiClientError } from "@/lib/api";
import { formatDateTime, formatKey, SEGMENT_LABELS } from "@/lib/labels";
import { TenantPolicy } from "@/lib/types";
import { Button } from "./ui/Button";
import { PageHeader } from "./ui/PageHeader";
import { ErrorState, LoadingSkeleton } from "./ui/StateViews";
import { StatusChip } from "./ui/StatusChip";

interface Props {
  token: string;
  role: string;
}

const WEIGHT_LABELS: Record<string, string> = {
  explicit_intent: "Buyer request type",
  product_therapy_fit: "Product & clinical match",
  business_potential: "Estimated deal size",
  engagement: "Recent engagement",
  urgency: "Requested timeline",
  territory_coverage: "Territory team availability",
  prior_interactions: "Past relationship history",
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
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setErr(null);
    try {
      const me = await apiFetch<{ policy: TenantPolicy; policy_version: number }>("/v1/auth/me", { token });
      setPolicy(me.policy);
      setPolicyVersion(me.policy_version);
      setWeights(me.policy.segment_weights[segment] || me.policy.segment_weights.hospital);
      setAutoAssign(Boolean(me.policy.routing?.auto_commit_single_candidate));
      if (role === "admin" || role === "operations" || role === "manager") {
        const a = await apiFetch<{ items: typeof audits }>("/v1/audit?limit=15", { token });
        setAudits(a.items);
      } else {
        setAudits([]);
      }
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Could not load workspace settings.");
    } finally {
      setLoading(false);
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
      setMsg(
        `Saved priority rules (Revision ${res.policy_version}). Existing scored inquiries keep their original record.`
      );
      await loadData();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Could not save workspace settings.");
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <PageHeader title="Settings" subtitle="Priority weighting and team assignment rules" />
        <LoadingSkeleton label="Loading priority settings..." />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings"
        subtitle="Adjust how buyer inquiries are prioritized across customer types and inspect compliance audit logs."
      />

      {err && <ErrorState message={err} onRetry={loadData} />}
      {msg && (
        <div className="flex items-center gap-2 rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] p-3.5 text-sm text-[#065F46]">
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{msg}</span>
        </div>
      )}

      <form onSubmit={handleSave} className="rounded-xl border border-[#E4E7EC] bg-white p-5 sm:p-6 space-y-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-display text-base font-semibold text-[#0E1B2A]">
              Lead priority weighting (Revision {policyVersion})
            </h2>
            <p className="text-xs text-[#475569]">
              Weights must add up to 100 points for each customer type.
            </p>
          </div>
          <select
            aria-label="Customer type"
            value={segment}
            onChange={(e) => setSegment(e.target.value)}
            className="min-h-[40px] rounded-lg border border-[#CBD5E1] bg-white px-3 text-xs font-medium text-[#0E1B2A]"
          >
            {Object.entries(SEGMENT_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {Object.entries(weights).map(([k, val]) => (
            <label key={k} className="block rounded-lg border border-[#E4E7EC] bg-[#FAF9F6] p-3 text-xs">
              <span className="font-medium text-[#0E1B2A]">{WEIGHT_LABELS[k] || formatKey(k)}</span>
              <input
                type="number"
                min={0}
                max={100}
                disabled={!canEdit}
                value={val}
                onChange={(e) => setWeights({ ...weights, [k]: Number(e.target.value) })}
                className="mt-1.5 min-h-[38px] w-full rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-sm font-semibold tabular-nums text-[#0E1B2A] disabled:bg-[#F2F4F3]"
              />
            </label>
          ))}
        </div>

        <div className="flex flex-col gap-3 border-t border-[#F2F4F3] pt-4 sm:flex-row sm:items-center sm:justify-between">
          <label className="inline-flex items-center gap-2 text-xs text-[#0E1B2A]">
            <input
              type="checkbox"
              disabled={!canEdit}
              checked={autoAssign}
              onChange={(e) => setAutoAssign(e.target.checked)}
              className="h-4 w-4 accent-[#0D7A6F]"
            />
            Automatically assign when only one specialist matches an approved inquiry
          </label>
          <StatusChip
            label={`Total points: ${weightSum} / 100`}
            tone={Math.abs(weightSum - 100) < 0.01 ? "ok" : "risk"}
          />
        </div>

        {canEdit ? (
          <Button type="submit" variant="primary" loading={busy} disabled={Math.abs(weightSum - 100) > 0.01}>
            Save updated rules
          </Button>
        ) : (
          <p className="text-xs text-[#475569]">
            Switch to Operations Lead or Workspace Admin using the profile menu to edit scoring rules.
          </p>
        )}
      </form>

      {audits.length > 0 && (
        <section className="rounded-xl border border-[#E4E7EC] bg-white p-5 space-y-3">
          <div>
            <h2 className="font-display text-base font-semibold text-[#0E1B2A]">Recent compliance activity</h2>
            <p className="text-xs text-[#475569]">Immutable audit trail of approvals, edits, and assignments.</p>
          </div>
          <div className="divide-y divide-[#F2F4F3] text-xs">
            {audits.map((a) => (
              <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <div>
                  <span className="font-semibold text-[#0E1B2A]">{a.actor_name}</span>{" "}
                  <span className="text-[#475569]">completed</span>{" "}
                  <span className="font-medium text-[#0B5B53]">{formatKey(a.action)}</span>{" "}
                  <span className="text-[#475569]">on {formatKey(a.entity_type)}</span>
                </div>
                <span className="tabular-nums text-[#64748B]">{formatDateTime(a.recorded_at)}</span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
