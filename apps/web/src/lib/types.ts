export interface DemoProfile {
  membership_id: string;
  full_name: string;
  email: string;
  role: "rep" | "operations" | "manager" | "leadership" | "admin";
  tenant_id: string;
  tenant_name: string;
  skills: string[];
  territory_set: string[];
  availability: string;
  capacity: number;
}

export interface UserSession {
  membership_id: string;
  full_name: string;
  email: string;
  role: "rep" | "operations" | "manager" | "leadership" | "admin";
  tenant_id: string;
  tenant_name: string;
  is_demo: boolean;
  business_time: string;
  policy_version: number;
  policy?: TenantPolicy;
}

export interface TenantPolicy {
  segment_weights: Record<string, Record<string, number>>;
  confidence_field_weights: Record<string, number>;
  thresholds: {
    high_priority: number;
    medium_priority: number;
    auto_qualify_priority: number;
    auto_qualify_confidence: number;
  };
  routing: {
    auto_commit_single_candidate: boolean;
    sla_due_hours: number;
    sla_escalation_hours: number;
  };
}

export interface ScoreContribution {
  key: string;
  label: string;
  weight: number;
  feature_value: number;
  points: number;
  status: string;
  source: string;
}

export interface ConfidenceBreakdownItem {
  field: string;
  weight: number;
  state: string;
  quality_multiplier: number;
  earned: number;
}

export interface CandidateMatch {
  organization_id: string;
  canonical_name: string;
  city: string;
  territory: string;
  org_type: string;
  similarity: number;
  domain_match: boolean;
  reason: string;
}

export interface LeadEvidenceItem {
  id: string;
  field_name: string;
  observed_text: string;
  page_row_span: string | null;
  normalized_value: string | null;
  extraction_method: string;
  verification_state: string;
  confidence_weight: number;
  version: number;
  created_by: string | null;
  reason: string | null;
}

export interface LeadItem {
  id: string;
  source: string;
  external_id: string | null;
  origin_time: string;
  organization_id: string | null;
  organization_name: string | null;
  raw_organization_name: string | null;
  contact_id: string | null;
  contact_name: string | null;
  city: string | null;
  department: string | null;
  specialty: string | null;
  product: string | null;
  therapy_area: string | null;
  segment: string | null;
  territory: string | null;
  intent: string | null;
  urgency: string | null;
  estimated_value: number | null;
  currency: string;
  notes: string | null;
  status: string;
  canonical_lead_id: string | null;
  priority_score: number | null;
  priority_band: string | null;
  confidence_score: number | null;
  score_breakdown: {
    score: number;
    band: string;
    contributions: ScoreContribution[];
    missing_factors: string[];
    excluded_signals: string[];
  } | null;
  confidence_breakdown: {
    score: number;
    gaps: string[];
    breakdown: ConfidenceBreakdownItem[];
  } | null;
  candidate_matches: CandidateMatch[];
  opportunity_id: string | null;
  assigned_representative?: string | null;
  version: number;
  created_at: string;
  updated_at: string;
  evidence?: LeadEvidenceItem[];
  raw_source_preview?: string | null;
  identity_check?: {
    matched_contact_id: string | null;
    matched_contact_name: string | null;
    organization_candidates: CandidateMatch[];
    duplicate_lead_candidates: Array<{
      lead_id: string;
      source: string;
      external_id: string | null;
      department: string | null;
      product: string | null;
      status: string;
      reason: string;
      auto_link_recommended: boolean;
    }>;
    existing_open_opportunities: Array<{
      opportunity_id: string;
      department: string | null;
      product: string;
      stage: string;
      same_department: boolean;
    }>;
  };
}

export interface PredictionInfo {
  available: boolean;
  probability: number | null;
  horizon_days: number;
  predicted_at: string;
  model_version: string | null;
  synthetic_label: string;
  reason?: string;
}

export interface OpportunityItem {
  id: string;
  originating_lead_id: string;
  lead_source: string | null;
  organization_id: string | null;
  organization_name: string;
  city: string | null;
  contact_id: string | null;
  contact_name: string | null;
  contact_consent: Record<string, unknown>;
  department: string | null;
  product: string;
  therapy_area: string;
  segment: string;
  territory: string;
  stage: string;
  close_reason: string | null;
  closure_evidence?: { kind: string; reference: string } | null;
  amount: number | null;
  currency: string;
  priority_score: number;
  opened_at: string;
  closed_at: string | null;
  last_engaged_at: string | null;
  followup_due_at: string | null;
  due_version: number;
  sla_status: string;
  prediction: PredictionInfo | null;
  owner: {
    assignment_id: string;
    rep_membership_id: string;
    rep_name: string;
    match_score: number;
    decision_mode: string;
    started_at: string;
  } | null;
  reassignment_reason?: string | null;
  previous_owner?: {
    membership_id: string;
    full_name: string;
    ended_at: string | null;
  } | null;
  version: number;
  timeline?: Array<{
    id: string;
    kind: string;
    is_completed_interaction: boolean;
    occurred_at: string;
    note: string;
    next_due_at: string | null;
  }>;
  recommendations?: AssistantRecommendation[];
  evidence?: LeadEvidenceItem[];
  other_department_opportunities?: Array<{
    id: string;
    department: string | null;
    product: string;
    stage: string;
  }>;
}

export interface AssistantRecommendation {
  id: string;
  opportunity_id: string;
  intent: string;
  summary_text: string;
  action_type: string;
  channel: string;
  consent_ok?: boolean;
  allowed_channels?: string[];
  rationale: string;
  evidence_refs: Array<{
    evidence_id: string;
    field: string;
    value: string;
    span: string;
  }>;
  suggested_due_at: string | null;
  model_version: string;
  generation_status: string;
  status: string;
  version: number;
}

