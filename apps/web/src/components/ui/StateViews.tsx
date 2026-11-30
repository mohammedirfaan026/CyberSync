"use client";

import React from "react";
import { AlertTriangle, Inbox, Lock, RefreshCw, ShieldAlert } from "lucide-react";
import { Button } from "./Button";

export function LoadingSkeleton({ label = "Loading workspace details..." }: { label?: string }) {
  return (
    <div className="space-y-4 rounded-xl border border-[#E4E7EC] bg-white p-6" aria-busy="true" aria-label={label}>
      <div className="text-xs font-medium text-[#475569]">{label}</div>
      <div className="h-5 w-1/3 animate-pulse rounded bg-[#F2F4F3]" />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="h-20 animate-pulse rounded-lg bg-[#F2F4F3]" />
        <div className="h-20 animate-pulse rounded-lg bg-[#F2F4F3]" />
        <div className="h-20 animate-pulse rounded-lg bg-[#F2F4F3]" />
      </div>
    </div>
  );
}

export function EmptyState({
  title,
  description,
  actionLabel,
  onAction,
}: {
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="rounded-xl border border-[#E4E7EC] bg-white p-8 text-center">
      <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-[#EAF4F2] text-[#0B5B53]">
        <Inbox className="h-5 w-5" aria-hidden="true" />
      </div>
      <h3 className="mt-3 text-base font-semibold text-[#0E1B2A]">{title}</h3>
      <p className="mx-auto mt-1 max-w-md text-sm text-[#475569]">{description}</p>
      {actionLabel && onAction && (
        <div className="mt-4">
          <Button variant="secondary" onClick={onAction}>
            {actionLabel}
          </Button>
        </div>
      )}
    </div>
  );
}

export function ErrorState({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="flex flex-col gap-3 rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-4 sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="flex items-start gap-2.5 text-sm text-[#991B1B]">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <span>{message}</span>
      </div>
      {onRetry && (
        <Button variant="secondary" size="sm" onClick={onRetry}>
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          Try again
        </Button>
      )}
    </div>
  );
}

export function NoPermissionState({
  roleLabel,
  explanation,
  actionLabel,
  onAction,
}: {
  roleLabel: string;
  explanation: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="rounded-xl border border-[#E4E7EC] bg-white p-8 text-center">
      <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-[#F2F4F3] text-[#475569]">
        <Lock className="h-5 w-5" aria-hidden="true" />
      </div>
      <h3 className="mt-3 text-base font-semibold text-[#0E1B2A]">Restricted for {roleLabel}</h3>
      <p className="mx-auto mt-1 max-w-md text-sm text-[#475569]">{explanation}</p>
      {actionLabel && onAction && (
        <div className="mt-4">
          <Button variant="primary" onClick={onAction}>
            {actionLabel}
          </Button>
        </div>
      )}
    </div>
  );
}

export function ConsentBlockedBanner({ reason }: { reason: string }) {
  return (
    <div className="flex items-start gap-2.5 rounded-lg border border-[#F5D08A] bg-[#FEF6E7] p-3 text-xs text-[#92400E]">
      <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <div>
        <div className="font-semibold">Direct outreach paused (missing contact permission)</div>
        <p className="mt-0.5">{reason}</p>
      </div>
    </div>
  );
}
