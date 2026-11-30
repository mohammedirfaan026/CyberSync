export const SOURCE_LABELS: Record<string, string> = {
  conference: "Medical conference",
  website: "Website inquiry",
  field_rep: "Field representative",
  webinar: "Webinar attendee",
  distributor_portal: "Distributor portal",
  crm_import: "Spreadsheet / CRM sync",
};

export const SEGMENT_LABELS: Record<string, string> = {
  hospital: "Hospital",
  laboratory: "Diagnostic Lab",
  distributor: "Distributor",
  hcp: "Doctor / HCP",
  clinic: "Clinic",
  research: "Research Center",
};

export const TERRITORY_LABELS: Record<string, string> = {
  "BLR-CENTRAL": "Bengaluru Central",
  "BLR-SOUTH": "Bengaluru South",
  "KA-SOUTH": "Mysuru & South Karnataka",
  "MH-WEST": "Pune & Western Region",
  "TS-HYD": "Hyderabad & Telangana",
};

export const INTENT_LABELS: Record<string, string> = {
  quotation_request: "Price quote request",
  demo_request: "Product demo request",
  product_inquiry: "General product inquiry",
  scientific_inquiry: "Clinical / scientific question",
  general_contact: "General inquiry",
};

export const URGENCY_LABELS: Record<string, string> = {
  immediate: "Immediate need",
  this_quarter: "This quarter",
  exploratory: "Early exploration",
};

export const LEAD_STATUS_LABELS: Record<string, { label: string; tone: "teal" | "warn" | "ok" | "muted" | "urgent" }> = {
  received: { label: "Just received", tone: "muted" },
  review: { label: "Needs quick check", tone: "warn" },
  ready: { label: "Ready to score", tone: "teal" },
  qualified: { label: "Approved for sales", tone: "ok" },
  nurture: { label: "Keep in touch", tone: "muted" },
  disqualified: { label: "Not a fit", tone: "urgent" },
  duplicate: { label: "Merged repeat", tone: "muted" },
};

export const STAGE_LABELS: Record<string, string> = {
  qualified: "Ready for outreach",
  contacted: "Initial contact made",
  evaluation: "Product evaluation",
  proposal: "Proposal & quote",
  won: "Won",
  lost: "Closed (Lost)",
};

export const SLA_LABELS: Record<string, { label: string; tone: "ok" | "warn" | "urgent" | "muted" }> = {
  on_track: { label: "On schedule", tone: "ok" },
  due: { label: "Follow-up due", tone: "warn" },
  overdue: { label: "Overdue follow-up", tone: "urgent" },
  escalated: { label: "Needs manager check", tone: "urgent" },
  closed: { label: "Closed", tone: "muted" },
};

export const ROLE_LABELS: Record<string, string> = {
  manager: "Sales Manager",
  operations: "Operations Team",
  rep: "Field Rep",
  leadership: "Executive View",
  admin: "Workspace Admin",
};

export const CHANNEL_LABELS: Record<string, string> = {
  phone: "Phone call",
  email: "Email",
  internal_task: "Internal team task",
};

export function formatCurrency(amount: number | null | undefined, currency = "INR"): string {
  if (amount === null || amount === undefined || Number.isNaN(amount)) return "Not specified";
  if (currency === "INR") {
    if (amount >= 10000000) return `Rs. ${(amount / 10000000).toFixed(2)} Cr`;
    if (amount >= 100000) return `Rs. ${(amount / 100000).toFixed(1)} L`;
    return `Rs. ${Math.round(amount).toLocaleString("en-IN")}`;
  }
  return `${currency} ${Math.round(amount).toLocaleString("en-US")}`;
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "Not scheduled";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function humanizeLabel(map: Record<string, string>, key: string | null | undefined, fallback = "Unknown"): string {
  if (!key) return fallback;
  return map[key] || key.replace(/_/g, " ");
}
