"use client";

import React, { useState } from "react";
import { Bell, Clock, RotateCcw, X, Menu, CheckCheck } from "lucide-react";
import { formatDateTime, ROLE_LABELS } from "@/lib/labels";
import { DemoProfile, NotificationItem, UserSession } from "@/lib/types";
import { StatusPill } from "./StatusPill";

export type NavTab = "overview" | "capture" | "inbox" | "routing" | "deals" | "settings";

interface Props {
  user: UserSession;
  profiles: DemoProfile[];
  activeTab: NavTab;
  onTabChange: (tab: NavTab) => void;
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

const ROLE_TABS: Record<string, NavTab[]> = {
  manager: ["overview", "routing", "inbox", "deals", "capture", "settings"],
  operations: ["inbox", "capture", "routing", "overview", "deals", "settings"],
  rep: ["deals", "capture", "inbox"],
  leadership: ["overview"],
  admin: ["overview", "inbox", "routing", "deals", "capture", "settings"],
};

const TAB_LABELS: Record<NavTab, string> = {
  overview: "Overview",
  capture: "Submit Lead",
  inbox: "Inquiries",
  routing: "Assign Leads",
  deals: "Deals",
  settings: "Rules & Audit",
};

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
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const visibleTabs = ROLE_TABS[user.role] || ["overview", "capture", "inbox"];

