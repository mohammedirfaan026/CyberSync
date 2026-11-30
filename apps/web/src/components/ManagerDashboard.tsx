"use client";

import { useCallback, useEffect, useState } from "react";
import { Activity, BriefcaseMedical, CalendarClock, ChartNoAxesCombined, CircleCheck, Inbox, Plus, UserRoundCheck, UserRoundPlus, Users } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { formatKey, formatShortDate, LEAD_STATUS_LABELS, recordTimestamp, SOURCE_LABELS } from "@/lib/labels";
import { AnalyticsOverview, LeadItem, OpportunityItem, UserSession } from "@/lib/types";
import { NavDestination } from "./AppShell";
import { ErrorState, LoadingSkeleton } from "./ui/StateViews";
import { StatusChip } from "./ui/StatusChip";

const colors = ["#127e73", "#4767b5", "#eeaa58", "#7e9bd4", "#75beb1", "#aa7597", "#9aa6ba"];
const number = new Intl.NumberFormat("en-IN");
const dayLabel = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });

interface Props {
  token: string;
  user: UserSession;
  onNavigate: (tab: NavDestination) => void;
  onLeads: (status?: string, intake?: boolean) => void;
  onOpenLead: (id: string) => void;
  onOpenOpportunity: (id: string) => void;
}

