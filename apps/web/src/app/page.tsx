"use client";

import React, { useCallback, useEffect, useState } from "react";
import { apiFetch, ApiClientError } from "@/lib/api";
import { hostedIdentity, hostedIdentityEnabled } from "@/lib/identity";
import { DemoProfile, NotificationItem, UserSession } from "@/lib/types";
import { AppShell, NavDestination } from "@/components/AppShell";
import { HomeTodayView } from "@/components/HomeTodayView";
import { ManagerDashboard } from "@/components/ManagerDashboard";
import { ApprovalCentre, CompanyDirectory, FollowupsView, RepresentativesView } from "@/components/WorkspaceDirectories";
import { LeadsView } from "@/components/LeadsView";
import { OpportunitiesView } from "@/components/OpportunitiesView";
import { AssignmentsView } from "@/components/AssignmentsView";
import { InsightsView } from "@/components/InsightsView";
import { CopilotView } from "@/components/CopilotView";
import { NotificationsView } from "@/components/NotificationsView";
import { SettingsView } from "@/components/SettingsView";
import { Button } from "@/components/ui/Button";
import { ErrorState, LoadingSkeleton } from "@/components/ui/StateViews";

export default function HomePage() {
  const [profiles, setProfiles] = useState<DemoProfile[]>([]);
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<UserSession | null>(null);
  const [activeTab, setActiveTab] = useState<NavDestination>("today");
  const [selectedLeadId, setSelectedLeadId] = useState<string | null>(null);
  const [leadPreset, setLeadPreset] = useState({ status: "all", query: "", intake: false, csv: false, revision: 0 });
  const [selectedOppId, setSelectedOppId] = useState<string | null>(null);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [refreshTick, setRefreshTick] = useState(0);
  const [loading, setLoading] = useState(true);
  const [demoBusy, setDemoBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);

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
    const defaultTab: Record<string, NavDestination> = {
      rep: "today",
      manager: "today",
      operations: "today",
      leadership: "today",
      admin: "today",
    };
    setActiveTab(defaultTab[loginRes.user.role] || "today");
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
      // Ignore transient poll errors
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
      if (hostedIdentityEnabled) {
        setLoading(false);
        return;
      }
      try {
        const profRes = await apiFetch<{ profiles: DemoProfile[] }>("/v1/auth/demo-profiles");
        setProfiles(profRes.profiles);
        // Demo access is intentional: do not silently enter a shared manager
        // workspace from a public URL.
      } catch (err) {
        setError(
          err instanceof ApiClientError
            ? err.message
            : "Could not reach the PharmaLead backend API. Make sure the backend server is running."
        );
      } finally {
        setLoading(false);
      }
    }
    init();
  }, [loginAs, refreshNotifications]);

  useEffect(() => {
    if (!hostedIdentity) return;
    const { data: { subscription } } = hostedIdentity.auth.onAuthStateChange((event, session) => {
      if (event === "TOKEN_REFRESHED") setToken(session?.access_token ?? null);
      if (event === "SIGNED_OUT") {
        setToken(null);
        setUser(null);
        setNotifications([]);
        setUnreadCount(0);
        setSelectedOppId(null);
        setSelectedLeadId(null);
      }
    });
    return () => subscription.unsubscribe();
  }, []);

  const handleSignIn = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!hostedIdentity) return;
    const form = new FormData(event.currentTarget);
    setSigningIn(true);
    setError(null);
    try {
      const { data, error: providerError } = await hostedIdentity.auth.signInWithPassword({
        email: String(form.get("email") ?? ""),
        password: String(form.get("password") ?? ""),
      });
      if (providerError || !data.session) throw new Error("Could not sign in. Check your credentials and try again.");
      const accessToken = data.session.access_token;
      const profile = await apiFetch<UserSession>("/v1/auth/me", { token: accessToken });
      setUser(profile);
      setToken(accessToken);
      setActiveTab("today");
      await refreshNotifications(accessToken);
    } catch (err) {
      await hostedIdentity.auth.signOut({ scope: "local" });
      setError(err instanceof Error ? err.message : "Could not sign in.");
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    const result = await hostedIdentity?.auth.signOut({ scope: "local" });
    if (result?.error) setError("Could not sign out of the identity provider. Try again.");
  };

  const handleSwitchProfile = async (membershipId: string) => {
    setError(null);
    try {
      const res = await loginAs(membershipId);
      setSelectedOppId(null);
      setSelectedLeadId(null);
      setRefreshTick((t) => t + 1);
      await refreshNotifications(res.access_token);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not switch demo profile.");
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
      setActiveTab("opportunities");
    } else if (notif.lead_id) {
      setSelectedLeadId(notif.lead_id);
      setActiveTab("leads");
    }
  };

  const handleAdvanceClock = async (hours: number) => {
    if (!token || !user) return;
    setDemoBusy(true);
    setError(null);
    try {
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
      await Promise.all([refreshUser(token), refreshNotifications(token)]);
      setRefreshTick((t) => t + 1);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not advance simulated date.");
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
      await Promise.all([refreshUser(token), refreshNotifications(token)]);
      setRefreshTick((t) => t + 1);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not reset demo data.");
    } finally {
      setDemoBusy(false);
    }
  };

  const bumpRefresh = () => {
    if (token) {
      refreshNotifications(token);
    }
    setRefreshTick((t) => t + 1);
  };

  const openLeads = (status = "all", intake = false, query = "", csv = false, leadId: string | null = null) => {
    setLeadPreset((previous) => ({ status, intake, query, csv, revision: previous.revision + 1 }));
    setSelectedLeadId(leadId);
    setActiveTab("leads");
  };
  const navigate = (tab: NavDestination) => {
    if (tab === "leads") openLeads();
    else {
      if (tab === "opportunities") setSelectedOppId(null);
      setActiveTab(tab);
    }
  };
  const openOpportunity = (id: string) => {
    setSelectedOppId(id);
    setActiveTab("opportunities");
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#FAF9F6] p-6 sm:p-10">
        <div className="mx-auto max-w-4xl">
          <LoadingSkeleton label="Preparing PharmaLead workspace..." />
        </div>
      </div>
    );
  }

  if (hostedIdentityEnabled && (!user || !token)) {
    return (
      <main className="mx-auto max-w-md space-y-5 px-6 py-16">
        <h1 className="text-2xl font-bold">Sign in to PharmaLead</h1>
        {error && <p role="alert" className="text-red-800">{error}</p>}
        {hostedIdentity ? (
          <form onSubmit={handleSignIn} className="space-y-4">
            <label className="block">Work email<input className="block w-full rounded border p-2" name="email" type="email" autoComplete="username" required /></label>
            <label className="block">Password<input className="block w-full rounded border p-2" name="password" type="password" autoComplete="current-password" required /></label>
            <Button type="submit" disabled={signingIn}>{signingIn ? "Signing in…" : "Sign in"}</Button>
          </form>
        ) : <p>Workspace identity configuration is missing.</p>}
      </main>
    );
  }

  if (!hostedIdentityEnabled && !error && (!user || !token)) {
    return (
      <main className="min-h-screen bg-[#FAF9F6] px-6 py-12 sm:py-20">
        <section className="mx-auto max-w-2xl rounded-2xl border border-[#D9E2E6] bg-white p-6 shadow-sm sm:p-9">
          <p className="text-xs font-semibold tracking-[0.16em] text-[#0B5B53] uppercase">PharmaLead AI demonstration</p>
          <h1 className="mt-2 font-display text-3xl font-semibold text-[#0E1B2A]">Choose a fictional workspace role</h1>
          <p className="mt-3 max-w-xl text-sm leading-6 text-[#475569]">This shared demo contains fictional healthcare data only. Choose a role to explore the workflow; do not enter real customer or patient information.</p>
          <div className="mt-6 grid gap-3 sm:grid-cols-2">
            {profiles.map((profile) => (
              <button
                key={profile.membership_id}
                type="button"
                onClick={() => { void handleSwitchProfile(profile.membership_id); }}
                className="rounded-xl border border-[#D9E2E6] bg-[#FAF9F6] p-4 text-left transition hover:border-[#0D7A6F] hover:bg-[#EAF4F2] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0D7A6F]"
              >
                <span className="block text-sm font-semibold text-[#0E1B2A]">{profile.full_name}</span>
                <span className="mt-1 block text-xs text-[#475569]">{profile.role.replace(/_/g, " ")}</span>
              </button>
            ))}
          </div>
          <a href="/inquiry" className="mt-6 inline-block text-sm font-medium text-[#0B5B53] underline underline-offset-4">Open the customer inquiry demonstration</a>
        </section>
      </main>
    );
  }

  if (error && !user) {
    return (
      <div className="min-h-screen bg-[#FAF9F6] p-6 sm:p-10">
        <div className="mx-auto max-w-xl space-y-4">
          <ErrorState message={error} onRetry={() => window.location.reload()} />
          <div className="rounded-xl border border-[#E4E7EC] bg-white p-5 text-sm text-[#475569]">
            <p className="font-semibold text-[#0E1B2A]">Backend connection check</p>
            <p className="mt-1">Ensure the Python API service is running, then try again.</p>
            <div className="mt-3">
              <Button variant="primary" onClick={() => window.location.reload()}>
                Retry connection
              </Button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!user || !token) return null;

  const viewKey = `${user.membership_id}-${refreshTick}`;

  return (
    <AppShell
      user={user}
      profiles={profiles}
      activeTab={activeTab}
      onTabChange={navigate}
      onSearchLeads={(query) => openLeads("all", false, query)}
      onSwitchProfile={handleSwitchProfile}
      onSignOut={hostedIdentityEnabled ? handleSignOut : undefined}
      notifications={notifications}
      unreadCount={unreadCount}
      onMarkRead={handleMarkRead}
      onOpenOpportunityFromAlert={handleOpenAlert}
      onAdvanceClock={handleAdvanceClock}
      onResetDemo={handleResetDemo}
      demoBusy={demoBusy}
    >
      {error && (
        <div className="mb-4">
          <ErrorState message={error} onRetry={() => setError(null)} />
        </div>
      )}

      {activeTab === "today" && (user.role === "rep" ? (
        <HomeTodayView
          key={`today-${viewKey}`}
          token={token}
          user={user}
          onNavigate={navigate}
          onOpenOpportunity={(oppId) => {
            setSelectedOppId(oppId);
            setActiveTab("opportunities");
          }}
          onOpenLead={(leadId) => openLeads("all", false, "", false, leadId)}
          onDataChanged={bumpRefresh}
        />
      ) : <ManagerDashboard key={`manager-${viewKey}`} token={token} user={user} onNavigate={navigate} onLeads={openLeads} onOpenLead={(leadId) => openLeads("all", false, "", false, leadId)} onOpenOpportunity={openOpportunity} />)}

      {activeTab === "leads" && (
        <LeadsView
          key={`leads-${user.membership_id}-${leadPreset.revision}`}
          token={token}
          role={user.role}
          selectedLeadId={selectedLeadId}
          onSelectLead={setSelectedLeadId}
          onOpenOpportunity={(oppId) => {
            setSelectedOppId(oppId);
            setActiveTab("opportunities");
          }}
          onNavigate={setActiveTab}
          onDataChanged={bumpRefresh}
          initialStatus={leadPreset.status}
          initialSearch={leadPreset.query}
          openIntake={leadPreset.intake}
          initialIntakeTab={leadPreset.csv ? "csv" : "quick"}
        />
      )}

      {activeTab === "opportunities" && (
        <OpportunitiesView
          key={`opps-${viewKey}`}
          token={token}
          role={user.role}
          selectedOppId={selectedOppId}
          onSelectOpp={setSelectedOppId}
          onOpenLead={(leadId) => openLeads("all", false, "", false, leadId)}
          onNavigate={setActiveTab}
          onDataChanged={bumpRefresh}
        />
      )}

      {activeTab === "assignments" && (
        <AssignmentsView
          key={`assign-${user.membership_id}`}
          token={token}
          role={user.role}
          onCommitted={bumpRefresh}
          onNavigate={setActiveTab}
        />
      )}

      {activeTab === "followups" && <FollowupsView key={`followups-${viewKey}`} token={token} user={user} onOpen={openOpportunity} />}
      {activeTab === "approvals" && <ApprovalCentre key={`approvals-${viewKey}`} token={token} onNavigate={navigate} onLead={(id) => openLeads("all", false, "", false, id)} onQueue={() => openLeads("pending")} />}
      {activeTab === "representatives" && <RepresentativesView key={`representatives-${viewKey}`} token={token} role={user.role} />}
      {activeTab === "company" && <CompanyDirectory key={`company-${viewKey}`} token={token} user={user} onNavigate={navigate} onImport={() => openLeads("all", true, "", true)} />}

      {activeTab === "insights" && (
        <InsightsView
          key={`insights-${viewKey}`}
          token={token}
          role={user.role}
          onOpenOpportunity={(oppId) => {
            setSelectedOppId(oppId);
            setActiveTab("opportunities");
          }}
          onNavigate={setActiveTab}
        />
      )}

      {activeTab === "copilot" && (
        <CopilotView
          key={`copilot-${viewKey}`}
          token={token}
          role={user.role}
          selectedOppId={selectedOppId}
          onSelectOpp={setSelectedOppId}
          onNavigate={setActiveTab}
          onDataChanged={bumpRefresh}
        />
      )}

      {activeTab === "notifications" && (
        <NotificationsView
          notifications={notifications}
          onMarkRead={handleMarkRead}
          onOpenOpportunity={handleOpenAlert}
        />
      )}

      {activeTab === "settings" && <SettingsView key={`settings-${viewKey}`} token={token} role={user.role} />}
    </AppShell>
  );
}