  return (
    <div className="min-h-screen flex flex-col bg-[#F6F8FA]">
      {/* Demo Time Simulator Top Strip (only in demo workspace) */}
      {user.is_demo && (
        <div className="border-b border-[#CBD5E1] bg-[#EEF2F6] px-4 py-1.5 text-xs text-[#334155]">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Clock className="h-3.5 w-3.5 text-[#0F766E]" />
              <span>
                Demo workspace: <strong>{user.tenant_name}</strong> · Simulated time:{" "}
                <strong className="tabular-nums text-[#0F172A]">{formatDateTime(user.business_time)}</strong>
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-[#475569]">Fast-forward time:</span>
              <button
                type="button"
                disabled={demoBusy}
                onClick={() => onAdvanceClock(24)}
                className="rounded border border-[#CBD5E1] bg-white px-2.5 py-1 text-[11px] font-medium text-[#0F172A] hover:bg-[#F8FAFC] disabled:opacity-50"
              >
                +1 Day
              </button>
              <button
                type="button"
                disabled={demoBusy}
                onClick={() => onAdvanceClock(72)}
                className="rounded border border-[#CBD5E1] bg-white px-2.5 py-1 text-[11px] font-medium text-[#0F172A] hover:bg-[#F8FAFC] disabled:opacity-50"
              >
                +3 Days
              </button>
              <button
                type="button"
                disabled={demoBusy}
                onClick={onResetDemo}
                className="inline-flex items-center gap-1 rounded border border-[#CBD5E1] bg-white px-2.5 py-1 text-[11px] font-medium text-[#475569] hover:text-[#0F172A] disabled:opacity-50"
              >
                <RotateCcw className="h-3 w-3" />
                Reset Demo
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Primary Header */}
      <header className="sticky top-0 z-30 border-b border-[#E2E8F0] bg-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-2.5">
          <div className="flex items-center gap-6">
            <button
              type="button"
              onClick={() => onTabChange(visibleTabs[0])}
              className="text-left"
            >
              <span className="text-base font-bold tracking-tight text-[#0F172A]">PharmaLead</span>
              <span className="ml-2 hidden text-xs font-medium text-[#0F766E] sm:inline">
                Medical Sales Workspace
              </span>
            </button>

            <nav className="hidden md:flex items-center gap-1" aria-label="Primary navigation">
              {visibleTabs.map((tab) => {
                const active = activeTab === tab;
                return (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => onTabChange(tab)}
                    className={`min-h-[40px] rounded-lg px-3.5 text-sm font-medium transition-colors ${
                      active
                        ? "bg-[#F0FDFA] text-[#115E59]"
                        : "text-[#475569] hover:bg-[#F8FAFC] hover:text-[#0F172A]"
                    }`}
                  >
                    {TAB_LABELS[tab]}
                  </button>
                );
              })}
            </nav>
          </div>

          <div className="flex items-center gap-2">
            {/* Role / Person Switcher */}
            <label className="sr-only" htmlFor="role-switcher">
              Switch user account
            </label>
            <select
              id="role-switcher"
              value={user.membership_id}
              onChange={(e) => onSwitchProfile(e.target.value)}
              className="min-h-[40px] max-w-[190px] sm:max-w-[240px] rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-xs font-medium text-[#0F172A]"
            >
              {profiles.map((p) => (
                <option key={p.membership_id} value={p.membership_id}>
                  {p.full_name} ({ROLE_LABELS[p.role] || p.role})
                </option>
              ))}
            </select>

            {/* Notifications Bell */}
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label={`Open alerts (${unreadCount} unread)`}
              className="relative inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-[#CBD5E1] bg-white text-[#0F172A] hover:bg-[#F8FAFC]"
            >
              <Bell className="h-4 w-4" />
              {unreadCount > 0 && (
                <span className="absolute -right-1 -top-1 inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[#9F1239] px-1 text-[11px] font-bold text-white tabular-nums">
                  {unreadCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              aria-label="Menu"
              className="inline-flex min-h-[44px] items-center gap-1 rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-xs font-medium md:hidden"
            >
              <Menu className="h-4 w-4" />
              <span>Menu</span>
            </button>
          </div>
        </div>

        {/* Mobile Dropdown Nav */}
        {mobileMenuOpen && (
          <nav className="border-t border-[#E2E8F0] bg-white px-4 py-2 md:hidden" aria-label="Mobile navigation">
            <div className="flex flex-wrap gap-2">
              {visibleTabs.map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => {
                    onTabChange(tab);
                    setMobileMenuOpen(false);
                  }}
                  className={`min-h-[44px] rounded-lg px-3.5 text-sm font-medium ${
                    activeTab === tab ? "bg-[#0F766E] text-white" : "bg-[#F8FAFC] text-[#0F172A]"
                  }`}
                >
                  {TAB_LABELS[tab]}
                </button>
              ))}
            </div>
          </nav>
        )}
      </header>

      {/* Main Content */}
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 pb-24 md:pb-10">{children}</main>

      {/* Mobile Bottom Nav (44px+ hit targets, never overlaps content thanks to pb-24 above) */}
      <div className="fixed bottom-0 left-0 right-0 z-20 flex border-t border-[#E2E8F0] bg-white md:hidden">
        {visibleTabs.slice(0, 4).map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => onTabChange(tab)}
            className={`flex-1 min-h-[52px] text-xs font-medium ${
              activeTab === tab ? "bg-[#F0FDFA] text-[#115E59] font-semibold" : "text-[#475569]"
            }`}
          >
            {TAB_LABELS[tab]}
          </button>
        ))}
      </div>

      {/* Notifications Slide-Over Drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-40 flex justify-end bg-[#0F172A]/30" role="dialog" aria-modal="true" aria-label="Alerts">
          <div className="flex h-full w-full max-w-md flex-col bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-[#E2E8F0] px-5 py-4">
              <div>
                <h2 className="text-base font-semibold text-[#0F172A]">Alerts & follow-ups</h2>
                <p className="text-xs text-[#475569]">{unreadCount} unread for {user.full_name}</p>
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Close alerts"
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-[#CBD5E1]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-[#E2E8F0]">
              {notifications.length === 0 ? (
                <div className="p-6 text-sm text-[#475569]">
                  No alerts right now. Assignments and follow-up reminders will appear here.
                </div>
              ) : (
                notifications.map((n) => {
                  const isUnread = !n.read_at;
                  const tone =
                    n.severity === "urgent" || n.severity === "high"
                      ? "urgent"
                      : n.severity === "warning"
                        ? "warn"
                        : "teal";
                  return (
                    <div
                      key={n.id}
                      className={`p-4 space-y-2 ${isUnread ? "bg-[#F0FDFA]/60" : "bg-white"}`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="text-sm font-semibold text-[#0F172A]">{n.title}</div>
                        <StatusPill label={isUnread ? "Unread" : "Read"} tone={isUnread ? tone : "muted"} />
                      </div>
                      <p className="text-xs text-[#334155]">{n.message}</p>
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-[#475569]">
                        <span className="tabular-nums">{formatDateTime(n.created_at)}</span>
                        <div className="flex items-center gap-3">
                          {isUnread && (
                            <button
                              type="button"
                              onClick={() => onMarkRead(n)}
                              className="inline-flex items-center gap-1 font-medium text-[#475569] hover:text-[#0F172A]"
                            >
                              <CheckCheck className="h-3.5 w-3.5" />
                              Mark read
                            </button>
                          )}
                          {n.opportunity_id && (
                            <button
                              type="button"
                              onClick={() => {
                                onOpenOpportunityFromAlert(n);
                                setDrawerOpen(false);
                              }}
                              className="font-semibold text-[#0F766E] underline"
                            >
                              Open deal
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
