"use client";

import React, { useState } from "react";
import {
  BarChart3,
  Bell,
  BriefcaseMedical,
  CalendarCheck2,
  Clock,
  Inbox,
  Menu,
  RotateCcw,
  Settings,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import { formatDateTime, ROLE_LABELS } from "@/lib/labels";
import { DemoProfile, NotificationItem, UserSession } from "@/lib/types";
import { Drawer } from "./ui/Drawer";
import { StatusChip } from "./ui/StatusChip";

export type NavDestination =
  | "today"
  | "leads"
  | "opportunities"
  | "assignments"
  | "insights"
  | "copilot"
  | "notifications"
  | "settings";

interface NavItem {
  id: NavDestination;
  label: string;
  Icon: React.ComponentType<{ className?: string }>;
  roles: Array<UserSession["role"]>;
}

const NAV_ITEMS: NavItem[] = [
  { id: "today", label: "Home / Today", Icon: CalendarCheck2, roles: ["rep", "manager", "operations", "leadership", "admin"] },
  { id: "leads", label: "Leads", Icon: Inbox, roles: ["rep", "manager", "operations", "admin", "leadership"] },
  { id: "opportunities", label: "Opportunities", Icon: BriefcaseMedical, roles: ["rep", "manager", "operations", "admin", "leadership"] },
  { id: "assignments", label: "Team assignments", Icon: Users, roles: ["manager", "operations", "admin", "rep", "leadership"] },
  { id: "insights", label: "Insights", Icon: BarChart3, roles: ["manager", "leadership", "operations", "admin", "rep"] },
  { id: "copilot", label: "AI Copilot", Icon: Sparkles, roles: ["rep", "manager", "operations", "admin", "leadership"] },
  { id: "notifications", label: "Notifications", Icon: Bell, roles: ["rep", "manager", "operations", "leadership", "admin"] },
  { id: "settings", label: "Settings", Icon: Settings, roles: ["admin", "operations", "manager", "rep", "leadership"] },
];

interface Props {
  user: UserSession;
  profiles: DemoProfile[];
  activeTab: NavDestination;
  onTabChange: (tab: NavDestination) => void;
  onSwitchProfile: (membershipId: string) => void;
  notifications: NotificationItem[];
  unreadCount: number;
  onMarkRead: (notif: NotificationItem) => void;
  onOpenOpportunityFromAlert: (notif: NotificationItem) => void;
  onAdvanceClock: (hours: number) => void;
  onResetDemo: () => void;
  demoBusy: boolean;
  children: React.ReactNode;
}

export function AppShell({
  user,
  profiles,
  activeTab,
  onTabChange,
  onSwitchProfile,
  notifications,
  unreadCount,
  onMarkRead,
  onOpenOpportunityFromAlert,
  onAdvanceClock,
  onResetDemo,
  demoBusy,
  children,
}: Props) {
  const [alertDrawerOpen, setAlertDrawerOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const renderNavLinks = (mobile = false) =>
    NAV_ITEMS.map((item) => {
      const active = activeTab === item.id;
      const Icon = item.Icon;
      return (
        <button
          key={item.id}
          type="button"
          onClick={() => {
            onTabChange(item.id);
            if (mobile) setMobileMenuOpen(false);
          }}
          className={`flex w-full items-center justify-between gap-2.5 rounded-xl px-3.5 min-h-[44px] text-sm font-medium transition-all ${
            active
              ? "bg-[#4F46E5] text-white shadow-[0_2px_8px_rgba(79,70,229,0.25)] font-semibold"
              : "text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#0F172A]"
          }`}
        >
          <span className="flex items-center gap-3">
            <Icon className={`h-4 w-4 shrink-0 ${active ? "text-white" : "text-[#64748B]"}`} aria-hidden="true" />
            <span>{item.label}</span>
          </span>
          {item.id === "notifications" && unreadCount > 0 && (
            <span className={`inline-flex h-5 min-w-[20px] items-center justify-center rounded-full px-1.5 text-[11px] font-bold tabular-nums ${
              active ? "bg-white text-[#4F46E5]" : "bg-[#EF4444] text-white"
            }`}>
              {unreadCount}
            </span>
          )}
        </button>
      );
    });

  return (
    <div className="min-h-screen flex bg-[#F6F8FB] text-[#0F172A]">
      {/* Desktop Left Navigation Rail */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:border-r lg:border-[#E2E8F0] lg:bg-white lg:sticky lg:top-0 lg:h-screen shadow-[1px_0_4px_rgba(0,0,0,0.02)]">
        <div className="flex items-center gap-3 border-b border-[#E2E8F0] px-5 py-4">
          <div className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-tr from-[#3730A3] via-[#4F46E5] to-[#7C3AED] text-white shadow-[0_2px_6px_rgba(79,70,229,0.35)]">
            <BriefcaseMedical className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <span className="font-display text-base font-extrabold tracking-tight text-[#0F172A]">PharmaLead</span>
              <span className="rounded bg-[#EEF2FF] px-1.5 py-0.5 text-[10px] font-bold text-[#4F46E5]">AI</span>
            </div>
            <div className="text-[11px] font-medium text-[#64748B]">{user.tenant_name}</div>
          </div>
        </div>

        <nav className="flex-1 space-y-1.5 overflow-y-auto p-3.5" aria-label="Main workspace navigation">
          {renderNavLinks(false)}
        </nav>

        {/* Subtle Demo Time Simulator inside bottom of sidebar when demo tenant */}
        {user.is_demo && (
          <div className="border-t border-[#E2E8F0] bg-[#F8FAFC] p-3.5 space-y-2">
            <div className="flex items-center justify-between text-[11px] font-semibold text-[#64748B]">
              <span className="flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5 text-[#4F46E5]" aria-hidden="true" />
                <span>Simulation clock</span>
              </span>
              <span className="rounded bg-[#EEF2FF] px-1.5 py-0.2 text-[9px] font-bold text-[#4338CA]">LIVE</span>
            </div>
            <div className="text-xs font-semibold tabular-nums text-[#0F172A]">
              {formatDateTime(user.business_time)}
            </div>
            <div className="flex flex-wrap gap-1.5 pt-0.5">
              <button
                type="button"
                disabled={demoBusy}
                onClick={() => onAdvanceClock(24)}
                className="min-h-[30px] rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-[11px] font-medium text-[#0F172A] hover:bg-[#F1F5F9] hover:border-[#94A3B8] disabled:opacity-50 transition-colors shadow-sm"
              >
                +1 day
              </button>
              <button
                type="button"
                disabled={demoBusy}
                onClick={() => onAdvanceClock(72)}
                className="min-h-[30px] rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-[11px] font-medium text-[#0F172A] hover:bg-[#F1F5F9] hover:border-[#94A3B8] disabled:opacity-50 transition-colors shadow-sm"
              >
                +3 days
              </button>
              <button
                type="button"
                disabled={demoBusy}
                onClick={onResetDemo}
                className="inline-flex min-h-[30px] items-center gap-1 rounded-lg border border-[#CBD5E1] bg-white px-2 text-[11px] font-medium text-[#64748B] hover:text-[#0F172A] hover:bg-[#F1F5F9] disabled:opacity-50 transition-colors shadow-sm"
              >
                <RotateCcw className="h-3 w-3" aria-hidden="true" />
                Reset
              </button>
            </div>
          </div>
        )}
      </aside>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Utility Header */}
        <header className="sticky top-0 z-30 border-b border-[#E2E8F0] bg-white/95 backdrop-blur-md shadow-[0_1px_3px_rgba(0,0,0,0.02)]">
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3 sm:px-8">
            <div className="flex items-center gap-3 lg:hidden">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
                aria-label="Open navigation menu"
                className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl border border-[#CBD5E1] text-[#0F172A]"
              >
                {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
              </button>
              <span className="font-display text-base font-bold text-[#0F172A]">PharmaLead AI</span>
            </div>

            <div className="hidden lg:flex items-center gap-3">
              <div className="flex items-center gap-2 rounded-xl bg-[#F1F5F9] px-3 py-1.5 text-xs text-[#64748B]">
                <span className="h-2 w-2 rounded-full bg-[#10B981] animate-pulse"></span>
                <span>Active Workspace:</span>
                <span className="font-semibold text-[#0F172A]">{user.tenant_name}</span>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <div className="flex items-center gap-2">
                <div className="hidden sm:flex flex-col text-right">
                  <span className="text-xs font-bold text-[#0F172A] leading-tight">{user.full_name}</span>
                  <span className="text-[10px] font-medium text-[#64748B]">{ROLE_LABELS[user.role] || user.role}</span>
                </div>
                <div className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[#EEF2FF] text-[#4F46E5] font-bold text-xs border border-[#C7D2FE]">
                  {user.full_name.charAt(0)}
                </div>
              </div>

              <div className="h-5 w-px bg-[#E2E8F0] hidden sm:block"></div>

              <div className="flex items-center gap-2">
                <label className="sr-only" htmlFor="role-switcher">
                  Switch team role or account
                </label>
                <select
                  id="role-switcher"
                  value={user.membership_id}
                  onChange={(e) => onSwitchProfile(e.target.value)}
                  className="min-h-[38px] max-w-[170px] sm:max-w-[240px] rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] px-3 text-xs font-medium text-[#0F172A] hover:border-[#94A3B8] transition-colors"
                >
                  {profiles.map((p) => (
                    <option key={p.membership_id} value={p.membership_id}>
                      {p.full_name} ({ROLE_LABELS[p.role] || p.role})
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  onClick={() => setAlertDrawerOpen(true)}
                  aria-label={`View notifications (${unreadCount} unread)`}
                  className="relative inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] text-[#0F172A] hover:bg-white hover:border-[#94A3B8] transition-colors"
                >
                  <Bell className="h-4 w-4" aria-hidden="true" />
                  {unreadCount > 0 && (
                    <span className="absolute -right-1 -top-1 inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[#EF4444] px-1 text-[11px] font-bold text-white tabular-nums shadow-sm">
                      {unreadCount}
                    </span>
                  )}
                </button>
              </div>
            </div>
          </div>

          {mobileMenuOpen && (
            <div className="border-t border-[#E4E7EC] bg-white p-3 space-y-2 lg:hidden">
              <nav className="space-y-1" aria-label="Mobile navigation">
                {renderNavLinks(true)}
              </nav>
              {user.is_demo && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#FAF9F6] p-3 text-xs border border-[#E4E7EC]">
                  <span className="tabular-nums font-medium">{formatDateTime(user.business_time)}</span>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      disabled={demoBusy}
                      onClick={() => onAdvanceClock(24)}
                      className="rounded border border-[#CBD5E1] bg-white px-2.5 py-1 font-medium"
                    >
                      +1 day
                    </button>
                    <button
                      type="button"
                      disabled={demoBusy}
                      onClick={() => onAdvanceClock(72)}
                      className="rounded border border-[#CBD5E1] bg-white px-2.5 py-1 font-medium"
                    >
                      +3 days
                    </button>
                    <button
                      type="button"
                      disabled={demoBusy}
                      onClick={onResetDemo}
                      className="rounded border border-[#CBD5E1] bg-white px-2.5 py-1 font-medium"
                    >
                      Reset
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </header>

        {/* Page Content */}
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 pb-24 sm:px-6 lg:pb-12">
          {children}
        </main>

        {/* Mobile Bottom Tab Bar (Field-Rep First) */}
        <nav
          aria-label="Quick mobile tabs"
          className="fixed bottom-0 left-0 right-0 z-30 flex border-t border-[#E4E7EC] bg-white lg:hidden"
        >
          {(
            [
              { id: "today", label: "Today", Icon: CalendarCheck2 },
              { id: "leads", label: "Leads", Icon: Inbox },
              { id: "opportunities", label: "Deals", Icon: BriefcaseMedical },
              { id: "copilot", label: "Copilot", Icon: Sparkles },
            ] as const
          ).map((item) => {
            const active = activeTab === item.id;
            const Icon = item.Icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onTabChange(item.id)}
                className={`flex flex-1 min-h-[54px] flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
                  active ? "bg-[#EAF4F2] text-[#0B5B53] font-semibold" : "text-[#475569]"
                }`}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Quick Notifications Slide-Over Drawer */}
      <Drawer
        open={alertDrawerOpen}
        onClose={() => setAlertDrawerOpen(false)}
        title="Notifications"
        subtitle={`${unreadCount} unread for ${user.full_name}`}
      >
        {notifications.length === 0 ? (
          <p className="text-sm text-[#475569]">
            You have no alerts right now. New assignments and follow-up reminders appear here.
          </p>
        ) : (
          <div className="space-y-3">
            {notifications.map((n) => {
              const unread = !n.read_at;
              const tone =
                n.severity === "urgent" || n.severity === "high"
                  ? "risk"
                  : n.severity === "warning"
                    ? "warn"
                    : "teal";
              return (
                <div
                  key={n.id}
                  className={`rounded-xl border p-4 space-y-2 ${
                    unread ? "border-[#BFE3DC] bg-[#EAF4F2]/50" : "border-[#E4E7EC] bg-white"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="text-sm font-semibold text-[#0E1B2A]">{n.title}</div>
                    <StatusChip label={unread ? "New" : "Read"} tone={unread ? tone : "muted"} />
                  </div>
                  <p className="text-xs text-[#475569]">{n.message}</p>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-[#475569]">
                    <span className="tabular-nums">{formatDateTime(n.created_at)}</span>
                    <div className="flex items-center gap-3">
                      {unread && (
                        <button
                          type="button"
                          onClick={() => onMarkRead(n)}
                          className="font-medium text-[#475569] hover:text-[#0E1B2A]"
                        >
                          Mark read
                        </button>
                      )}
                      {n.opportunity_id && (
                        <button
                          type="button"
                          onClick={() => {
                            onOpenOpportunityFromAlert(n);
                            setAlertDrawerOpen(false);
                          }}
                          className="font-semibold text-[#0D7A6F] underline"
                        >
                          Open opportunity
                        </button>
                      )}
                    </div>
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
