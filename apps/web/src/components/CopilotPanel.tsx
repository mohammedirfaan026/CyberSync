"use client";

import React, { useState } from "react";
import { CheckCircle2, FileText, MessageSquareText, PhoneCall, ShieldAlert, Sparkles } from "lucide-react";
import { apiFetch, ApiClientError } from "@/lib/api";
import { CHANNEL_LABELS, humanizeLabel, INTENT_LABELS, SEGMENT_LABELS } from "@/lib/labels";
import { AssistantRecommendation, OpportunityItem } from "@/lib/types";
import { Button } from "./ui/Button";
import { StatusChip } from "./ui/StatusChip";
import { ConsentBlockedBanner, ErrorState } from "./ui/StateViews";

export type CopilotPromptKey =
  | "summary"
  | "next_action"
  | "call_prep"
  | "internal_task"
  | "explain_priority";

interface Props {
  token: string;
  opportunity: OpportunityItem;
  canAcceptTask: boolean;
  onTaskAccepted?: () => void;
  compact?: boolean;
}

const PROMPT_OPTIONS: Array<{ key: CopilotPromptKey; label: string; apiIntent: "summary" | "next_action" }> = [
  { key: "summary", label: "Summarize this opportunity", apiIntent: "summary" },
  { key: "next_action", label: "What should I do next?", apiIntent: "next_action" },
  { key: "call_prep", label: "Prepare me for a call", apiIntent: "summary" },
  { key: "internal_task", label: "Draft an internal follow-up task", apiIntent: "next_action" },
  { key: "explain_priority", label: "Explain why this lead is high priority", apiIntent: "summary" },
];

