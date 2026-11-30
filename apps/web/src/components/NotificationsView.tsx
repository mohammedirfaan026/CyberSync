"use client";

import React, { useMemo, useState } from "react";
import { Bell, CheckCircle2 } from "lucide-react";
import { formatDateTime, formatKey } from "@/lib/labels";
import { NotificationItem } from "@/lib/types";
import { Button } from "./ui/Button";
import { PageHeader } from "./ui/PageHeader";
import { EmptyState } from "./ui/StateViews";
import { StatusChip } from "./ui/StatusChip";

interface Props {
  notifications: NotificationItem[];
  onMarkRead: (notif: NotificationItem) => void;
  onOpenOpportunity: (notif: NotificationItem) => void;
}

export function NotificationsView({ notifications, onMarkRead, onOpenOpportunity }: Props) {
  const [filter, setFilter] = useState<"all" | "unread">("all");

  const visible = useMemo(() => {
    if (filter === "unread") return notifications.filter((n) => !n.read_at);
    return notifications;
  }, [notifications, filter]);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Notifications"
        subtitle="New assignments, overdue follow-up reminders, and manager alerts."
        actions={
          <div className="flex gap-1.5">
            {(
              [
                { id: "all", label: `All (${notifications.length})` },
                { id: "unread", label: `Unread (${notifications.filter((n) => !n.read_at).length})` },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilter(f.id)}
                className={`min-h-[38px] rounded-lg border px-3 text-xs font-medium ${
                  filter === f.id
                    ? "border-[#0D7A6F] bg-[#EAF4F2] text-[#0B5B53]"
                    : "border-[#E4E7EC] bg-white text-[#475569] hover:bg-[#F2F4F3]"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        }
      />

      {visible.length === 0 ? (
        <EmptyState
          title="No notifications in this view"
          description="Assignment alerts and follow-up reminders will appear here as deals move forward."
        />
      ) : (
        <div className="space-y-3">
          {visible.map((n) => (
            <article
              key={n.id}
              className={`flex flex-col gap-3 rounded-xl border p-4 sm:flex-row sm:items-start sm:justify-between ${
                n.read_at ? "border-[#E4E7EC] bg-white" : "border-[#BFE3DC] bg-[#EAF4F2]/40"
              }`}
            >
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <Bell className="h-4 w-4 text-[#0D7A6F]" aria-hidden="true" />
                  <h2 className="font-display text-sm font-semibold text-[#0E1B2A]">{n.title}</h2>
                  <StatusChip
                    label={formatKey(n.type)}
                    tone={n.severity === "high" || n.severity === "urgent" ? "risk" : "teal"}
                    hideIcon
                  />
                  {!n.read_at && <StatusChip label="Unread" tone="warn" hideIcon />}
                </div>
                <p className="text-sm text-[#475569]">{n.message}</p>
                <p className="text-xs text-[#64748B]">{formatDateTime(n.created_at)}</p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {n.opportunity_id && (
                  <Button variant="primary" size="sm" onClick={() => onOpenOpportunity(n)}>
                    Open deal
                  </Button>
                )}
                {!n.read_at && (
                  <Button variant="secondary" size="sm" onClick={() => onMarkRead(n)}>
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Mark read
                  </Button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
