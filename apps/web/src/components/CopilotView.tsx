"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Sparkles } from "lucide-react";
import { apiFetch, ApiClientError } from "@/lib/api";
import { OpportunityItem } from "@/lib/types";
import { NavDestination } from "./AppShell";
import { CopilotPanel } from "./CopilotPanel";
import { PageHeader } from "./ui/PageHeader";
import { EmptyState, ErrorState, LoadingSkeleton, NoPermissionState } from "./ui/StateViews";

interface Props {
  token: string;
  role: string;
  selectedOppId: string | null;
  onSelectOpp: (id: string | null) => void;
  onNavigate: (tab: NavDestination) => void;
  onDataChanged: () => void;
}

export function CopilotView({
  token,
  role,
  selectedOppId,
  onSelectOpp,
  onNavigate,
  onDataChanged,
}: Props) {
  const [opportunities, setOpportunities] = useState<OpportunityItem[]>([]);
  const [detail, setDetail] = useState<OpportunityItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadList = useCallback(async () => {
    if (role === "leadership") {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ items: OpportunityItem[] }>("/v1/opportunities", { token });
      const open = res.items.filter((o) => !["won", "lost"].includes(o.stage));
      const list = open.length > 0 ? open : res.items;
      setOpportunities(list);
      if (list.length > 0 && (!selectedOppId || !list.some((o) => o.id === selectedOppId))) {
        onSelectOpp(list[0].id);
      }
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not load opportunities for AI Copilot.");
    } finally {
      setLoading(false);
    }
  }, [token, role, selectedOppId, onSelectOpp]);

  const loadDetail = useCallback(
    async (id: string) => {
      if (role === "leadership") return;
      try {
        const res = await apiFetch<OpportunityItem>(`/v1/opportunities/${id}`, { token });
        setDetail(res);
      } catch (err) {
        setError(err instanceof ApiClientError ? err.message : "Could not load opportunity details.");
      }
    },
    [token, role]
  );

  useEffect(() => {
    loadList();
  }, [loadList]);

  useEffect(() => {
    if (selectedOppId && role !== "leadership") {
      loadDetail(selectedOppId);
    } else {
      setDetail(null);
    }
  }, [selectedOppId, role, loadDetail]);

  if (role === "leadership") {
    return (
      <div className="space-y-4">
        <PageHeader title="AI Copilot" subtitle="Compliance-checked summaries and next-step guidance" />
        <NoPermissionState
          roleLabel="Leadership"
          explanation="AI Copilot works on individual hospital opportunities assigned to sales and operations teams. Leadership metrics are available inside Insights."
          actionLabel="Open Insights"
          onAction={() => onNavigate("insights")}
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="AI Copilot"
        subtitle="Grounded deal briefings, call prep, and compliance-checked next actions drawn strictly from verified inquiry notes."
      />

      {error && <ErrorState message={error} onRetry={loadList} />}

      {loading ? (
        <LoadingSkeleton label="Loading active opportunities..." />
      ) : opportunities.length === 0 ? (
        <EmptyState
          title="No active opportunities to brief yet"
          description="Approve a lead in Leads first so AI Copilot can prepare summaries and call briefings from its evidence."
          actionLabel="Go to Leads"
          onAction={() => onNavigate("leads")}
        />
      ) : (
        <div className="space-y-4">
          <div className="flex flex-col gap-2 rounded-xl border border-[#E4E7EC] bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
            <label htmlFor="copilot-opp-select" className="flex items-center gap-2 text-sm font-semibold text-[#0E1B2A]">
              <Sparkles className="h-4 w-4 text-[#0D7A6F]" aria-hidden="true" />
              Active opportunity context
            </label>
            <select
              id="copilot-opp-select"
              value={selectedOppId || ""}
              onChange={(e) => onSelectOpp(e.target.value)}
              className="min-h-[42px] w-full rounded-lg border border-[#CBD5E1] bg-[#FAF9F6] px-3 text-sm text-[#0E1B2A] sm:max-w-md"
            >
              {opportunities.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.organization_name} ({o.department || o.product})
                </option>
              ))}
            </select>
          </div>

          {detail && (
            <CopilotPanel
              token={token}
              opportunity={detail}
              canAcceptTask={true}
              onTaskAccepted={() => {
                loadDetail(detail.id);
                onDataChanged();
              }}
            />
          )}
        </div>
      )}
    </div>
  );
}