export interface NotificationItem {
  id: string;
  event_key: string;
  opportunity_id: string | null;
  lead_id: string | null;
  type: string;
  title: string;
  message: string;
  due_at: string | null;
  due_version: number | null;
  severity: string;
  created_at: string;
  read_at: string | null;
}

export interface TeamRep {
  membership_id: string;
  full_name: string;
  email: string;
  territory_set: string[];
  skills: string[];
  segments: string[];
  availability: string;
  capacity: number;
  active_assignments: number;
  free_slots: number;
}

export interface RoutingPlanResult {
  method: string;
  allocations: Array<{
    opportunity_id: string;
    rep_membership_id: string;
    rep_name: string;
    match_score: number;
    priority_score: number;
    breakdown: Array<{ factor: string; points: number; max: number }>;
    backup_coverage?: boolean;
  }>;
  unassigned: Array<{
    opportunity_id: string;
    reason: string;
    details: string[];
  }>;
  workloads: Array<{
    rep_membership_id: string;
    rep_name: string;
    territory_set: string[];
    skills: string[];
    availability: string;
    capacity: number;
    active_before: number;
    added: number;
    active_after: number;
    utilization_after_pct: number;
  }>;
  metrics: {
    assigned_count: number;
    unassigned_count: number;
    total_leads: number;
    total_covered_priority: number;
    mean_match_score: number;
    max_utilization_pct: number;
    constraint_violations: number;
  };
}

export interface RoutingPreviewResponse {
  run_id: string;
  version: number;
  status: string;
  solver_status: string;
  expires_at: string;
  candidates: Record<
    string,
    Array<{
      rep_membership_id: string;
      rep_name: string;
      eligible: boolean;
      match_score: number;
      exclusions: string[];
      breakdown: Array<{ factor: string; points: number; max: number }>;
      backup_coverage?: boolean;
      active_before: number;
      capacity: number;
    }>
  >;
  greedy: RoutingPlanResult;
  optimized: RoutingPlanResult;
  comparison: {
    assigned_count_diff: number;
    covered_priority_diff: number;
    mean_match_diff: number;
    max_utilization_diff: number;
    solver_engine: string;
    allow_adjacent_territory?: boolean;
  };
}

export interface RepAvailabilityUpdateResponse {
  membership_id: string;
  full_name: string;
  previous_availability: string;
  availability: "available" | "unavailable";
  requeued_count: number;
  requeued_opportunity_ids: string[];
}

export interface RoutingCommitResponse {
  run_id: string;
  status: string;
  idempotent_replay: boolean;
  committed_assignments: Array<{
    assignment_id?: string;
    opportunity_id: string;
    rep_membership_id: string;
    rep_name?: string;
    due_at?: string;
    priority_score?: number;
    backup_coverage?: boolean;
  }>;
  exceptions: Array<{ opportunity_id: string; reason: string; details?: string[] }>;
  notification_ids: string[];
}

export interface AnalyticsOverview {
  as_of: string;
  dashboard: {
    acquisition: Array<{ date: string; count: number }>;
    status_counts: Record<string, number>;
    opportunities_from_leads: number;
    won_from_leads: number;
    new_leads: number;
  };
  funnel: {
    raw_submissions: number;
    repeat_duplicates: number;
    canonical_leads: number;
    review_count: number;
    ready_count: number;
    nurture_count: number;
    qualified_count: number;
    lead_to_opportunity_rate: number | null;
  };
  pipeline_health: {
    open_opportunities: number;
    uncovered_opportunities: number;
    stalled_opportunities: number;
    due_soon_opportunities: number;
    won_count: number;
    lost_count: number;
    closed_win_rate: number | null;
    mean_assignment_hours: number | null;
    assigned_cases_sample: number;
    mean_lead_to_opp_hours: number | null;
  };
  estimated_pipeline_by_currency: Array<{
    currency: string;
    illustrative_expected_value: number;
    total_nominal_amount: number;
    included_count: number;
    excluded_missing_amount_or_pred: number;
    label: string;
  }>;
  source_breakdown: Array<{ source: string; canonical_leads: number; qualified: number; rate: number | null }>;
  territory_breakdown: Array<{
    territory: string;
    opportunities: number;
    open: number;
    stalled: number;
    won: number;
    lost: number;
  }>;
  rep_workloads: Array<{
    rep_membership_id: string;
    full_name: string;
    territory_set: string[];
    skills: string[];
    availability: string;
    active_assignments: number;
    capacity: number;
    workload_pct: number;
    stalled_count: number;
    won_count: number;
  }>;
  drilldowns: {
    stalled: Array<Record<string, unknown>>;
    uncovered: Array<Record<string, unknown>>;
    open: Array<Record<string, unknown>>;
  };
  ml_evaluation: {
    model_version: string;
    training_label: string;
    split_summary: {
      total_generated: number;
      excluded_immature_lt_60d: number;
      train_samples: number;
      validation_samples: number;
      test_samples: number;
      test_organizations: number;
    };
    held_out_test: {
      model: { prevalence: number; brier_score: number; average_precision: number; roc_auc: number | null };
      baseline_training_prevalence: { prevalence: number; brier_score: number; average_precision: number; roc_auc: number | null };
      brier_improvement: number;
      ap_lift: number;
    };
    calibration_bins: Array<{ bin: number; predicted_mean: number; observed_rate: number; count: number }>;
    quality_assessment: string;
  } | null;
}
