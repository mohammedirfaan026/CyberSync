"use client";

import React, { useCallback, useEffect, useState } from "react";
import { apiFetch, ApiClientError } from "@/lib/api";
import { formatCurrency, humanizeLabel, SLA_LABELS, SOURCE_LABELS, STAGE_LABELS, TERRITORY_LABELS } from "@/lib/labels";
import { AnalyticsOverview } from "@/lib/types";
import { StatusPill } from "./StatusPill";

interface Props {
  token: string;
  role: string;
  onOpenOpportunity: (oppId: string) => void;
}

export function OverviewView({ token, role, onOpenOpportunity }: Props) {
  const [data, setData] = useState<AnalyticsOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [territory, setTerritory] = useState("");
  const [source, setSource] = useState("");
  const [activeDrill, setActiveDrill] = useState<"stalled" | "uncovered" | "open">("stalled");
  const [showModelEval, setShowModelEval] = useState(false);

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (territory) params.set("territory", territory);
      if (source) params.set("source", source);
      const qs = params.toString() ? `?${params.toString()}` : "";
      const res = await apiFetch<AnalyticsOverview>(`/v1/analytics/overview${qs}`, { token });
      setData(res);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not load overview metrics.");
    } finally {
      setLoading(false);
    }
  }, [token, territory, source]);

  useEffect(() => {
    loadAnalytics();
  }, [loadAnalytics]);

  if (loading && !data) {
    return <div className="rounded-xl border border-[#E2E8F0] bg-white p-8 text-sm text-[#475569]">Loading team overview...</div>;
  }

  if (error) {
    return (
      <div className="rounded-lg border border-[#FECDD3] bg-[#FFF1F2] p-4 text-sm text-[#9F1239]" role="alert">
        {error}
      </div>
    );
  }

  if (!data) return null;

  const drillRows = data.drilldowns[activeDrill] || [];
  const isLeadership = role === "leadership";

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-[#0F172A]">Commercial pipeline overview</h1>
          <p className="text-sm text-[#475569]">
            Live numbers reconciled directly from inquiries, assignments, and follow-up activity.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <select
            value={territory}
            onChange={(e) => setTerritory(e.target.value)}
            className="min-h-[40px] rounded-lg border border-[#CBD5E1] bg-white px-3 text-xs font-medium"
          >
            <option value="">All regions</option>
            {Object.entries(TERRITORY_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <select
            value={source}
            onChange={(e) => setSource(e.target.value)}
            className="min-h-[40px] rounded-lg border border-[#CBD5E1] bg-white px-3 text-xs font-medium"
          >
            <option value="">All channels</option>
            {Object.entries(SOURCE_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Top Actionable KPIs */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <button
          type="button"
          onClick={() => setActiveDrill("stalled")}
          className={`text-left rounded-xl border p-4 transition-colors ${
            activeDrill === "stalled" ? "border-[#9F1239] bg-[#FFF1F2]" : "border-[#E2E8F0] bg-white hover:bg-[#F8FAFC]"
          }`}
        >
          <div className="text-xs font-medium text-[#475569]">Overdue / stalled deals</div>
          <div className="mt-1 text-2xl font-bold tabular-nums text-[#9F1239]">
            {data.pipeline_health.stalled_opportunities}
          </div>
          <div className="mt-1 text-xs text-[#475569]">Click to inspect records</div>
        </button>

        <button
          type="button"
          onClick={() => setActiveDrill("uncovered")}
          className={`text-left rounded-xl border p-4 transition-colors ${
            activeDrill === "uncovered" ? "border-[#92400E] bg-[#FFFBEB]" : "border-[#E2E8F0] bg-white hover:bg-[#F8FAFC]"
          }`}
        >
          <div className="text-xs font-medium text-[#475569]">Waiting for an owner</div>
          <div className="mt-1 text-2xl font-bold tabular-nums text-[#92400E]">
            {data.pipeline_health.uncovered_opportunities}
          </div>
          <div className="mt-1 text-xs text-[#475569]">Qualified but unassigned</div>
        </button>

        <button
          type="button"
          onClick={() => setActiveDrill("open")}
          className={`text-left rounded-xl border p-4 transition-colors ${
            activeDrill === "open" ? "border-[#0F766E] bg-[#F0FDFA]" : "border-[#E2E8F0] bg-white hover:bg-[#F8FAFC]"
          }`}
        >
          <div className="text-xs font-medium text-[#475569]">Open active deals</div>
          <div className="mt-1 text-2xl font-bold tabular-nums text-[#0F172A]">
            {data.pipeline_health.open_opportunities}
          </div>
          <div className="mt-1 text-xs text-[#475569]">
            Closed: {data.pipeline_health.won_count} won / {data.pipeline_health.lost_count} lost
          </div>
        </button>

        <div className="rounded-xl border border-[#E2E8F0] bg-white p-4">
          <div className="text-xs font-medium text-[#475569]">Average time to assign</div>
          <div className="mt-1 text-2xl font-bold tabular-nums text-[#0F172A]">
            {data.pipeline_health.mean_assignment_hours !== null
              ? `${data.pipeline_health.mean_assignment_hours}h`
              : "N/A"}
          </div>
          <div className="mt-1 text-xs text-[#475569]">
            Across {data.pipeline_health.assigned_cases_sample} assigned deals
          </div>
        </div>
      </div>

      {/* Clickable Drill-Down Records (hidden for leadership aggregate-only or anonymized) */}
      {!isLeadership && (
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-[#0F172A]">
              {activeDrill === "stalled"
                ? `Overdue & stalled deals (${drillRows.length})`
                : activeDrill === "uncovered"
                  ? `Unassigned deals (${drillRows.length})`
                  : `All open deals (${drillRows.length})`}
            </h2>
          </div>
          {drillRows.length === 0 ? (
            <p className="text-sm text-[#475569]">No records in this view right now.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#E2E8F0] text-[#475569]">
                    <th className="py-2 pr-3 font-medium">Hospital / Account</th>
                    <th className="py-2 pr-3 font-medium">Product</th>
                    <th className="py-2 pr-3 font-medium">Owner</th>
                    <th className="py-2 pr-3 font-medium">Stage</th>
                    <th className="py-2 pr-3 font-medium">Follow-up Status</th>
                    <th className="py-2 pr-3 font-medium">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {drillRows.map((row) => {
                    const slaKey = String(row.sla_status || "on_track");
                    const sla = SLA_LABELS[slaKey] || { label: slaKey, tone: "muted" as const };
                    return (
                      <tr key={String(row.opportunity_id)} className="border-b border-[#F1F5F9] last:border-none">
                        <td className="py-2.5 pr-3 font-medium text-[#0F172A]">
                          {String(row.organization_name)}
                          {row.department ? <span className="text-[#475569] font-normal"> · {String(row.department)}</span> : null}
                        </td>
                        <td className="py-2.5 pr-3">{String(row.product)}</td>
                        <td className="py-2.5 pr-3">{row.owner_name ? String(row.owner_name) : "Unassigned"}</td>
                        <td className="py-2.5 pr-3">{humanizeLabel(STAGE_LABELS, String(row.stage))}</td>
                        <td className="py-2.5 pr-3">
                          <StatusPill label={sla.label} tone={sla.tone} />
                        </td>
                        <td className="py-2.5 pr-3">
                          <button
                            type="button"
                            onClick={() => onOpenOpportunity(String(row.opportunity_id))}
                            className="font-semibold text-[#0F766E] underline"
                          >
                            Open deal
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Funnel + Pipeline Value */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-5 space-y-3">
          <h2 className="text-base font-semibold text-[#0F172A]">Inquiry funnel</h2>
          <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-3">
            <div className="rounded-lg bg-[#F8FAFC] p-3">
              <div className="text-[#475569]">Unique inquiries</div>
              <div className="mt-1 text-xl font-bold tabular-nums text-[#0F172A]">{data.funnel.canonical_leads}</div>
              <div className="text-[11px] text-[#475569]">
                +{data.funnel.repeat_duplicates} repeat submissions merged
              </div>
            </div>
            <div className="rounded-lg bg-[#F8FAFC] p-3">
              <div className="text-[#475569]">Needs review</div>
              <div className="mt-1 text-xl font-bold tabular-nums text-[#92400E]">{data.funnel.review_count}</div>
            </div>
            <div className="rounded-lg bg-[#F8FAFC] p-3">
              <div className="text-[#475569]">Lead-to-deal rate</div>
              <div className="mt-1 text-xl font-bold tabular-nums text-[#065F46]">
                {data.funnel.lead_to_opportunity_rate !== null
                  ? `${Math.round(data.funnel.lead_to_opportunity_rate * 100)}%`
                  : "N/A"}
              </div>
              <div className="text-[11px] text-[#475569]">
                {data.funnel.qualified_count} / {data.funnel.canonical_leads}
              </div>
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-[#E2E8F0] bg-white p-5 space-y-3">
          <h2 className="text-base font-semibold text-[#0F172A]">Estimated 60-day pipeline</h2>
          {data.estimated_pipeline_by_currency.length === 0 ? (
            <p className="text-sm text-[#475569]">No open deals with both amount and prediction yet.</p>
          ) : (
            data.estimated_pipeline_by_currency.map((p) => (
              <div key={p.currency} className="rounded-lg bg-[#F8FAFC] p-3.5 space-y-1">
                <div className="flex items-baseline justify-between">
                  <span className="text-xs text-[#475569]">Weighted expected value ({p.currency})</span>
                  <span className="text-xl font-bold tabular-nums text-[#0F172A]">
                    {formatCurrency(p.illustrative_expected_value, p.currency)}
                  </span>
                </div>
                <div className="text-xs text-[#475569]">
                  Out of {formatCurrency(p.total_nominal_amount, p.currency)} across {p.included_count} scored deals (
                  {p.excluded_missing_amount_or_pred} excluded due to missing amount or prediction).
                </div>
                <div className="text-[11px] font-medium text-[#115E59]">{p.label}</div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Channel, Territory & Team Workload */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-5 space-y-3">
          <h2 className="text-base font-semibold text-[#0F172A]">Channel effectiveness</h2>
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#E2E8F0] text-[#475569]">
                <th className="py-2 font-medium">Channel</th>
                <th className="py-2 font-medium">Unique Inquiries</th>
                <th className="py-2 font-medium">Qualified</th>
                <th className="py-2 font-medium">Rate</th>
              </tr>
            </thead>
            <tbody>
              {data.source_breakdown.map((s) => (
                <tr key={s.source} className="border-b border-[#F1F5F9] last:border-none">
                  <td className="py-2 font-medium text-[#0F172A]">{humanizeLabel(SOURCE_LABELS, s.source)}</td>
                  <td className="py-2 tabular-nums">{s.canonical_leads}</td>
                  <td className="py-2 tabular-nums">{s.qualified}</td>
                  <td className="py-2 tabular-nums">{s.rate !== null ? `${Math.round(s.rate * 100)}%` : "N/A"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="rounded-xl border border-[#E2E8F0] bg-white p-5 space-y-3">
          <h2 className="text-base font-semibold text-[#0F172A]">Team workload</h2>
          <div className="space-y-2.5">
            {data.rep_workloads.map((r) => (
              <div key={r.rep_membership_id} className="text-xs space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-[#0F172A]">
                    {r.full_name} {r.availability !== "available" ? "(On leave)" : ""}
                  </span>
                  <span className="tabular-nums text-[#475569]">
                    {r.active_assignments} / {r.capacity} ({r.workload_pct}%)
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-[#E2E8F0]">
                  <div
                    className={`h-2 rounded-full ${r.stalled_count > 0 ? "bg-[#9F1239]" : "bg-[#0F766E]"}`}
                    style={{ width: `${Math.min(100, r.workload_pct)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Model Accuracy & Calibration Disclosure */}
      {data.ml_evaluation && (
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-[#0F172A]">Prediction model accuracy (technical details)</h2>
              <p className="text-xs text-[#475569]">{data.ml_evaluation.training_label}</p>
            </div>
            <button
              type="button"
              onClick={() => setShowModelEval(!showModelEval)}
              className="min-h-[38px] rounded-lg border border-[#CBD5E1] px-3.5 text-xs font-medium text-[#0F172A]"
            >
              {showModelEval ? "Hide model report" : "View model evaluation"}
            </button>
          </div>

          {showModelEval && (
            <div className="space-y-4 border-t border-[#E2E8F0] pt-4 text-xs">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded bg-[#F8FAFC] p-3">
                  <div className="text-[#475569]">Held-out test sample</div>
                  <div className="mt-1 font-bold tabular-nums text-[#0F172A]">
                    {data.ml_evaluation.split_summary.test_samples} records ({data.ml_evaluation.split_summary.test_organizations} unseen orgs)
                  </div>
                </div>
                <div className="rounded bg-[#F8FAFC] p-3">
                  <div className="text-[#475569]">Brier score (lower is better)</div>
                  <div className="mt-1 font-bold tabular-nums text-[#065F46]">
                    {data.ml_evaluation.held_out_test.model.brier_score} vs{" "}
                    {data.ml_evaluation.held_out_test.baseline_training_prevalence.brier_score} baseline
                  </div>
                </div>
                <div className="rounded bg-[#F8FAFC] p-3">
                  <div className="text-[#475569]">Average Precision</div>
                  <div className="mt-1 font-bold tabular-nums text-[#0F172A]">
                    {data.ml_evaluation.held_out_test.model.average_precision} vs{" "}
                    {data.ml_evaluation.held_out_test.baseline_training_prevalence.average_precision} baseline
                  </div>
                </div>
                <div className="rounded bg-[#F8FAFC] p-3">
                  <div className="text-[#475569]">ROC-AUC</div>
                  <div className="mt-1 font-bold tabular-nums text-[#0F172A]">
                    {data.ml_evaluation.held_out_test.model.roc_auc ?? "N/A"}
                  </div>
                </div>
              </div>
              <div>
                <div className="mb-1.5 font-semibold text-[#0F172A]">5-bin probability calibration (test window)</div>
                <div className="grid grid-cols-5 gap-2">
                  {data.ml_evaluation.calibration_bins.map((b) => (
                    <div key={b.bin} className="rounded border border-[#E2E8F0] p-2 text-center">
                      <div className="text-[#475569]">Bin {b.bin} (n={b.count})</div>
                      <div className="mt-1 font-semibold tabular-nums text-[#0F172A]">
                        Pred {Math.round(b.predicted_mean * 100)}%
                      </div>
                      <div className="tabular-nums text-[#0F766E]">Actual {Math.round(b.observed_rate * 100)}%</div>
                    </div>
                  ))}
                </div>
              </div>
              <p className="text-[#475569]">
                {data.ml_evaluation.quality_assessment} Excluded {data.ml_evaluation.split_summary.excluded_immature_lt_60d} immature records younger than 60 days.
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
