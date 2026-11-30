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
          className="rounded-xl border border-[#E4E7EC] bg-white p-5 text-left transition-colors hover:border-[#0D7A6F]"
        >
          <div className="flex items-center justify-between text-xs font-medium text-[#475569]">
            <span>Expected pipeline value</span>
            <ArrowUpRight className="h-4 w-4 text-[#0D7A6F]" aria-hidden="true" />
          </div>
          <div className="mt-2 font-display text-2xl font-semibold text-[#0E1B2A]">
            {primaryMoney
              ? formatCurrency(primaryMoney.illustrative_expected_value, primaryMoney.currency)
              : "No priced deals"}
          </div>
          <p className="mt-1.5 text-xs text-[#475569]">
            Demo forecast estimate from {primaryMoney?.included_count ?? 0} priced deals · Click to inspect
          </p>
        </button>

        <button
          type="button"
          onClick={() => setDrillKind("stalled")}
          className="rounded-xl border border-[#E4E7EC] bg-white p-5 text-left transition-colors hover:border-[#0D7A6F]"
        >
          <div className="flex items-center justify-between text-xs font-medium text-[#475569]">
            <span>Follow-up compliance</span>
            <ArrowUpRight className="h-4 w-4 text-[#0D7A6F]" aria-hidden="true" />
          </div>
          <div className="mt-2 font-display text-2xl font-semibold text-[#0E1B2A]">{compliancePct}% on track</div>
          <p className="mt-1.5 text-xs text-[#475569]">
            {stalledCount} overdue across {openCount} open deals · Click to drill down
          </p>
        </button>

        <button
          type="button"
          onClick={() => setDrillKind("uncovered")}
          className="rounded-xl border border-[#E4E7EC] bg-white p-5 text-left transition-colors hover:border-[#0D7A6F]"
        >
          <div className="flex items-center justify-between text-xs font-medium text-[#475569]">
            <span>Assignment coverage</span>
            <ArrowUpRight className="h-4 w-4 text-[#0D7A6F]" aria-hidden="true" />
          </div>
          <div className="mt-2 font-display text-2xl font-semibold text-[#0B5B53]">{coveragePct}% covered</div>
          <p className="mt-1.5 text-xs text-[#475569]">
            {uncoveredCount} waiting for a specialist owner · Click to view
          </p>
        </button>

        <div className="rounded-xl border border-[#E4E7EC] bg-white p-5">
          <div className="text-xs font-medium text-[#475569]">Duplicates & review backlog</div>
          <div className="mt-2 font-display text-2xl font-semibold text-[#0E1B2A]">
            {data.funnel.repeat_duplicates} merged
          </div>
          <p className="mt-1.5 text-xs text-[#475569]">
            {data.funnel.review_count} inquiries need human checks from {data.funnel.raw_submissions} total entries.
          </p>
        </div>
      </div>

      {/* Synthetic Estimate Transparency Notice */}
      <div className="flex items-start gap-2.5 rounded-xl border border-[#BFE3DC] bg-[#EAF4F2]/55 px-4 py-3 text-xs text-[#0B5B53]">
        <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <div>
          <span className="font-semibold">Synthetic & demo estimate notice:</span> Revenue forecasts and conversion
          probabilities shown in this environment are simulated benchmark estimates calibrated on historical demo fixtures,
          not live commercial accounting figures.
        </div>
      </div>

      {/* Narrative Columns: Lead Sources & Territory Balance */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-[#E4E7EC] bg-white p-5">
          <h2 className="font-display text-base font-semibold text-[#0E1B2A]">Best-performing lead sources</h2>
          <p className="mt-1 text-xs text-[#475569]">
            Channels generating unique inquiries and moving into active sales evaluations.
          </p>

          <div className="mt-4 space-y-3">
            {sortedSources.map((src) => {
              const ratePct = src.rate !== null ? Math.round(src.rate * 100) : 0;
              return (
                <div key={src.source} className="space-y-1.5 rounded-lg border border-[#F2F4F3] bg-[#FAF9F6] p-3">
                  <div className="flex items-center justify-between text-sm">
                    <span className="font-semibold text-[#0E1B2A]">
                      {humanizeLabel(SOURCE_LABELS, src.source, src.source)}
                    </span>
                    <span className="text-xs font-medium text-[#0B5B53]">
                      {src.qualified}/{src.canonical_leads} approved ({ratePct}%)
                    </span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-[#E4E7EC]">
                    <div className="h-full rounded-full bg-[#0D7A6F]" style={{ width: `${ratePct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section className="rounded-xl border border-[#E4E7EC] bg-white p-5">
          <h2 className="font-display text-base font-semibold text-[#0E1B2A]">Workload balance by territory</h2>
          <p className="mt-1 text-xs text-[#475569]">
            Open pipeline volume compared with overdue deals across each healthcare region.
          </p>

          <div className="mt-4 space-y-3">
            {data.territory_breakdown.map((tb) => (
              <div
                key={tb.territory}
                className="flex items-center justify-between rounded-lg border border-[#F2F4F3] bg-[#FAF9F6] p-3"
              >
                <div>
                  <div className="text-sm font-semibold text-[#0E1B2A]">
                    {TERRITORY_LABELS[tb.territory] || tb.territory}
                  </div>
                  <div className="text-xs text-[#475569]">
                    {tb.open} open · {tb.won} won · {tb.lost} lost
                  </div>
                </div>
                <StatusChip
                  label={tb.stalled > 0 ? `${tb.stalled} overdue` : "On track"}
                  tone={tb.stalled > 0 ? "risk" : "ok"}
                />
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
