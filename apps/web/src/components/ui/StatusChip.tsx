"use client";

import React from "react";
import { AlertCircle, AlertTriangle, CheckCircle2, Clock, Info } from "lucide-react";

export type ChipTone = "teal" | "warn" | "risk" | "ok" | "muted";

const TONE_MAP: Record<ChipTone, { classes: string; Icon: React.ComponentType<{ className?: string }> }> = {
  teal: {
    classes: "bg-[#EAF4F2] text-[#0B5B53] border-[#BFE3DC]",
    Icon: Info,
  },
  warn: {
    classes: "bg-[#FEF6E7] text-[#92400E] border-[#F5D08A]",
    Icon: Clock,
  },
  risk: {
    classes: "bg-[#FEF2F2] text-[#991B1B] border-[#FECACA]",
    Icon: AlertTriangle,
  },
  ok: {
    classes: "bg-[#ECFDF5] text-[#065F46] border-[#A7F3D0]",
    Icon: CheckCircle2,
  },
  muted: {
    classes: "bg-[#F2F4F3] text-[#475569] border-[#E4E7EC]",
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
