"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Building2, ClipboardCheck, FileSpreadsheet, MapPin, Network } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { formatDateTime, formatKey, LEAD_STATUS_LABELS, recordTimestamp, ROLE_LABELS, TERRITORY_LABELS } from "@/lib/labels";
import { LeadItem, OpportunityItem, TeamRep, UserSession } from "@/lib/types";
import { NavDestination } from "./AppShell";
import { Button } from "./ui/Button";
import { Drawer } from "./ui/Drawer";
import { ErrorState, LoadingSkeleton } from "./ui/StateViews";
import { StatusChip } from "./ui/StatusChip";

type Organization = { id: string; canonical_name: string; org_type: string; city: string; territory: string; domain: string | null };
type Account = { id: string; name: string; email: string; role: UserSession["role"] };
type Catalog = { products: { name: string; therapy: string; published: boolean }[]; territories: string[]; policy_version: number };
type Directory = "organizations" | "products" | "territories" | "users";
const organizationTypes = ["hospital", "clinic", "laboratory", "pharmacy", "distributor", "research", "hcp"];
const businessZone = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" });

function PanelTitle({ title, description }: { title: string; description: string }) {
  return <header className="crm-page-intro"><div><h1>{title}</h1><p>{description}</p></div></header>;
}

export function FollowupsView({ token, user, onOpen }: { token: string; user: UserSession; onOpen: (id: string) => void }) {
  const [data, setData] = useState<OpportunityItem[] | null>(null);
  const [filter, setFilter] = useState("attention");
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    setError("");
    try { setData((await apiFetch<{ items: OpportunityItem[] }>("/v1/opportunities", { token })).items); }
    catch (err) { setError((err as Error).message); }
  }, [token]);
  useEffect(() => { void load(); }, [load]);
  const now = Date.parse(user.business_time);
  const currentDay = businessZone.format(now);
  const entries = (data ?? []).flatMap((deal) => {
    if (!deal.owner || !deal.followup_due_at || ["won", "lost"].includes(deal.stage)) return [];
    const due = recordTimestamp(deal.followup_due_at);
    const status = deal.sla_status === "escalated" ? "Escalated" : due < now ? "Overdue" : businessZone.format(due) === currentDay ? "Due today" : "Upcoming";
    return [{ deal, due, status }];
  }).sort((a, b) => a.due - b.due);
  const visible = entries.filter((item) => filter === "all" || (filter === "attention" && item.status !== "Upcoming") || item.status === filter);
  return <div className="space-y-5">
    <PanelTitle title="Follow-ups" description="Review outreach deadlines and open the record to log a customer interaction." />
    {error && <ErrorState message={error} onRetry={load} />}
    <div className="crm-panel crm-panel--table">
      <div className="crm-panel-title"><div><h2>Follow-up queue</h2><p>{visible.length} scheduled {visible.length === 1 ? "follow-up" : "follow-ups"}</p></div>
        <select aria-label="Filter follow-ups" className="crm-select" value={filter} onChange={(event) => setFilter(event.target.value)}>
          <option value="attention">Needs attention</option><option>Due today</option><option>Overdue</option><option>Escalated</option><option>Upcoming</option><option value="all">All scheduled</option>
        </select>
      </div>
      {!data && !error ? <LoadingSkeleton label="Loading follow-ups…" /> : !visible.length ? <p className="crm-empty">No scheduled follow-ups match this filter.</p> :
        <div className="crm-table-scroll"><table className="crm-table"><thead><tr><th>Opportunity</th><th>Representative</th><th>Deadline</th><th>Status</th><th>Action</th></tr></thead>
          <tbody>{visible.map(({ deal, status }) => <tr key={deal.id}><td><strong>{deal.organization_name}</strong><small>{deal.product}</small></td><td>{deal.owner?.rep_name}</td><td>{formatDateTime(deal.followup_due_at)}</td><td><StatusChip label={status} tone={status === "Escalated" || status === "Overdue" ? "risk" : status === "Due today" ? "warn" : "teal"} /></td><td><button className="crm-text-button" type="button" onClick={() => onOpen(deal.id)}>Open</button></td></tr>)}</tbody>
        </table></div>}
    </div>
  </div>;
}

