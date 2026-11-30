"use client";

import React from "react";
import { AlertCircle, AlertTriangle, CheckCircle2, Clock, Info } from "lucide-react";

export type ChipTone = "teal" | "warn" | "risk" | "ok" | "muted";

const TONE_MAP: Record<ChipTone, { classes: string; Icon: React.ComponentType<{ className?: string }> }> = {
  teal: {
    classes: "bg-[#EEF2FF] text-[#4338CA] border-[#C7D2FE]",
    Icon: Info,
  },
  warn: {
    classes: "bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]",
    Icon: Clock,
  },
  risk: {
    classes: "bg-[#FEF2F2] text-[#DC2626] border-[#FECACA]",
    Icon: AlertTriangle,
  },
  ok: {
    classes: "bg-[#ECFDF5] text-[#059669] border-[#A7F3D0]",
    Icon: CheckCircle2,
  },
  muted: {
    classes: "bg-[#F1F5F9] text-[#64748B] border-[#E2E8F0]",
    Icon: AlertCircle,
  },
};

export function StatusChip({
  label,
  tone = "muted",
  hideIcon = false,
}: {
  label: string;
  tone?: ChipTone;
  hideIcon?: boolean;
}) {
  const { classes, Icon } = TONE_MAP[tone];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ${classes}`}
    >
      {!hideIcon && <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
      <span>{label}</span>
    </span>
  );
}