export function CopilotPanel({ token, opportunity, canAcceptTask, onTaskAccepted, compact = false }: Props) {
  const [activePrompt, setActivePrompt] = useState<CopilotPromptKey | null>(null);
  const [rec, setRec] = useState<AssistantRecommendation | null>(
    opportunity.recommendations?.[0] || null
  );
  const [loading, setLoading] = useState(false);
  const [acceptBusy, setAcceptBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [acceptedMsg, setAcceptedMsg] = useState<string | null>(null);

  const runPrompt = async (opt: (typeof PROMPT_OPTIONS)[number]) => {
    setActivePrompt(opt.key);
    setLoading(true);
    setError(null);
    setAcceptedMsg(null);
    try {
      const res = await apiFetch<AssistantRecommendation>("/v1/assistant/recommendations", {
        method: "POST",
        token,
        body: { opportunity_id: opportunity.id, intent: opt.apiIntent },
      });
      setRec(res);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "The AI assistant could not reach the record service right now. Try again or review the verified record overview."
      );
    } finally {
      setLoading(false);
    }
  };

  const handleAccept = async () => {
    if (!rec) return;
    setAcceptBusy(true);
    setError(null);
    try {
      await apiFetch(`/v1/recommendations/${rec.id}/accept`, {
        method: "POST",
        token,
        body: { expected_version: rec.version },
      });
      setRec({ ...rec, status: "accepted" });
      setAcceptedMsg("Follow-up task added to your activity timeline.");
      onTaskAccepted?.();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not save follow-up task.");
    } finally {
      setAcceptBusy(false);
    }
  };

  // Frame specific helpful guidance safely from the grounded recommendation + authorized record facts
  const buildContextualAnswer = () => {
    if (!rec) return null;
    if (activePrompt === "call_prep") {
      return {
        headline: `Call briefing for ${opportunity.organization_name}`,
        body: `${rec.summary_text} Focus your conversation on ${opportunity.product} technical fit for the ${
          opportunity.department || opportunity.therapy_area
        } team. Confirm timeline and procurement steps before sharing pricing.`,
      };
    }
    if (activePrompt === "explain_priority") {
      const seg = humanizeLabel(SEGMENT_LABELS, opportunity.segment);
      return {
        headline: `Priority score: ${opportunity.priority_score} of 100`,
        body: `This ${seg.toLowerCase()} inquiry for ${opportunity.product} in ${
          opportunity.territory
        } combines clear commercial intent with available specialist coverage. ${rec.rationale}`,
      };
    }
    if (activePrompt === "internal_task") {
      return {
        headline: "Internal follow-up task ready",
        body: `Task: ${rec.rationale} (Safe internal action, no automated message is sent externally.)`,
      };
    }
    return {
      headline: activePrompt === "summary" ? "Opportunity summary" : "Recommended next action",
      body: `${rec.summary_text} ${rec.rationale}`,
    };
  };

  const formatted = buildContextualAnswer();
  const isFallbackMode = rec?.generation_status?.includes("fallback");

  return (
    <div className="rounded-xl border border-[#E4E7EC] bg-white p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[#EAF4F2] text-[#0B5B53]">
              <Sparkles className="h-4 w-4" aria-hidden="true" />
            </span>
            <h3 className="font-display text-base font-semibold text-[#0E1B2A]">Sales Copilot</h3>
          </div>
          <p className="mt-1 text-xs text-[#475569]">
            Grounded strictly in authorized records and contact permissions. Never makes unapproved medical or promotional claims.
          </p>
        </div>
        {rec && (
          <StatusChip
            label={isFallbackMode ? "Rule-checked response" : "Verified AI response"}
            tone="teal"
          />
        )}
      </div>

      {/* Contextual Action Buttons */}
      <div className={`flex flex-wrap gap-2 ${compact ? "" : "pt-1"}`}>
        {PROMPT_OPTIONS.map((opt) => (
          <Button
            key={opt.key}
            size="sm"
            variant={activePrompt === opt.key ? "primary" : "secondary"}
            disabled={loading}
            onClick={() => runPrompt(opt)}
          >
            {opt.label}
          </Button>
        ))}
      </div>

      {error && (
        <ErrorState
          message={error}
          onRetry={() => {
            const match = PROMPT_OPTIONS.find((p) => p.key === activePrompt) || PROMPT_OPTIONS[0];
            runPrompt(match);
          }}
        />
      )}

      {loading && (
        <div className="rounded-lg border border-[#E4E7EC] bg-[#FAF9F6] p-4 text-xs text-[#475569]" aria-busy="true">
          Reviewing authorized hospital notes, stage history, and contact consent...
        </div>
      )}

      {!loading && rec && formatted && (
        <div className="rounded-xl border border-[#E4E7EC] bg-[#FAF9F6] p-4 space-y-3 animate-panel-enter">
          {(rec.channel === "internal_task" || rec.consent_ok === false) && (
            <ConsentBlockedBanner reason="Email and phone outreach are disabled until verified contact permission is recorded. Only an internal team task is permitted." />
          )}

          <div className="space-y-1">
            <div className="text-xs font-semibold text-[#0B5B53]">{formatted.headline}</div>
            <p className="text-sm leading-relaxed text-[#0E1B2A]">{formatted.body}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <StatusChip
              label={`Allowed channel: ${humanizeLabel(CHANNEL_LABELS, rec.channel)}`}
              tone={rec.channel === "internal_task" ? "warn" : "ok"}
            />
            <span className="text-[#475569]">
              Stage: {humanizeLabel(INTENT_LABELS, opportunity.stage, opportunity.stage)}
            </span>
          </div>

          {/* Based on / Sources Section */}
          <div className="border-t border-[#E4E7EC] pt-3 space-y-1.5">
            <div className="text-[11px] font-semibold text-[#475569]">Based on these verified sources</div>
            {rec.evidence_refs && rec.evidence_refs.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {rec.evidence_refs.map((ev) => (
                  <span
                    key={ev.evidence_id}
                    className="inline-flex items-center gap-1 rounded-md border border-[#E4E7EC] bg-white px-2.5 py-1 text-[11px] text-[#0E1B2A]"
                  >
                    <FileText className="h-3 w-3 text-[#0D7A6F]" aria-hidden="true" />
                    <span>
                      {ev.field.replace(/_/g, " ")}: {ev.value} ({ev.span})
                    </span>
                  </span>
                ))}
              </div>
            ) : (
              <p className="text-xs text-[#475569]">
                Authorized opportunity record ({opportunity.organization_name} · {opportunity.department || opportunity.therapy_area}).
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E4E7EC] pt-3">
            {acceptedMsg || rec.status === "accepted" ? (
              <div className="inline-flex items-center gap-1.5 text-xs font-medium text-[#065F46]">
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                <span>{acceptedMsg || "Saved as a follow-up task on this opportunity."}</span>
              </div>
            ) : canAcceptTask ? (
              <Button size="sm" variant="subtle" loading={acceptBusy} onClick={handleAccept}>
                {rec.channel === "phone" ? (
                  <PhoneCall className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <MessageSquareText className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                Save as follow-up task
              </Button>
            ) : (
              <span className="text-xs text-[#475569]">View-only access for your current role.</span>
            )}
          </div>
        </div>
      )}

      {!loading && !rec && !error && (
        <div className="rounded-lg border border-dashed border-[#CBD5E1] bg-[#FAF9F6] p-4 text-xs text-[#475569]">
          Choose any question above to get a fact-checked briefing, call preparation note, or consent-safe next step.
        </div>
      )}
    </div>
  );
}