export function ApprovalCentre({ token, onNavigate, onLead, onQueue }: { token: string; onNavigate: (tab: NavDestination) => void; onLead: (id: string) => void; onQueue: () => void }) {
  const [queue, setQueue] = useState<{ leads: LeadItem[]; leadCount: number; assignments: number } | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    setError("");
    try {
      const [leads, assignments] = await Promise.all([
        apiFetch<{ items: LeadItem[]; total: number }>("/v1/leads?status=pending&limit=10&sort=oldest", { token }),
        apiFetch<{ items: OpportunityItem[] }>("/v1/opportunities?unassigned_only=true", { token }),
      ]);
      setQueue({ leads: leads.items, leadCount: leads.total, assignments: assignments.items.length });
    } catch (err) { setError((err as Error).message); }
  }, [token]);
  useEffect(() => { void load(); }, [load]);
  return <div className="space-y-5">
    <PanelTitle title="Approval centre" description="Open the evidence behind pending qualification and owner decisions." />
    {error ? <ErrorState message={error} onRetry={load} /> : !queue ? <LoadingSkeleton label="Loading approval queue…" /> : <>
      <div className="grid gap-4 sm:grid-cols-2">
        <button className="crm-metric" type="button" onClick={onQueue}><span className="crm-metric-icon"><ClipboardCheck size={18} /></span><span className="crm-metric-label">Qualification review</span><strong>{queue.leadCount}</strong><span className="crm-metric-note">Received, under review or ready for sales</span></button>
        <button className="crm-metric" type="button" onClick={() => onNavigate("assignments")}><span className="crm-metric-icon blue"><Network size={18} /></span><span className="crm-metric-label">Owner decisions</span><strong>{queue.assignments}</strong><span className="crm-metric-note">Qualified opportunities awaiting assignment</span></button>
      </div>
      <section className="crm-panel crm-panel--table">
        <div className="crm-panel-title"><div><h2>Pending lead qualification</h2><p>Oldest inquiries first</p></div><button className="crm-text-button" type="button" onClick={onQueue}>View all</button></div>
        <div className="crm-table-scroll"><table className="crm-table"><thead><tr><th>Organization</th><th>Product</th><th>Priority</th><th>Status</th><th>Action</th></tr></thead>
          <tbody>{queue.leads.map((lead) => <tr key={lead.id}><td><strong>{lead.organization_name || lead.raw_organization_name || "Unnamed inquiry"}</strong></td><td>{lead.product || "Product pending"}</td><td>{lead.priority_score ?? "—"}</td><td><StatusChip label={LEAD_STATUS_LABELS[lead.status]?.label || formatKey(lead.status)} tone={LEAD_STATUS_LABELS[lead.status]?.tone || "muted"} /></td><td><button className="crm-text-button" type="button" onClick={() => onLead(lead.id)}>Review</button></td></tr>)}</tbody>
        </table></div>
        {!queue.leads.length && <p className="crm-empty">No leads awaiting qualification.</p>}
      </section>
    </>}
  </div>;
}

