"use client";

import React from "react";

type Tone = "teal" | "warn" | "urgent" | "ok" | "muted";

const TONE_CLASSES: Record<Tone, string> = {
  teal: "bg-[#F0FDFA] text-[#115E59] border-[#99F6E4]",
  warn: "bg-[#FFFBEB] text-[#92400E] border-[#FDE68A]",
  urgent: "bg-[#FFF1F2] text-[#9F1239] border-[#FECDD3]",
  ok: "bg-[#ECFDF5] text-[#065F46] border-[#A7F3D0]",
  muted: "bg-[#F1F5F9] text-[#334155] border-[#CBD5E1]",
};

export function StatusPill({ label, tone = "muted" }: { label: string; tone?: Tone }) {
  return (
    <span
      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium whitespace-nowrap ${TONE_CLASSES[tone]}`}
    >
      {label}
    </span>
  );
}
