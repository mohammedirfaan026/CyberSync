"use client";

import { useState } from "react";
import Link from "next/link";
import { BarChart3, Bell, BriefcaseMedical, Building2, CalendarCheck2, ClipboardCheck, Clock, Inbox, Menu, Network, Search, Settings, Sparkles, Users, X } from "lucide-react";
import { formatDateTime, ROLE_LABELS } from "@/lib/labels";
import { DemoProfile, NotificationItem, UserSession } from "@/lib/types";
import { Drawer } from "./ui/Drawer";
import { StatusChip } from "./ui/StatusChip";

export type NavDestination = "today" | "leads" | "opportunities" | "assignments" | "insights" | "copilot" | "notifications" | "settings" | "representatives" | "followups" | "approvals" | "company";
type Role = UserSession["role"];
const staff: Role[] = ["rep", "manager", "operations", "admin"];
const commercial: Role[] = ["manager", "operations", "admin"];
const all = [...staff, "leadership"] as Role[];

const navigation = [
  { id: "today", label: "Dashboard", icon: CalendarCheck2, roles: all },
  { id: "leads", label: "Lead management", icon: Inbox, roles: staff },
  { id: "assignments", label: "AI lead assignment", icon: Network, roles: commercial },
  { id: "opportunities", label: "Opportunities", icon: BriefcaseMedical, roles: staff },
  { id: "representatives", label: "Sales representatives", icon: Users, roles: commercial },
  { id: "followups", label: "Follow-ups", icon: Clock, roles: staff },
  { id: "approvals", label: "Approval centre", icon: ClipboardCheck, roles: commercial },
  { id: "company", label: "Company directory", icon: Building2, roles: ["admin", "operations"] as Role[] },
  { id: "insights", label: "Analytics & reports", icon: BarChart3, roles: [...commercial, "leadership"] as Role[] },
  { id: "copilot", label: "Sales copilot", icon: Sparkles, roles: staff },
  { id: "notifications", label: "Notifications", icon: Bell, roles: all },
  { id: "settings", label: "Settings", icon: Settings, roles: commercial },
] as const;

interface Props {
  user: UserSession;
  profiles: DemoProfile[];
  activeTab: NavDestination;
  onTabChange: (tab: NavDestination) => void;
  onSearchLeads: (query: string) => void;
  onSwitchProfile: (membershipId: string) => void;
  onSignOut?: () => void;
  notifications: NotificationItem[];
  unreadCount: number;
  onMarkRead: (notif: NotificationItem) => void;
  onOpenOpportunityFromAlert: (notif: NotificationItem) => void;
  onAdvanceClock: (hours: number) => void;
  onResetDemo: () => void;
  demoBusy: boolean;
  children: React.ReactNode;
}

