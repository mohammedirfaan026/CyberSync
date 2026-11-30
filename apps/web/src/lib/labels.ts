import { ChipTone } from "@/components/ui/StatusChip";
import { LeadItem } from "./types";

export const SOURCE_LABELS: Record<string, string> = {
  conference: "Medical conference",
  website: "Website inquiry",
  field_rep: "Field representative",
  webinar: "Scientific webinar",
  distributor_portal: "Distributor portal",
  crm_import: "Spreadsheet or CRM import",
};

export const SEGMENT_LABELS: Record<string, string> = {
  hospital: "Hospital",
  laboratory: "Diagnostic laboratory",
  distributor: "Medical distributor",
  hcp: "Healthcare professional (Doctor)",
  clinic: "Specialty clinic",
  research: "Clinical research center",
};

export const TERRITORY_LABELS: Record<string, string> = {
  "BLR-CENTRAL": "Bengaluru Central",
  "BLR-SOUTH": "Bengaluru South",
  "KA-SOUTH": "Mysuru and South Karnataka",
  "MH-WEST": "Pune and Western Region",
  "TS-HYD": "Hyderabad and Telangana",
};

export const INTENT_LABELS: Record<string, string> = {
  quotation_request: "Price quote request",
  demo_request: "Product demonstration request",
  product_inquiry: "Product information inquiry",
  scientific_inquiry: "Clinical or scientific question",
  general_contact: "General inquiry",
};

export const URGENCY_LABELS: Record<string, string> = {
  immediate: "Immediate need",
  this_quarter: "Planned this quarter",
  exploratory: "Early exploration",
};

export const LEAD_STATUS_LABELS: Record<string, { label: string; tone: ChipTone }> = {
  received: { label: "New intake", tone: "muted" },
  review: { label: "Needs review", tone: "warn" },
  ready: { label: "Ready for approval", tone: "teal" },
  qualified: { label: "Approved for sales", tone: "ok" },
  nurture: { label: "Keep in touch", tone: "muted" },
  disqualified: { label: "Not a fit", tone: "risk" },
  duplicate: { label: "Merged repeat inquiry", tone: "muted" },
};

export const STAGE_LABELS: Record<string, string> = {
  qualified: "Ready for outreach",
  contacted: "Initial conversation",
  evaluation: "Product evaluation",
  proposal: "Proposal & quote",
  won: "Closed (Won)",
  lost: "Closed (Lost)",
};

export const SLA_LABELS: Record<string, { label: string; tone: ChipTone }> = {
  on_track: { label: "On schedule", tone: "ok" },
  due: { label: "Follow-up due today", tone: "warn" },
  overdue: { label: "Overdue follow-up", tone: "risk" },
  escalated: { label: "Needs manager attention", tone: "risk" },
  closed: { label: "Completed", tone: "muted" },
};

export const ROLE_LABELS: Record<string, string> = {
  manager: "Sales Manager",
  operations: "Commercial Operations",
  rep: "Field Representative",
  leadership: "Executive Leadership",
  admin: "Workspace Admin",
};

export const CHANNEL_LABELS: Record<string, string> = {
  phone: "Phone call",
  email: "Email",
  internal_task: "Internal verification task",
};

export function formatCurrency(amount: number | null | undefined, currency = "INR"): string {
  if (amount === null || amount === undefined || Number.isNaN(amount)) return "Estimate not provided";
  if (currency === "INR") {
    if (amount >= 10000000) return `Rs. ${(amount / 10000000).toFixed(2)} Cr`;
    if (amount >= 100000) return `Rs. ${(amount / 100000).toFixed(1)} L`;
    return `Rs. ${Math.round(amount).toLocaleString("en-IN")}`;
  }
  return `${currency} ${Math.round(amount).toLocaleString("en-US")}`;
}

export function recordTimestamp(iso: string): number {
  return Date.parse(/(?:Z|[+-]\d\d:\d\d)$/i.test(iso) ? iso : `${iso}Z`);
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "Not scheduled";
  const d = new Date(recordTimestamp(iso));
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return "No due date";
  const d = new Date(recordTimestamp(iso));
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function humanizeLabel(map: Record<string, string>, key: string | null | undefined, fallback = "Not specified"): string {
  if (!key) return fallback;
  return map[key] || key.replace(/_/g, " ");
}

export function formatKey(key: string | null | undefined, fallback = "Not specified"): string {
  if (!key) return fallback;
  const clean = key.replace(/_/g, " ");
  return clean.charAt(0).toUpperCase() + clean.slice(1);
}

export function buildCounterfactualInsight(lead: {
  priority_score: number | null;
  confidence_score?: number | null;
  product?: string | null;
  territory?: string | null;
  estimated_value?: number | null;
  department?: string | null;
}): string {
  const score = lead.priority_score ?? 0;
  if (!lead.product) {
    return "Confirming the specific product interest could add up to 20 points and move this inquiry into High Priority.";
  }
  if (!lead.territory) {
    return "Adding the region or city confirms local team coverage and adds 10 points to priority.";
  }
  if (!lead.estimated_value) {
    return "Recording an estimated order value could lift priority by up to 15 points and unlock deal sizing.";
  }
  if (!lead.department) {
    return "Confirming the hospital department helps route this inquiry cleanly without colliding with other units.";
  }
  if (score >= 75) {
    return "This inquiry already meets High Priority criteria based on strong buyer intent, product match, and active coverage.";
  }
  return "Logging a discovery conversation or confirming an immediate timeline would raise this inquiry into High Priority.";
}

export function buildWhyThisMatters(lead: LeadItem): string {
  const intent = humanizeLabel(INTENT_LABELS, lead.intent, "an inquiry").toLowerCase();
  const seg = humanizeLabel(SEGMENT_LABELS, lead.segment, "healthcare account").toLowerCase();
  const prod = lead.product || "an unspecified solution";
  const band = lead.priority_band === "high" ? "high priority" : lead.priority_band === "medium" ? "moderate priority" : "early-stage";
  return `This ${seg} submitted a ${intent} for ${prod}. Based on buyer intent, product match, and team coverage, it is rated ${band} (${lead.priority_score ?? 0} of 100).`;
}