export function RepresentativesView({ token, role }: { token: string; role: UserSession["role"] }) {
  const [team, setTeam] = useState<TeamRep[] | null>(null);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [query, setQuery] = useState("");
  const [edit, setEdit] = useState<TeamRep | null>(null);
  const [error, setError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [saving, setSaving] = useState(false);
  const canEdit = role === "manager" || role === "admin";
  const load = useCallback(async () => {
    setError("");
    try {
      const [reps, settings] = await Promise.all([
        apiFetch<{ reps: TeamRep[] }>("/v1/team", { token }),
        apiFetch<Catalog>("/v1/company/catalog", { token }),
      ]);
      setTeam(reps.reps);
      setCatalog(settings);
    } catch (err) { setError((err as Error).message); }
  }, [token]);
  useEffect(() => { void load(); }, [load]);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!edit) return;
    setSaving(true);
    setSaveError("");
    try {
      await apiFetch(`/v1/company/representatives/${edit.membership_id}`, { method: "PUT", token, body: { capacity: edit.capacity, availability: edit.availability, territories: edit.territory_set } });
      setEdit(null);
      await load();
    } catch (err) { setSaveError((err as Error).message); }
    finally { setSaving(false); }
  }

  const visible = team?.filter((rep) => `${rep.full_name} ${rep.skills.join(" ")} ${rep.territory_set.map((code) => TERRITORY_LABELS[code] || code).join(" ")}`.toLowerCase().includes(query.trim().toLowerCase()));
  return <div className="space-y-5">
    <PanelTitle title="Sales representatives" description="Manage availability, territories and workload capacity." />
    {error && <ErrorState message={error} onRetry={load} />}
    {!team ? !error && <LoadingSkeleton label="Loading representative directory…" /> : <section className="crm-panel crm-panel--table">
      <div className="crm-panel-title"><div><h2>Representative directory</h2><p>{team.filter((rep) => rep.availability === "available").length} available · {team.length} total</p></div>
        <input type="search" className="crm-select" placeholder="Search team" aria-label="Search representatives" value={query} onChange={(event) => setQuery(event.target.value)} />
      </div>
      <div className="crm-table-scroll"><table className="crm-table"><thead><tr><th>Representative</th><th>Territories</th><th>Product expertise</th><th>Workload</th><th>Availability</th>{canEdit && <th>Action</th>}</tr></thead>
        <tbody>{visible?.map((rep) => <tr key={rep.membership_id}><td><strong>{rep.full_name}</strong></td><td>{rep.territory_set.map((code) => TERRITORY_LABELS[code] || code).join(", ") || "No territory"}</td><td>{rep.skills.join(", ") || "General"}</td><td>{rep.active_assignments} / {rep.capacity}</td><td><StatusChip label={formatKey(rep.availability)} tone={rep.availability === "available" ? "ok" : "muted"} /></td>{canEdit && <td><button className="crm-text-button" type="button" onClick={() => { setSaveError(""); setEdit(rep); }}>Edit</button></td>}</tr>)}</tbody>
      </table></div>
      {!visible?.length && <p className="crm-empty">No representatives matched your search.</p>}
    </section>}
    <Drawer open={edit !== null} onClose={() => setEdit(null)} title="Edit representative" subtitle={edit?.full_name}>
      {edit && <form className="crm-edit-form" onSubmit={save}>
        {saveError && <ErrorState message={saveError} />}
        <label>Capacity<input required type="number" className="crm-select" value={edit.capacity} min={edit.active_assignments} max={1000} onChange={(event) => setEdit({ ...edit, capacity: Number(event.target.value) })} /></label>
        <label>Availability<select className="crm-select" value={edit.availability} onChange={(event) => setEdit({ ...edit, availability: event.target.value })}><option value="available">Available</option><option value="unavailable">Unavailable</option></select></label>
        <fieldset><legend>Territory coverage</legend>{catalog?.territories.map((code) => <label className="crm-checkbox" key={code}><input type="checkbox" checked={edit.territory_set.includes(code)} onChange={(event) => setEdit({ ...edit, territory_set: event.target.checked ? [...edit.territory_set, code] : edit.territory_set.filter((value) => value !== code) })} />{TERRITORY_LABELS[code] || code}</label>)}</fieldset>
        <Button type="submit" loading={saving}>Save changes</Button>
      </form>}
    </Drawer>
  </div>;
}