export function AppShell({ user, profiles, activeTab, onTabChange, onSearchLeads, onSwitchProfile, onSignOut, notifications, unreadCount, onMarkRead, onOpenOpportunityFromAlert, onAdvanceClock, onResetDemo, demoBusy, children }: Props) {
  const [alertOpen, setAlertOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [search, setSearch] = useState("");
  const visible = navigation.filter((item) => item.roles.includes(user.role));
  const company = user.role === "admin" || user.role === "leadership";
  const canSimulate = user.is_demo && profiles.length > 0;

  function go(tab: NavDestination) {
    onTabChange(tab);
    setMenuOpen(false);
  }

  const renderNavigation = (mobile: boolean) => (
    <nav aria-label={mobile ? "Mobile navigation" : "Main workspace navigation"} className="crm-navigation">
      {visible.map(({ id, label, icon: Icon }) => <button key={id} type="button" onClick={() => go(id)} className={`crm-nav-item ${activeTab === id ? "active" : ""}`} aria-current={activeTab === id ? "page" : undefined}>
        <Icon size={17} aria-hidden="true" /><span>{id === "today" && company ? "Company overview" : label}</span>
        {id === "notifications" && unreadCount > 0 && <small>{unreadCount}</small>}
      </button>)}
      <Link className="crm-portal-link" href="/inquiry">Customer portal</Link>
    </nav>
  );

  const demoControls = canSimulate && <div className="crm-demo">
    <div><Clock size={15} /> Demo date simulator</div>
    <p>{formatDateTime(user.business_time)}</p>
    <span>
      <button type="button" disabled={demoBusy} onClick={() => onAdvanceClock(24)}>+1 day</button>
      <button type="button" disabled={demoBusy} onClick={() => onAdvanceClock(72)}>+3 days</button>
      <button type="button" disabled={demoBusy} onClick={onResetDemo}>Reset</button>
    </span>
  </div>;

  return (
    <div className="crm-shell">
      <aside className="crm-sidebar hidden lg:flex">
        <div className="crm-brand">
          <span className="crm-logo"><BriefcaseMedical size={23} strokeWidth={1.85} aria-hidden="true" /></span>
          <div><div className="font-display">PharmaLead <span>AI</span></div><div className="crm-brand-caption">{company ? "Company workspace" : user.role === "rep" ? "Field workspace" : "Commercial workspace"}</div></div>
        </div>
        {renderNavigation(false)}
        {demoControls}
      </aside>

      <div className="crm-frame">
        <header className="crm-topbar">
          <div className="crm-topbar-inner">
            <div className="flex min-w-0 items-center gap-2 lg:hidden">
              <button className="crm-icon-button" type="button" aria-label={menuOpen ? "Close navigation menu" : "Open navigation menu"} aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}>{menuOpen ? <X size={18} /> : <Menu size={18} />}</button>
              <span className="truncate font-display text-sm font-bold">PharmaLead AI</span>
            </div>
            {user.role !== "leadership" ? <form role="search" className="crm-top-search hidden lg:flex" onSubmit={(event) => { event.preventDefault(); onSearchLeads(search.trim()); }}>
              <Search size={17} aria-hidden="true" /><input type="search" aria-label="Search workspace leads" placeholder="Search leads, contacts or products" value={search} onChange={(event) => setSearch(event.target.value)} />
            </form> : <strong className="hidden text-sm lg:block">{user.tenant_name}</strong>}
            <div className="flex min-w-0 items-center gap-2 sm:gap-3">
              <div className="hidden text-right xl:block"><div className="text-sm font-semibold">{user.full_name.split(" (")[0]}</div><div className="text-xs text-[#526579]">{ROLE_LABELS[user.role]}</div></div>
              {onSignOut && <button type="button" className="crm-select" onClick={onSignOut}>Sign out</button>}
              {profiles.length > 0 && <select className="crm-select crm-profile-select" aria-label="Switch team role or account" value={user.membership_id} onChange={(event) => { setSearch(""); setMenuOpen(false); onSwitchProfile(event.target.value); }}>
                {profiles.map((profile) => <option key={profile.membership_id} value={profile.membership_id}>{profile.full_name.split(" (")[0]} · {ROLE_LABELS[profile.role]}</option>)}
              </select>}
              <button className="crm-icon-button crm-bell" type="button" aria-label={`View notifications (${unreadCount} unread)`} onClick={() => setAlertOpen(true)}>
                <Bell size={17} />{unreadCount > 0 && <span>{unreadCount > 99 ? "99+" : unreadCount}</span>}
              </button>
            </div>
          </div>
          {menuOpen && <div className="crm-mobile-menu lg:hidden">{renderNavigation(true)}{demoControls}</div>}
        </header>
        <main className="crm-main">{children}</main>
        <nav aria-label="Quick mobile tabs" className="crm-mobile-tabs lg:hidden">
          {visible.filter((item) => ["today", "leads", "opportunities", "notifications"].includes(item.id)).map(({ id, icon: Icon, label }) => <button type="button" key={id} onClick={() => go(id)} aria-current={activeTab === id ? "page" : undefined}><Icon size={19} />{id === "leads" ? "Leads" : id === "opportunities" ? "Deals" : id === "today" && company ? "Company" : label}</button>)}
        </nav>
      </div>

      <Drawer open={alertOpen} onClose={() => setAlertOpen(false)} title="Notifications" subtitle={`${unreadCount} unread`}>
        {!notifications.length ? <p className="crm-empty">No notifications yet.</p> : <ul className="space-y-3">
          {notifications.map((item) => <li key={item.id} className={`rounded-xl border p-4 ${item.read_at ? "border-[#e1e8ee]" : "border-[#b8ded7] bg-[#f0faf8]"}`}>
            <div className="flex items-start justify-between gap-2"><strong>{item.title}</strong><StatusChip label={item.read_at ? "Read" : "New"} tone={item.read_at ? "muted" : "teal"} /></div>
            <p className="mt-2 text-sm text-[#526579]">{item.message}</p>
            <div className="mt-3 flex flex-wrap justify-between gap-2 text-sm">
              <span>{formatDateTime(item.created_at)}</span>
              {!item.read_at && <button className="crm-text-button" type="button" onClick={() => onMarkRead(item)}>Mark read</button>}
              {(item.opportunity_id || item.lead_id) && <button className="crm-text-button" type="button" onClick={() => { onOpenOpportunityFromAlert(item); setAlertOpen(false); }}>{item.opportunity_id ? "Open opportunity" : "Open lead"}</button>}
            </div>
          </li>)}
        </ul>}
      </Drawer>
    </div>
  );
}
