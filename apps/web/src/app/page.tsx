"use client";

import React, { useCallback, useEffect, useState } from "react";
import { apiFetch, ApiClientError } from "@/lib/api";
import { DemoProfile, NotificationItem, UserSession } from "@/lib/types";
import { AppShell, NavTab } from "@/components/AppShell";
import { CaptureView } from "@/components/CaptureView";
import { InboxView } from "@/components/InboxView";
import { RoutingView } from "@/components/RoutingView";
import { DealsView } from "@/components/DealsView";
import { OverviewView } from "@/components/OverviewView";
import { SettingsView } from "@/components/SettingsView";

export default function HomePage() {
  const [profiles, setProfiles] = useState<DemoProfile[]>([]);
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<UserSession | null>(null);
  const [activeTab, setActiveTab] = useState<NavTab>("overview");
  const [selectedLeadId, setSelectedLeadId] = useState<string | null>(null);
  const [selectedOppId, setSelectedOppId] = useState<string | null>(null);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [demoBusy, setDemoBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loginAs = useCallback(async (membershipId: string) => {
    const loginRes = await apiFetch<{ access_token: string; user: UserSession }>("/v1/auth/login", {
      method: "POST",
      body: { membership_id: membershipId },
    });
    setToken(loginRes.access_token);
    setUser(loginRes.user);
    if (typeof window !== "undefined") {
      window.localStorage.setItem("pharmalead_token", loginRes.access_token);
      window.localStorage.setItem("pharmalead_membership", membershipId);
    }
    const defaultTab: Record<string, NavTab> = {
      manager: "overview",
      operations: "inbox",
      rep: "deals",
      leadership: "overview",
      admin: "overview",
    };
    setActiveTab(defaultTab[loginRes.user.role] || "overview");
    return loginRes;
  }, []);

  const refreshNotifications = useCallback(async (authToken: string) => {
    try {
      const res = await apiFetch<{ unread_count: number; items: NotificationItem[] }>("/v1/notifications", {
        token: authToken,
      });
      setNotifications(res.items);
      setUnreadCount(res.unread_count);
    } catch {
      // ignore transient poll failures
    }
  }, []);

  const refreshUser = useCallback(async (authToken: string) => {
    const me = await apiFetch<UserSession>("/v1/auth/me", { token: authToken });
    setUser(me);
  }, []);

  useEffect(() => {
    async function init() {
      setLoading(true);
      setError(null);
      try {
        const profRes = await apiFetch<{ profiles: DemoProfile[] }>("/v1/auth/demo-profiles");
        setProfiles(profRes.profiles);
        const savedId = typeof window !== "undefined" ? window.localStorage.getItem("pharmalead_membership") : null;
        const managerProf =
          profRes.profiles.find((p) => p.membership_id === savedId) ||
          profRes.profiles.find((p) => p.role === "manager") ||
          profRes.profiles[0];

        if (managerProf) {
          const res = await loginAs(managerProf.membership_id);
          await refreshNotifications(res.access_token);
        }
      } catch (err) {
        setError(
          err instanceof ApiClientError
            ? err.message
            : "Could not reach the PharmaLead backend API. Make sure the Python server is running on port 8000."
        );
      } finally {
        setLoading(false);
      }
    }
    init();
  }, [loginAs, refreshNotifications]);

  const handleSwitchProfile = async (membershipId: string) => {
    setError(null);
    try {
      const res = await loginAs(membershipId);
      setSelectedOppId(null);
      setSelectedLeadId(null);
      await refreshNotifications(res.access_token);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not switch account.");
    }
  };

  const handleMarkRead = async (notif: NotificationItem) => {
    if (!token) return;
    await apiFetch(`/v1/notifications/${notif.id}`, {
      method: "PATCH",
      token,
      body: { read: true },
    });
    await refreshNotifications(token);
  };

  const handleOpenAlert = async (notif: NotificationItem) => {
    if (token && !notif.read_at) {
      await handleMarkRead(notif);
    }
    if (notif.opportunity_id) {
      setSelectedOppId(notif.opportunity_id);
      setActiveTab("deals");
    }
  };

  const handleAdvanceClock = async (hours: number) => {
    if (!token || !user) return;
    setDemoBusy(true);
    setError(null);
    try {
      // Demo Time Simulator uses Demo Admin authorization while keeping current user view active
      let adminToken = token;
      if (user.role !== "admin") {
        const adminProf = profiles.find((p) => p.role === "admin");
        if (adminProf) {
          const adm = await apiFetch<{ access_token: string }>("/v1/auth/login", {
            method: "POST",
            body: { membership_id: adminProf.membership_id },
          });
          adminToken = adm.access_token;
        }
      }
      await apiFetch("/v1/demo/clock/advance", {
        method: "POST",
        token: adminToken,
        body: { advance_hours: hours },
      });
      await refreshUser(token);
      await refreshNotifications(token);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not advance simulated time.");
    } finally {
      setDemoBusy(false);
    }
  };

  const handleResetDemo = async () => {
    if (!token || !user) return;
    setDemoBusy(true);
    setError(null);
    try {
      let mgrToken = token;
      if (user.role !== "admin" && user.role !== "manager") {
        const mgrProf = profiles.find((p) => p.role === "manager");
        if (mgrProf) {
          const adm = await apiFetch<{ access_token: string }>("/v1/auth/login", {
            method: "POST",
            body: { membership_id: mgrProf.membership_id },
          });
          mgrToken = adm.access_token;
        }
      }
      await apiFetch("/v1/demo/reset", { method: "POST", token: mgrToken });
      setSelectedLeadId(null);
      setSelectedOppId(null);
      await refreshUser(token);
      await refreshNotifications(token);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not reset demo.");
    } finally {
      setDemoBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F6F8FA] p-6">
        <div className="rounded-xl border border-[#E2E8F0] bg-white px-6 py-5 text-sm text-[#475569]">
          Loading PharmaLead workspace...
        </div>
      </div>
    );
  }

  if (error && !user) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F6F8FA] p-6">
        <div className="max-w-md rounded-xl border border-[#FECDD3] bg-white p-6 space-y-3">
          <h1 className="text-lg font-semibold text-[#9F1239]">Connection needed</h1>
          <p className="text-sm text-[#334155]">{error}</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="min-h-[44px] rounded-lg bg-[#0F766E] px-4 text-sm font-medium text-white"
          >
            Try Again
          </button>
        </div>
      </div>
    );
  }

  if (!user || !token) return null;

  return (
    <AppShell
      user={user}
      profiles={profiles}
      activeTab={activeTab}
      onTabChange={setActiveTab}
      onSwitchProfile={handleSwitchProfile}
      notifications={notifications}
      unreadCount={unreadCount}
      onMarkRead={handleMarkRead}
      onOpenOpportunityFromAlert={handleOpenAlert}
      onAdvanceClock={handleAdvanceClock}
      onResetDemo={handleResetDemo}
      demoBusy={demoBusy}
    >
      {error && (
        <div className="mb-4 rounded-lg border border-[#FECDD3] bg-[#FFF1F2] p-3 text-sm text-[#9F1239]">
          {error}
        </div>
      )}

      {activeTab === "overview" && (
        <OverviewView
          key={`${user.membership_id}-${user.business_time}`}
          token={token}
          role={user.role}
          onOpenOpportunity={(oppId) => {
            setSelectedOppId(oppId);
            setActiveTab("deals");
          }}
        />
      )}

      {activeTab === "capture" && (
        <CaptureView
          token={token}
          onLeadCreated={() => refreshNotifications(token)}
          onOpenLead={(leadId) => {
            setSelectedLeadId(leadId);
            setActiveTab("inbox");
          }}
        />
      )}

      {activeTab === "inbox" && (
        <InboxView
          token={token}
          role={user.role}
          selectedLeadId={selectedLeadId}
          onSelectLead={setSelectedLeadId}
          onOpenOpportunity={(oppId) => {
            setSelectedOppId(oppId);
            setActiveTab("deals");
          }}
        />
      )}

      {activeTab === "routing" && (
        <RoutingView
          token={token}
          role={user.role}
          onCommitted={() => refreshNotifications(token)}
        />
      )}

      {activeTab === "deals" && (
        <DealsView
          key={`${user.membership_id}-${user.business_time}`}
          token={token}
          role={user.role}
          selectedOppId={selectedOppId}
          onSelectOpp={setSelectedOppId}
        />
      )}

      {activeTab === "settings" && <SettingsView token={token} role={user.role} />}
    </AppShell>
  );
}