export function CompanyDirectory({ token, user, onNavigate, onImport }: { token: string; user: UserSession; onNavigate: (tab: NavDestination) => void; onImport: () => void }) {
  const [tab, setTab] = useState<Directory>("organizations");
  const [data, setData] = useState<{ organizations: Organization[]; catalog: Catalog; users: Account[] } | null>(null);
  const [search, setSearch] = useState("");
  const [editingOrg, setEditingOrg] = useState<Organization | null>(null);
  const [editingUser, setEditingUser] = useState<Account | null>(null);
  const [error, setError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [saving, setSaving] = useState(false);
  const [published, setPublished] = useState<string[]>([]);
  const [portfolioNotice, setPortfolioNotice] = useState("");
  const [portfolioError, setPortfolioError] = useState("");
  const isAdmin = user.role === "admin";
  const tabs: [Directory, string][] = [["organizations", "Organizations"], ["products", "Product portfolio"], ["territories", "Territories"]];
  if (isAdmin) tabs.push(["users", "Users & roles"]);
  const load = useCallback(async () => {
    setError("");
    try {
      const [organizations, catalog, accounts] = await Promise.all([
        apiFetch<{ organizations: Organization[] }>("/v1/organizations", { token }),
        apiFetch<Catalog>("/v1/company/catalog", { token }),
        isAdmin ? apiFetch<{ users: Account[] }>("/v1/company/users", { token }) : Promise.resolve({ users: [] }),
      ]);
      setData({ organizations: organizations.organizations, catalog, users: accounts.users });
      setPublished(catalog.products.filter((product) => product.published).map((product) => product.name));
    } catch (err) { setError((err as Error).message); }
  }, [token, isAdmin]);
  useEffect(() => { void load(); }, [load]);

  async function savePortfolio() {
    if (!data) return;
    setSaving(true);
    setPortfolioNotice("");
    setPortfolioError("");
    try {
      await apiFetch("/v1/company/catalog/products", { method: "PUT", token, body: {
        expected_policy_version: data.catalog.policy_version, published_products: published,
      } });
      await load();
      setPortfolioNotice("Customer portal portfolio saved.");
    } catch (err) { setPortfolioError((err as Error).message); }
    finally { setSaving(false); }
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setSaveError("");
    try {
      if (editingOrg) await apiFetch(`/v1/company/organizations/${editingOrg.id}`, { method: "PUT", token, body: editingOrg });
      if (editingUser) await apiFetch(`/v1/company/users/${editingUser.id}/role`, { method: "PUT", token, body: { role: editingUser.role } });
      setEditingOrg(null);
      setEditingUser(null);
      await load();
    } catch (err) { setSaveError((err as Error).message); }
    finally { setSaving(false); }
  }
  const matches = (value: string) => value.toLowerCase().includes(search.trim().toLowerCase());
  return <div className="space-y-5">
    <PanelTitle title="Company directory" description={`Manage the organizations, team and commercial coverage for ${user.tenant_name}.`} />
    <div className="grid gap-3 sm:grid-cols-3">
      <button type="button" className="crm-metric" onClick={() => onNavigate("representatives")}><span className="crm-metric-icon"><Building2 size={18} /></span><span className="crm-metric-label">Manage sales representatives</span></button>
      <button type="button" className="crm-metric" onClick={onImport}><span className="crm-metric-icon blue"><FileSpreadsheet size={18} /></span><span className="crm-metric-label">Import lead data</span></button>
      <button type="button" className="crm-metric" onClick={() => onNavigate("settings")}><span className="crm-metric-icon mint"><Network size={18} /></span><span className="crm-metric-label">Qualification & assignment settings</span></button>
    </div>
    {error ? <ErrorState message={error} onRetry={load} /> : !data ? <LoadingSkeleton label="Loading company records…" /> : <section className="crm-panel crm-panel--table">
      <div className="crm-panel-title">
        <div className="crm-segmented" aria-label="Directory sections">{tabs.map(([id, label]) => <button type="button" key={id} aria-pressed={id === tab} onClick={() => { setTab(id); setSearch(""); }}>{label}</button>)}</div>
        <input type="search" className="crm-select" aria-label="Search directory" placeholder="Search directory" value={search} onChange={(event) => setSearch(event.target.value)} />
      </div>
      <div className="crm-table-scroll">
        {tab === "organizations" && <table className="crm-table"><thead><tr><th>Organization</th><th>Type</th><th>City</th><th>Territory</th><th>Action</th></tr></thead><tbody>
          {data.organizations.filter((org) => matches(`${org.canonical_name} ${org.city} ${org.territory}`)).map((org) => <tr key={org.id}><td><strong>{org.canonical_name}</strong>{org.domain && <small>{org.domain}</small>}</td><td>{formatKey(org.org_type)}</td><td>{org.city}</td><td>{TERRITORY_LABELS[org.territory] || org.territory}</td><td><button type="button" className="crm-text-button" onClick={() => { setSaveError(""); setEditingOrg(org); }}>Edit</button></td></tr>)}
        </tbody></table>}
        {tab === "products" && <table className="crm-table"><thead><tr><th>Product</th><th>Therapeutic area</th><th>Publish to customer portal</th></tr></thead><tbody>{data.catalog.products.filter((product) => matches(`${product.name} ${product.therapy}`)).map((product) => <tr key={product.name}><td><strong>{product.name}</strong></td><td>{product.therapy}</td><td><label className="crm-checkbox"><input aria-label={`Publish ${product.name}`} type="checkbox" checked={published.includes(product.name)} onChange={(event) => { setPortfolioNotice(""); setPublished(event.target.checked ? [...published, product.name] : published.filter((item) => item !== product.name)); }} />Listed</label></td></tr>)}</tbody></table>}
        {tab === "territories" && <table className="crm-table"><thead><tr><th>Code</th><th>Territory</th><th>Organizations</th></tr></thead><tbody>{data.catalog.territories.filter((code) => matches(`${code} ${TERRITORY_LABELS[code]}`)).map((code) => <tr key={code}><td>{code}</td><td><span className="inline-flex items-center gap-2"><MapPin size={16} />{TERRITORY_LABELS[code] || code}</span></td><td>{data.organizations.filter((org) => org.territory === code).length}</td></tr>)}</tbody></table>}
        {tab === "users" && isAdmin && <table className="crm-table"><thead><tr><th>Workspace user</th><th>Email</th><th>Role</th><th>Action</th></tr></thead><tbody>{data.users.filter((account) => matches(`${account.name} ${account.email} ${account.role}`)).map((account) => <tr key={account.id}><td><strong>{account.name}</strong></td><td>{account.email}</td><td>{ROLE_LABELS[account.role]}</td><td>{account.role !== "admin" && <button type="button" className="crm-text-button" onClick={() => { setSaveError(""); setEditingUser(account); }}>Edit role</button>}</td></tr>)}</tbody></table>}
      </div>
      {tab === "products" && <div className="crm-panel-title">
        <div>{portfolioError && <ErrorState message={portfolioError} onRetry={load} />}{portfolioNotice && <p role="status">{portfolioNotice}</p>}</div>
        <Button type="button" variant="primary" loading={saving} disabled={data.catalog.products.every((product) => product.published === published.includes(product.name))} onClick={savePortfolio}>Save portal portfolio</Button>
      </div>}
    </section>}
    <Drawer open={Boolean(editingOrg || editingUser)} onClose={() => { setEditingOrg(null); setEditingUser(null); }} title={editingOrg ? "Edit organization" : "Edit workspace role"} subtitle={editingOrg?.canonical_name || editingUser?.name}>
      <form className="crm-edit-form" onSubmit={save}>
        {saveError && <ErrorState message={saveError} />}
        {editingOrg && <>
          <label>Organization name<input required className="crm-select" value={editingOrg.canonical_name} onChange={(event) => setEditingOrg({ ...editingOrg, canonical_name: event.target.value })} /></label>
          <label>City<input required className="crm-select" value={editingOrg.city} onChange={(event) => setEditingOrg({ ...editingOrg, city: event.target.value })} /></label>
          <label>Organization type<select className="crm-select" value={editingOrg.org_type} onChange={(event) => setEditingOrg({ ...editingOrg, org_type: event.target.value })}>{organizationTypes.map((type) => <option key={type} value={type}>{formatKey(type)}</option>)}</select></label>
          <label>Territory<select className="crm-select" value={editingOrg.territory} onChange={(event) => setEditingOrg({ ...editingOrg, territory: event.target.value })}>{data?.catalog.territories.map((code) => <option key={code} value={code}>{TERRITORY_LABELS[code] || code}</option>)}</select></label>
        </>}
        {editingUser && <label>Workspace role<select className="crm-select" value={editingUser.role} onChange={(event) => setEditingUser({ ...editingUser, role: event.target.value as Account["role"] })}>{(["rep", "operations", "manager", "leadership"] as const).map((role) => <option key={role} value={role}>{ROLE_LABELS[role]}</option>)}</select></label>}
        <Button type="submit" loading={saving}>Save changes</Button>
      </form>
    </Drawer>
  </div>;
}
