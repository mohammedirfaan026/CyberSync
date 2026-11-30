"use client";

import React, { useCallback, useEffect, useState } from "react";
import { ArrowUpRight, ChevronDown, ChevronUp, Info } from "lucide-react";
import { apiFetch, ApiClientError } from "@/lib/api";
import { formatCurrency, formatKey, humanizeLabel, SOURCE_LABELS, STAGE_LABELS, TERRITORY_LABELS } from "@/lib/labels";
import { AnalyticsOverview } from "@/lib/types";
import { NavDestination } from "./AppShell";
import { Button } from "./ui/Button";
import { Drawer } from "./ui/Drawer";
import { PageHeader } from "./ui/PageHeader";
import { ErrorState, LoadingSkeleton } from "./ui/StateViews";
import { StatusChip } from "./ui/StatusChip";

interface Props {
  token: string;
  role: string;
  onOpenOpportunity: (oppId: string) => void;
  onNavigate: (tab: NavDestination) => void;
}

type DrillKind = "open" | "stalled" | "uncovered" | null;

export function InsightsView({ token, role, onOpenOpportunity, onNavigate }: Props) {
  const [data, setData] = useState<AnalyticsOverview | null>(null);
  const [territory, setTerritory] = useState("");
  const [source, setSource] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [drillKind, setDrillKind] = useState<DrillKind>(null);
  const [showModelDetails, setShowModelDetails] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (territory) params.set("territory", territory);
      if (source) params.set("source", source);
      const q = params.toString() ? `?${params.toString()}` : "";
      const res = await apiFetch<AnalyticsOverview>(`/v1/analytics/overview${q}`, { token });
      setData(res);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not load commercial insights.");
    } finally {
      setLoading(false);
    }
  }, [token, territory, source]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  if (loading) {
    return (
      <div className="space-y-4">
        <PageHeader title="Insights" subtitle="Commercial pipeline health and territory coverage" />
        <LoadingSkeleton label="Summarizing pipeline metrics..." />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="space-y-4">
        <PageHeader title="Insights" subtitle="Commercial pipeline health and territory coverage" />
        <ErrorState message={error || "No metrics returned."} onRetry={loadData} />
      </div>
    );
  }

  const openCount = data.pipeline_health.open_opportunities;
  const uncoveredCount = data.pipeline_health.uncovered_opportunities;
  const stalledCount = data.pipeline_health.stalled_opportunities;
  const coveragePct = openCount > 0 ? Math.round(((openCount - uncoveredCount) / openCount) * 100) : 100;
  const compliancePct = openCount > 0 ? Math.round(((openCount - stalledCount) / openCount) * 100) : 100;
  const primaryMoney = data.estimated_pipeline_by_currency[0];
  const sortedSources = [...data.source_breakdown].sort((a, b) => (b.rate ?? 0) - (a.rate ?? 0));

  const drillRows =
    drillKind === "open"
      ? data.drilldowns.open
      : drillKind === "stalled"
        ? data.drilldowns.stalled
        : drillKind === "uncovered"
          ? data.drilldowns.uncovered
          : [];

  const drillTitle =
    drillKind === "open"
      ? "Active opportunities"
      : drillKind === "stalled"
        ? "Overdue follow-ups needing recovery"
        : "Uncovered opportunities needing an owner";

  return (
    <div className="space-y-6">
      <PageHeader
        title="Insights"
        subtitle="A plain-English summary of commercial demand, follow-up compliance, lead sources, and territory capacity."
        actions={
          <div className="flex flex-wrap gap-2">
            <select
              aria-label="Filter by territory"
              value={territory}
              onChange={(e) => setTerritory(e.target.value)}
              className="min-h-[40px] rounded-lg border border-[#CBD5E1] bg-white px-3 text-xs font-medium text-[#0E1B2A]"
            >
              <option value="">All territories</option>
              {Object.entries(TERRITORY_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter by lead source"
              value={source}
              onChange={(e) => setSource(e.target.value)}
              className="min-h-[40px] rounded-lg border border-[#CBD5E1] bg-white px-3 text-xs font-medium text-[#0E1B2A]"
            >
              <option value="">All lead sources</option>
              {Object.entries(SOURCE_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </div>
        }
      />

      {/* Story-driven top cards with click-to-drill-down */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <button
          type="button"
          onClick={() => setDrillKind("open")}
          className="group relative overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white p-5 text-left transition-all hover:shadow-[0_4px_16px_rgba(79,70,229,0.08)] hover:border-[#C7D2FE]"
        >
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-[#64748B]">
            <span>Expected pipeline value</span>
            <div className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-[#EEF2FF] text-[#4F46E5] group-hover:bg-[#4F46E5] group-hover:text-white transition-colors">
              <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
            </div>
          </div>
          <div className="mt-3 font-display text-3xl font-extrabold tracking-tight text-[#0F172A]">
            {primaryMoney
              ? formatCurrency(primaryMoney.illustrative_expected_value, primaryMoney.currency)
              : "No priced deals"}
          </div>
          <p className="mt-1.5 text-xs text-[#64748B]">
            Demo forecast estimate from {primaryMoney?.included_count ?? 0} priced deals · Click to inspect
          </p>
          <div className="absolute bottom-0 left-0 right-0 h-1 bg-gradient-to-r from-[#4F46E5] to-[#7C3AED] opacity-0 group-hover:opacity-100 transition-opacity"></div>
        </button>

        <button
          type="button"
          onClick={() => setDrillKind("stalled")}
          className="group relative overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white p-5 text-left transition-all hover:shadow-[0_4px_16px_rgba(16,185,129,0.08)] hover:border-[#A7F3D0]"
        >
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-[#64748B]">
            <span>Follow-up compliance</span>
            <div className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-[#ECFDF5] text-[#059669] group-hover:bg-[#059669] group-hover:text-white transition-colors">
              <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
            </div>
          </div>
          <div className="mt-3 font-display text-3xl font-extrabold tracking-tight text-[#0F172A]">{compliancePct}% on track</div>
          <p className="mt-1.5 text-xs text-[#64748B]">
            {stalledCount} overdue across {openCount} open deals · Click to drill down
          </p>
          <div className="absolute bottom-0 left-0 right-0 h-1 bg-gradient-to-r from-[#10B981] to-[#34D399] opacity-0 group-hover:opacity-100 transition-opacity"></div>
        </button>

        <button
          type="button"
          onClick={() => setDrillKind("uncovered")}
          className="group relative overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white p-5 text-left transition-all hover:shadow-[0_4px_16px_rgba(59,130,246,0.08)] hover:border-[#BFDBFE]"
        >
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-[#64748B]">
            <span>Assignment coverage</span>
            <div className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-[#EFF6FF] text-[#2563EB] group-hover:bg-[#2563EB] group-hover:text-white transition-colors">
              <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
            </div>
          </div>
          <div className="mt-3 font-display text-3xl font-extrabold tracking-tight text-[#2563EB]">{coveragePct}% covered</div>
          <p className="mt-1.5 text-xs text-[#64748B]">
            {uncoveredCount} waiting for a specialist owner · Click to view
          </p>
          <div className="absolute bottom-0 left-0 right-0 h-1 bg-gradient-to-r from-[#2563EB] to-[#3B82F6] opacity-0 group-hover:opacity-100 transition-opacity"></div>
        </button>

        <div className="relative overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white p-5">
          <div className="text-xs font-semibold uppercase tracking-wider text-[#64748B]">Duplicates & review backlog</div>
          <div className="mt-3 font-display text-3xl font-extrabold tracking-tight text-[#0F172A]">
            {data.funnel.repeat_duplicates} <span className="text-sm font-semibold text-[#64748B]">merged</span>
          </div>
          <p className="mt-1.5 text-xs text-[#64748B]">
            {data.funnel.review_count} inquiries need human checks from {data.funnel.raw_submissions} total entries.
          </p>
          <div className="absolute bottom-0 left-0 right-0 h-1 bg-[#CBD5E1]"></div>
        </div>
      </div>

      {/* Synthetic Estimate Transparency Notice */}
      <div className="flex items-start gap-3 rounded-2xl border border-[#C7D2FE] bg-[#EEF2FF]/60 px-5 py-3.5 text-xs text-[#4338CA] shadow-sm">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#4F46E5]" aria-hidden="true" />
        <div>
          <span className="font-bold">Synthetic & demo estimate notice:</span> Revenue forecasts and conversion
          probabilities shown in this environment are simulated benchmark estimates calibrated on historical demo fixtures,
          not live commercial accounting figures.
        </div>
      </div>

      {/* Narrative Columns: Lead Sources & Territory Balance */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-[#E2E8F0] bg-white p-6 shadow-sm">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-base font-bold text-[#0F172A]">Best-performing lead sources</h2>
              <p className="mt-0.5 text-xs text-[#64748B]">
                Channels generating unique inquiries and moving into active sales evaluations.
              </p>
            </div>
            <span className="rounded-lg bg-[#EEF2FF] px-2 py-1 text-[11px] font-bold text-[#4F46E5]">Conversion</span>
          </div>

          <div className="mt-5 space-y-3.5">
            {sortedSources.map((src) => {
              const ratePct = src.rate !== null ? Math.round(src.rate * 100) : 0;
              return (
                <div key={src.source} className="space-y-1.5 rounded-xl border border-[#F1F5F9] bg-[#F8FAFC] p-3.5 transition-colors hover:bg-white hover:border-[#CBD5E1]">
                  <div className="flex items-center justify-between text-sm">
                    <span className="font-semibold text-[#0F172A]">
                      {humanizeLabel(SOURCE_LABELS, src.source, src.source)}
                    </span>
                    <span className="text-xs font-bold text-[#4F46E5]">
                      {src.qualified}/{src.canonical_leads} approved ({ratePct}%)
                    </span>
                  </div>
                  <div className="h-2.5 overflow-hidden rounded-full bg-[#E2E8F0]">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#4F46E5] to-[#7C3AED]"
                      style={{ width: `${ratePct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section className="rounded-2xl border border-[#E2E8F0] bg-white p-6 shadow-sm">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-base font-bold text-[#0F172A]">Workload balance by territory</h2>
              <p className="mt-0.5 text-xs text-[#64748B]">
                Open pipeline volume compared with overdue deals across each healthcare region.
              </p>
            </div>
            <span className="rounded-lg bg-[#F8FAFC] px-2 py-1 text-[11px] font-bold text-[#64748B] border border-[#E2E8F0]">Territories</span>
          </div>

          <div className="mt-5 space-y-3.5">
            {data.territory_breakdown.map((tb) => (
              <div
                key={tb.territory}
                className="flex items-center justify-between rounded-xl border border-[#F1F5F9] bg-[#F8FAFC] p-3.5 transition-colors hover:bg-white hover:border-[#CBD5E1]"
              >
                <div>
                  <div className="text-sm font-semibold text-[#0F172A]">
                    {TERRITORY_LABELS[tb.territory] || tb.territory}
                  </div>
                  <div className="mt-0.5 text-xs text-[#64748B]">
                    {tb.open} active · {tb.won} won · {tb.lost} lost
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-xs font-semibold tabular-nums text-[#0F172A]">{tb.stalled} overdue</div>
                  <div className="mt-1">
                    <StatusChip
                      label={tb.stalled > 0 ? `${tb.stalled} urgent` : "On schedule"}
                      tone={tb.stalled > 0 ? "risk" : "ok"}
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Team Load Table */}
      <section className="rounded-xl border border-[#E4E7EC] bg-white p-5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-semibold text-[#0E1B2A]">Representative workload summary</h2>
            <p className="text-xs text-[#475569]">Active assignments compared against weekly rep capacity.</p>
          </div>
          {role !== "leadership" && role !== "rep" && (
            <Button variant="secondary" size="sm" onClick={() => onNavigate("assignments")}>
              Adjust assignments
            </Button>
          )}
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#E4E7EC] text-[#475569]">
                <th className="py-2 pr-3 font-medium">Representative</th>
                <th className="py-2 pr-3 font-medium">Territories</th>
                <th className="py-2 pr-3 font-medium">Status</th>
                <th className="py-2 pr-3 font-medium">Active load</th>
                <th className="py-2 font-medium">Overdue</th>
              </tr>
            </thead>
            <tbody>
              {data.rep_workloads.map((rep) => (
                <tr key={rep.rep_membership_id} className="border-b border-[#F2F4F3]">
                  <td className="py-2.5 pr-3 font-semibold text-[#0E1B2A]">{rep.full_name}</td>
                  <td className="py-2.5 pr-3 text-[#475569]">
                    {rep.territory_set.map((t) => TERRITORY_LABELS[t] || t).join(", ")}
                  </td>
                  <td className="py-2.5 pr-3">
                    <StatusChip
                      label={rep.availability === "available" ? "Available" : "Out of office"}
                      tone={rep.availability === "available" ? "ok" : "risk"}
                    />
                  </td>
                  <td className="py-2.5 pr-3 text-[#0E1B2A]">
                    {rep.active_assignments}/{rep.capacity} ({rep.workload_pct}%)
                  </td>
                  <td className="py-2.5 text-[#475569]">{rep.stalled_count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Collapsible Forecast Quality Validation (non-intrusive) */}
      {data.ml_evaluation && (
        <section className="rounded-xl border border-[#E4E7EC] bg-white p-5">
          <button
            type="button"
            onClick={() => setShowModelDetails((s) => !s)}
            className="flex w-full items-center justify-between text-left"
          >
            <div>
              <h2 className="font-display text-sm font-semibold text-[#0E1B2A]">
                Forecast validation details ({data.ml_evaluation.training_label})
              </h2>
              <p className="text-xs text-[#475569]">
                Optional technical summary showing how conversion probabilities compare against a baseline guess.
              </p>
            </div>
            {showModelDetails ? <ChevronUp className="h-4 w-4 text-[#475569]" /> : <ChevronDown className="h-4 w-4 text-[#475569]" />}
          </button>

          {showModelDetails && (
            <div className="mt-4 grid grid-cols-1 gap-3 border-t border-[#F2F4F3] pt-4 sm:grid-cols-3 text-xs">
              <div className="rounded-lg bg-[#FAF9F6] p-3">
                <div className="text-[#475569]">Evaluation holdout</div>
                <div className="mt-1 font-semibold text-[#0E1B2A]">
                  {data.ml_evaluation.split_summary.test_samples} cases ({data.ml_evaluation.split_summary.test_organizations} accounts)
                </div>
              </div>
              <div className="rounded-lg bg-[#FAF9F6] p-3">
                <div className="text-[#475569]">Calibration improvement vs baseline</div>
                <div className="mt-1 font-semibold text-[#0B5B53]">
                  +{data.ml_evaluation.held_out_test.brier_improvement.toFixed(3)} Brier lift
                </div>
              </div>
              <div className="rounded-lg bg-[#FAF9F6] p-3">
                <div className="text-[#475569]">Assessment</div>
                <div className="mt-1 font-semibold text-[#0E1B2A]">{data.ml_evaluation.quality_assessment}</div>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Drill-down Drawer */}
      <Drawer
        open={Boolean(drillKind)}
        onClose={() => setDrillKind(null)}
        title={drillTitle}
        subtitle={`${drillRows.length} matching records`}
      >
        {drillRows.length === 0 ? (
          <p className="text-sm text-[#475569]">No records match this drill-down category right now.</p>
        ) : (
          <div className="space-y-3">
            {drillRows.map((row, idx) => {
              const id = String(row.id || idx);
              const org = String(row.organization_name || "Healthcare organization");
              const dept = row.department ? String(row.department) : null;
              const product = row.product ? String(row.product) : "";
              const stage = row.stage ? STAGE_LABELS[String(row.stage)] || String(row.stage) : "";
              const owner = row.owner_name ? String(row.owner_name) : "Unassigned";
              return (
                <div key={id} className="rounded-lg border border-[#E4E7EC] bg-[#FAF9F6] p-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-semibold text-[#0E1B2A]">{org}</div>
                      <div className="text-xs text-[#475569]">
                        {dept ? `${dept} · ` : ""}
                        {product}
                      </div>
                      <div className="mt-1 text-xs text-[#475569]">
                        Owner: {owner} {stage ? `· ${stage}` : ""}
                      </div>
                    </div>
                    {role !== "leadership" && row.id ? (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          setDrillKind(null);
                          onOpenOpportunity(String(row.id));
                        }}
                      >
                        Open
                      </Button>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Drawer>
    </div>
  );
}
