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

export function AppShell({
  user,
  profiles,
  activeTab,
  onTabChange,
  onSwitchProfile,
  onSignOut,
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
          className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 min-h-[42px] text-sm font-medium transition-colors ${
            active
              ? "bg-[#EAF4F2] text-[#0B5B53]"
              : "text-[#475569] hover:bg-[#F2F4F3] hover:text-[#0E1B2A]"
          }`}
        >
          <span className="flex items-center gap-2.5">
            <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{item.label}</span>
          </span>
          {item.id === "notifications" && unreadCount > 0 && (
            <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[#991B1B] px-1.5 text-[11px] font-semibold text-white tabular-nums">
              {unreadCount}
            </span>
          )}
        </button>
      );
    });

  return (
    <div className="min-h-screen flex bg-[#FAF9F6] text-[#0E1B2A]">
      {/* Desktop Left Navigation Rail */}
      <aside className="hidden lg:flex lg:w-60 lg:flex-col lg:border-r lg:border-[#E4E7EC] lg:bg-white lg:sticky lg:top-0 lg:h-screen">
        <div className="flex items-center gap-2.5 border-b border-[#E4E7EC] px-5 py-4">
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#0D7A6F] text-white font-display text-sm font-bold">
            P
          </span>
          <div>
            <div className="font-display text-sm font-bold text-[#0E1B2A]">PharmaLead</div>
            <div className="text-[11px] text-[#475569]">{user.tenant_name}</div>
          </div>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto p-3" aria-label="Main workspace navigation">
          {renderNavLinks(false)}
        </nav>

        {/* Subtle Demo Time Simulator inside bottom of sidebar when demo tenant */}
        {user.is_demo && (
          <div className="border-t border-[#E4E7EC] bg-[#FAF9F6] p-3 space-y-2">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#475569]">
              <Clock className="h-3.5 w-3.5 text-[#0D7A6F]" aria-hidden="true" />
              <span>Demo date simulator</span>
            </div>
            <div className="text-xs font-medium tabular-nums text-[#0E1B2A]">
              {formatDateTime(user.business_time)}
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                disabled={demoBusy}
                onClick={() => onAdvanceClock(24)}
                className="min-h-[32px] rounded-md border border-[#CBD5E1] bg-white px-2.5 text-[11px] font-medium text-[#0E1B2A] hover:bg-[#F2F4F3] disabled:opacity-50"
              >
                +1 day
              </button>
              <button
                type="button"
                disabled={demoBusy}
                onClick={() => onAdvanceClock(72)}
                className="min-h-[32px] rounded-md border border-[#CBD5E1] bg-white px-2.5 text-[11px] font-medium text-[#0E1B2A] hover:bg-[#F2F4F3] disabled:opacity-50"
              >
                +3 days
              </button>
              <button
                type="button"
                disabled={demoBusy}
                onClick={onResetDemo}
                className="inline-flex min-h-[32px] items-center gap-1 rounded-md border border-[#CBD5E1] bg-white px-2 text-[11px] font-medium text-[#475569] hover:text-[#0E1B2A] disabled:opacity-50"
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
        <header className="sticky top-0 z-30 border-b border-[#E4E7EC] bg-white/95 backdrop-blur-sm">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
            <div className="flex items-center gap-2.5 lg:hidden">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
                aria-label="Open navigation menu"
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-[#E4E7EC] text-[#0E1B2A]"
              >
                {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
              </button>
              <span className="font-display text-base font-bold text-[#0E1B2A]">PharmaLead</span>
            </div>

            <div className="hidden lg:flex items-center gap-2 text-xs text-[#475569]">
              <span className="font-medium text-[#0E1B2A]">{user.full_name}</span>
              <span>·</span>
              <StatusChip label={ROLE_LABELS[user.role] || user.role} tone="teal" hideIcon />
            </div>

            <div className="flex items-center gap-2">
              {onSignOut && (
                <button type="button" onClick={onSignOut} className="min-h-10 rounded-lg border border-[#CBD5E1] px-3 text-xs font-medium">Sign out</button>
              )}
              {profiles.length > 0 && <>
              <label className="sr-only" htmlFor="role-switcher">
                Switch team role or account
              </label>
              <select
                id="role-switcher"
                value={user.membership_id}
                onChange={(e) => onSwitchProfile(e.target.value)}
                className="min-h-[40px] max-w-[190px] sm:max-w-[260px] rounded-lg border border-[#CBD5E1] bg-white px-3 text-xs font-medium text-[#0E1B2A]"
              >
                {profiles.map((p) => (
                  <option key={p.membership_id} value={p.membership_id}>
                    {p.full_name} ({ROLE_LABELS[p.role] || p.role})
                  </option>
                ))}
              </select>
              </>}

              <button
                type="button"
                onClick={() => setAlertDrawerOpen(true)}
                aria-label={`View notifications (${unreadCount} unread)`}
                className="relative inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-[#CBD5E1] bg-white text-[#0E1B2A] hover:bg-[#F2F4F3]"
              >
                <Bell className="h-4 w-4" aria-hidden="true" />
                {unreadCount > 0 && (
                  <span className="absolute -right-1 -top-1 inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[#991B1B] px-1 text-[11px] font-bold text-white tabular-nums">
                    {unreadCount}
                  </span>
                )}
              </button>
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