export function ManagerDashboard({ token, user, onNavigate, onLeads, onOpenLead, onOpenOpportunity }: Props) {
  const [overview, setOverview] = useState<AnalyticsOverview | null>(null);
  const [recent, setRecent] = useState<LeadItem[]>([]);
  const [opportunities, setOpportunities] = useState<OpportunityItem[]>([]);
  const [period, setPeriod] = useState(14);
  const [error, setError] = useState("");
  const canViewRecords = user.role !== "leadership";

  const load = useCallback(async () => {
    setError("");
    try {
      const summary = await apiFetch<AnalyticsOverview>("/v1/analytics/overview", { token });
      setOverview(summary);
      if (canViewRecords) {
        const [leads, deals] = await Promise.all([
          apiFetch<{ items: LeadItem[] }>("/v1/leads?limit=6&sort=newest", { token }),
          apiFetch<{ items: OpportunityItem[] }>("/v1/opportunities", { token }),
        ]);
        setRecent(leads.items);
        setOpportunities(deals.items);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "The dashboard could not be loaded.");
    }
  }, [token, canViewRecords]);
  useEffect(() => { void load(); }, [load]);

  if (!overview) return error ? <ErrorState message={error} onRetry={load} /> : <LoadingSkeleton label="Loading dashboard…" />;

  const { dashboard, funnel, pipeline_health: pipeline } = overview;
  const trend = dashboard.acquisition.slice(-period);
  const max = Math.max(...trend.map((point) => point.count), 1);
  const statuses = Object.entries(dashboard.status_counts).filter(([, count]) => count > 0).sort((a, b) => b[1] - a[1]);
  let position = 0;
  const gradient = statuses.map(([, count], index) => {
    const start = position;
    position += count / Math.max(funnel.canonical_leads, 1) * 100;
    return `${colors[index % colors.length]} ${start}% ${position}%`;
  });
  const now = Date.parse(overview.as_of);
  const today = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" });
  const attention = opportunities.filter((deal) => {
    if (!deal.owner || !deal.followup_due_at || ["won", "lost"].includes(deal.stage)) return false;
    const due = recordTimestamp(deal.followup_due_at);
    return due < now || today.format(due) === today.format(now);
  }).sort((a, b) => recordTimestamp(a.followup_due_at!) - recordTimestamp(b.followup_due_at!));
  const metrics = [
    { label: "Total leads", value: funnel.canonical_leads, note: "Unique inquiries", icon: Inbox, tone: "teal", action: () => onLeads("canonical") },
    { label: "New leads", value: dashboard.new_leads, note: "Last 7 days", icon: UserRoundPlus, tone: "blue", action: () => onLeads("new") },
    { label: "Qualified leads", value: funnel.qualified_count, note: "Sales-qualified", icon: CircleCheck, tone: "mint", action: () => onLeads("qualified") },
    { label: "Active opportunities", value: pipeline.open_opportunities, note: "Open sales pipeline", icon: BriefcaseMedical, tone: "blue", action: () => onNavigate("opportunities") },
    { label: "Converted leads", value: dashboard.opportunities_from_leads, note: "Created an opportunity", icon: Activity, tone: "mint", action: () => onLeads("converted") },
    { label: "Unassigned leads", value: pipeline.uncovered_opportunities, note: "Qualified deals without an owner", icon: Users, tone: "amber", action: () => onNavigate("assignments") },
  ];
  const steps = [
    ["Unique leads", funnel.canonical_leads],
    ["Qualified", funnel.qualified_count],
    ["Opportunities created", dashboard.opportunities_from_leads],
    ["Closed won", dashboard.won_from_leads],
  ] as const;

  return (
    <div className="crm-dashboard animate-panel-enter">
      <div className="crm-page-intro">
        <div><h1>{user.role === "leadership" || user.role === "admin" ? "Company overview" : "Dashboard"}</h1><p>Commercial activity across {user.tenant_name}</p></div>
        <span className="crm-date"><CalendarClock size={16} /> {today.format(now)}</span>
      </div>
      {error && <ErrorState message={error} onRetry={load} />}
      <section className="crm-hero">
        <div className="crm-hero-content">
          <div className="crm-hero-label"><Activity size={16} /> Commercial operations</div>
          <h2>Lead and pipeline overview</h2>
          <p>{pipeline.uncovered_opportunities} {pipeline.uncovered_opportunities === 1 ? "opportunity needs" : "opportunities need"} an owner · {pipeline.stalled_opportunities} overdue or escalated</p>
        </div>
        <div className="crm-hero-actions">
          {canViewRecords && <button className="crm-hero-primary" type="button" onClick={() => onLeads("all", true)}><Plus size={17} /> Add inquiry</button>}
          <button className="crm-hero-secondary" type="button" onClick={() => onNavigate("insights")}><ChartNoAxesCombined size={17} /> View reports</button>
        </div>
      </section>

      <section className="crm-metrics" aria-label="Lead and pipeline metrics">
        {metrics.map(({ label, value, note, icon: Icon, tone, action }) => (
          <button className="crm-metric" key={label} onClick={canViewRecords ? action : () => onNavigate("insights")} type="button">
            <span className={`crm-metric-icon ${tone}`}><Icon size={18} aria-hidden="true" /></span>
            <span className="crm-metric-label">{label}</span><strong>{number.format(value)}</strong><span className="crm-metric-note">{note}</span>
          </button>
        ))}
      </section>

      <div className="crm-chart-grid">
        <section className="crm-panel">
          <div className="crm-panel-title"><div><h2>Lead acquisition</h2><p>Unique inquiries by date</p></div>
            <select className="crm-select" aria-label="Acquisition period" value={period} onChange={(event) => setPeriod(Number(event.target.value))}><option value={14}>Last 14 days</option><option value={7}>Last 7 days</option></select>
          </div>
          <div className="crm-trend" aria-label="Daily acquisition totals">
            {trend.map((point, index) => {
              const label = dayLabel.format(new Date(point.date + "T00:00:00Z"));
              return <div key={point.date} className="crm-trend-cell" tabIndex={0} aria-label={`${label}, ${point.count} leads`}>
                <div className="crm-trend-column"><div style={{ height: `${Math.max(point.count / max * 100, 2)}%` }} className={point.count === 0 ? "empty" : ""} /></div>
                <span className="crm-trend-tip" aria-hidden="true">{label} · {point.count}</span>
                <span className="crm-axis-label">{index % (period === 14 ? 3 : 2) === 0 || index === trend.length - 1 ? label : ""}</span>
              </div>;
            })}
          </div>
        </section>
        <section className="crm-panel">
          <div className="crm-panel-title"><div><h2>Lead status</h2><p>Current state of unique inquiries</p></div></div>
          <div className="crm-donut-wrap">
            <div className="crm-donut" style={{ background: gradient.length ? `conic-gradient(${gradient.join(",")})` : "#e7edf4" }} aria-hidden="true"><div><strong>{number.format(funnel.canonical_leads)}</strong><span>Leads</span></div></div>
            <ul className="crm-legend">
              {statuses.map(([status, count], index) => <li key={status}>
                <button type="button" onClick={() => canViewRecords ? onLeads(status) : onNavigate("insights")}><span style={{ background: colors[index % colors.length] }} /><span>{LEAD_STATUS_LABELS[status]?.label || formatKey(status)}</span><strong>{count}</strong></button>
              </li>)}
              {!statuses.length && <li>No leads in this workspace.</li>}
            </ul>
          </div>
        </section>
      </div>

      <div className="crm-chart-grid crm-chart-grid--balanced">
        <section className="crm-panel">
          <div className="crm-panel-title"><div><h2>Conversion funnel</h2><p>From intake to recorded outcomes</p></div></div>
          <div className="crm-funnel">
            {steps.map(([label, count], index) => <div key={label}><span>{label}</span><div className="crm-meter"><span style={{ width: `${count / Math.max(1, funnel.canonical_leads, count) * 100}%`, background: colors[index] }} /></div><strong>{count}</strong></div>)}
          </div>
        </section>
        {canViewRecords ? <section className="crm-panel">
          <div className="crm-panel-title"><div><h2>Follow-ups needing attention</h2><p>Due today, overdue or escalated</p></div><button className="crm-text-button" type="button" onClick={() => onNavigate("followups")}>View queue</button></div>
          <ul className="crm-detail-list">
            {attention.slice(0, 4).map((deal) => {
              const label = deal.sla_status === "escalated" ? "Escalated" : recordTimestamp(deal.followup_due_at!) < now ? "Overdue" : "Due today";
              return <li key={deal.id}><button type="button" onClick={() => onOpenOpportunity(deal.id)}><span><strong>{deal.organization_name}</strong><small>{deal.owner?.rep_name} · {formatShortDate(deal.followup_due_at)}</small></span><StatusChip label={label} tone={label === "Due today" ? "warn" : "risk"} /></button></li>;
            })}
            {!attention.length && <li className="crm-empty">No follow-ups due today or overdue.</li>}
          </ul>
        </section> : <section className="crm-panel">
          <div className="crm-panel-title"><div><h2>Lead sources</h2><p>Unique inquiries by origin</p></div></div>
          <div className="crm-funnel">{overview.source_breakdown.slice(0, 5).map((source) => <div key={source.source}><span>{SOURCE_LABELS[source.source] || formatKey(source.source)}</span><div className="crm-meter"><span style={{ width: `${source.canonical_leads / Math.max(1, funnel.canonical_leads) * 100}%` }} /></div><strong>{source.canonical_leads}</strong></div>)}</div>
        </section>}
      </div>

      {canViewRecords && <div className="crm-chart-grid">
        <section className="crm-panel crm-panel--table">
          <div className="crm-panel-title"><div><h2>Recent lead activity</h2><p>Latest inquiries across your channels</p></div><button className="crm-text-button" type="button" onClick={() => onLeads()}>Manage leads</button></div>
          <div className="crm-table-scroll"><table className="crm-table">
            <thead><tr><th>Organization</th><th>Source</th><th>Status</th><th>Created</th></tr></thead>
            <tbody>{recent.map((lead) => <tr key={lead.id}>
              <td><button className="crm-record-link" type="button" onClick={() => onOpenLead(lead.id)}>{lead.organization_name || lead.raw_organization_name || "Unnamed inquiry"}</button><small>{lead.product || "Product pending"}</small></td>
              <td>{SOURCE_LABELS[lead.source] || formatKey(lead.source)}</td><td><StatusChip label={LEAD_STATUS_LABELS[lead.status]?.label || formatKey(lead.status)} tone={LEAD_STATUS_LABELS[lead.status]?.tone || "muted"} /></td><td>{formatShortDate(lead.created_at)}</td>
            </tr>)}</tbody>
          </table></div>
          {!recent.length && <p className="crm-empty">New inquiries will appear here.</p>}
        </section>
        <section className="crm-panel">
          <div className="crm-panel-title"><div><h2>Representative performance</h2><p>Recorded wins and active workload</p></div><button className="crm-text-button" type="button" onClick={() => onNavigate("representatives")}><UserRoundCheck size={16} /> Team</button></div>
          <div className="crm-team">
            {[...overview.rep_workloads].sort((a, b) => b.won_count - a.won_count || b.active_assignments - a.active_assignments).slice(0, 5).map((rep, index) => <div key={rep.rep_membership_id}>
              <span className="crm-avatar" style={{ color: colors[index % colors.length] }}>{rep.full_name.split(" ").slice(0, 2).map((name) => name[0]).join("")}</span>
              <div><strong>{rep.full_name}</strong><div className="crm-meter"><span style={{ width: `${Math.min(100, rep.workload_pct)}%` }} /></div></div>
              <div className="crm-team-number"><strong>{rep.won_count} won</strong><small>{rep.active_assignments}/{rep.capacity} active</small></div>
            </div>)}
            {!overview.rep_workloads.length && <p className="crm-empty">No representatives to display.</p>}
          </div>
        </section>
      </div>}
    </div>
  );
}
