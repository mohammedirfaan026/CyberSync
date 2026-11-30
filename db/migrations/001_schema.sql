-- PharmaLead AI / PostgreSQL + Supabase RLS Schema Migration
-- Matches architecture entity specification (UUID keys, composite tenant FKs,
-- one active owner partial unique index, idempotent alert index).

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE TABLE IF NOT EXISTS tenants (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    is_demo BOOLEAN NOT NULL DEFAULT FALSE,
    policy_json JSONB NOT NULL,
    policy_version INTEGER NOT NULL DEFAULT 1 CHECK (policy_version >= 1),
    demo_clock_offset_hours DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public_form_keys (
    form_key TEXT PRIMARY KEY,
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    channel_label TEXT NOT NULL,
    active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS memberships (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    auth_user_id TEXT NOT NULL,
    email TEXT NOT NULL,
    full_name TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('rep', 'operations', 'manager', 'leadership', 'admin')),
    manager_id UUID NULL,
    territory_set JSONB NOT NULL DEFAULT '[]'::jsonb,
    skills JSONB NOT NULL DEFAULT '[]'::jsonb,
    segments JSONB NOT NULL DEFAULT '[]'::jsonb,
    availability TEXT NOT NULL DEFAULT 'available' CHECK (availability IN ('available', 'unavailable')),
    capacity INTEGER NOT NULL DEFAULT 3 CHECK (capacity >= 0),
    performance_score DOUBLE PRECISION NOT NULL DEFAULT 0.75 CHECK (performance_score >= 0 AND performance_score <= 1),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, id),
    UNIQUE (tenant_id, auth_user_id)
);

CREATE TABLE IF NOT EXISTS organizations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    canonical_name TEXT NOT NULL,
    aliases JSONB NOT NULL DEFAULT '[]'::jsonb,
    org_type TEXT NOT NULL CHECK (org_type IN ('hospital', 'clinic', 'laboratory', 'pharmacy', 'distributor', 'research')),
    city TEXT NOT NULL,
    territory TEXT NOT NULL,
    domain TEXT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, id)
);

CREATE TABLE IF NOT EXISTS contacts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    organization_id UUID NULL,
    full_name TEXT NOT NULL,
    role_title TEXT NULL,
    specialty TEXT NULL,
    email TEXT NULL,
    phone TEXT NULL,
    normalized_email TEXT NULL,
    normalized_phone TEXT NULL,
    consent_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, id),
    FOREIGN KEY (tenant_id, organization_id) REFERENCES organizations(tenant_id, id)
);

CREATE TABLE IF NOT EXISTS leads (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    source TEXT NOT NULL,
    external_id TEXT NULL,
    origin_time TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    organization_id UUID NULL,
    contact_id UUID NULL,
    department TEXT NULL,
    product TEXT NULL,
    therapy_area TEXT NULL,
    segment TEXT NULL CHECK (segment IS NULL OR segment IN ('hospital', 'clinic', 'laboratory', 'pharmacy', 'distributor', 'research', 'hcp')),
    territory TEXT NULL,
    intent TEXT NULL,
    urgency TEXT NULL,
    estimated_value DOUBLE PRECISION NULL CHECK (estimated_value IS NULL OR estimated_value >= 0),
    currency TEXT NOT NULL DEFAULT 'INR' CHECK (char_length(currency) = 3),
    notes TEXT NULL,
    status TEXT NOT NULL DEFAULT 'received' CHECK (status IN ('received', 'review', 'ready', 'qualified', 'nurture', 'disqualified', 'duplicate')),
    canonical_lead_id UUID NULL,
    priority_score DOUBLE PRECISION NULL CHECK (priority_score IS NULL OR (priority_score >= 0 AND priority_score <= 100)),
    priority_band TEXT NULL CHECK (priority_band IS NULL OR priority_band IN ('high', 'medium', 'low')),
    confidence_score DOUBLE PRECISION NULL CHECK (confidence_score IS NULL OR (confidence_score >= 0 AND confidence_score <= 100)),
    score_breakdown_json JSONB NULL,
    confidence_breakdown_json JSONB NULL,
    policy_version INTEGER NULL,
    version INTEGER NOT NULL DEFAULT 1,
    created_by_membership_id UUID NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, id),
    FOREIGN KEY (tenant_id, organization_id) REFERENCES organizations(tenant_id, id),
    FOREIGN KEY (tenant_id, contact_id) REFERENCES contacts(tenant_id, id),
    FOREIGN KEY (tenant_id, canonical_lead_id) REFERENCES leads(tenant_id, id)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_lead_source_external
    ON leads (tenant_id, source, external_id)
    WHERE external_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_leads_queue ON leads (tenant_id, status, priority_score DESC);
CREATE INDEX IF NOT EXISTS idx_contacts_norm_email ON contacts (tenant_id, normalized_email);
CREATE INDEX IF NOT EXISTS idx_contacts_norm_phone ON contacts (tenant_id, normalized_phone);

CREATE TABLE IF NOT EXISTS lead_evidence (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    lead_id UUID NOT NULL,
    source_object_ref TEXT NULL,
    row_index INTEGER NULL,
    checksum TEXT NULL,
    field_name TEXT NOT NULL,
    observed_text TEXT NOT NULL,
    page_row_span TEXT NULL,
    normalized_value TEXT NULL,
    extraction_method TEXT NOT NULL,
    confidence_weight DOUBLE PRECISION NOT NULL DEFAULT 1.0,
    verification_state TEXT NOT NULL CHECK (verification_state IN ('verified', 'extracted', 'conflicting', 'inferred', 'missing')),
    version INTEGER NOT NULL DEFAULT 1,
    created_by UUID NULL,
    reason TEXT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    FOREIGN KEY (tenant_id, lead_id) REFERENCES leads(tenant_id, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS opportunities (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    originating_lead_id UUID NOT NULL,
    organization_id UUID NULL,
    contact_id UUID NULL,
    department TEXT NULL,
    product TEXT NOT NULL,
    therapy_area TEXT NOT NULL,
    segment TEXT NOT NULL,
    territory TEXT NOT NULL,
    stage TEXT NOT NULL DEFAULT 'qualified' CHECK (stage IN ('qualified', 'contacted', 'evaluation', 'proposal', 'won', 'lost')),
    close_reason TEXT NULL,
    amount DOUBLE PRECISION NULL CHECK (amount IS NULL OR amount >= 0),
    currency TEXT NOT NULL DEFAULT 'INR' CHECK (char_length(currency) = 3),
    priority_score DOUBLE PRECISION NOT NULL DEFAULT 0,
    opened_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    closed_at TIMESTAMPTZ NULL,
    last_engaged_at TIMESTAMPTZ NULL,
    followup_due_at TIMESTAMPTZ NULL,
    due_version INTEGER NOT NULL DEFAULT 1,
    sla_status TEXT NOT NULL DEFAULT 'on_track' CHECK (sla_status IN ('on_track', 'due', 'overdue', 'escalated', 'closed')),
    prediction_json JSONB NULL,
    version INTEGER NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, id),
    UNIQUE (tenant_id, originating_lead_id),
    FOREIGN KEY (tenant_id, originating_lead_id) REFERENCES leads(tenant_id, id),
    FOREIGN KEY (tenant_id, organization_id) REFERENCES organizations(tenant_id, id),
    FOREIGN KEY (tenant_id, contact_id) REFERENCES contacts(tenant_id, id)
);

CREATE INDEX IF NOT EXISTS idx_opp_due ON opportunities (tenant_id, followup_due_at) WHERE closed_at IS NULL;

CREATE TABLE IF NOT EXISTS routing_runs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    requested_by_membership_id UUID NOT NULL,
    opportunity_ids_json JSONB NOT NULL,
    mode TEXT NOT NULL,
    snapshot_hash TEXT NOT NULL,
    candidates_json JSONB NOT NULL,
    policy_version INTEGER NOT NULL,
    solver_status TEXT NOT NULL,
    greedy_result_json JSONB NOT NULL,
    optimized_result_json JSONB NOT NULL,
    comparison_json JSONB NOT NULL,
    selected_mode TEXT NULL,
    status TEXT NOT NULL DEFAULT 'preview' CHECK (status IN ('preview', 'committed', 'expired', 'stale')),
    expires_at TIMESTAMPTZ NOT NULL,
    version INTEGER NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, id)
);

CREATE TABLE IF NOT EXISTS assignments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    opportunity_id UUID NOT NULL,
    rep_membership_id UUID NOT NULL,
    routing_run_id UUID NULL,
    started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ended_at TIMESTAMPTZ NULL,
    match_score DOUBLE PRECISION NOT NULL DEFAULT 0,
    score_breakdown_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    policy_version INTEGER NOT NULL DEFAULT 1,
    decision_mode TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    FOREIGN KEY (tenant_id, opportunity_id) REFERENCES opportunities(tenant_id, id),
    FOREIGN KEY (tenant_id, rep_membership_id) REFERENCES memberships(tenant_id, id),
    FOREIGN KEY (tenant_id, routing_run_id) REFERENCES routing_runs(tenant_id, id)
);

-- Enforce at most one active owner per opportunity
CREATE UNIQUE INDEX IF NOT EXISTS uq_active_assignment_per_opp
    ON assignments (tenant_id, opportunity_id)
    WHERE ended_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_assignments_active_rep
    ON assignments (tenant_id, rep_membership_id)
    WHERE ended_at IS NULL;

CREATE TABLE IF NOT EXISTS activities (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    opportunity_id UUID NOT NULL,
    actor_membership_id UUID NULL,
    kind TEXT NOT NULL CHECK (kind IN ('stage_change', 'call', 'meeting', 'email', 'note', 'task', 'due', 'overdue', 'escalation')),
    is_completed_interaction BOOLEAN NOT NULL DEFAULT FALSE,
    occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    note TEXT NOT NULL,
    next_due_at TIMESTAMPTZ NULL,
    metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    FOREIGN KEY (tenant_id, opportunity_id) REFERENCES opportunities(tenant_id, id)
);

CREATE TABLE IF NOT EXISTS recommendations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    opportunity_id UUID NOT NULL,
    intent TEXT NOT NULL CHECK (intent IN ('summary', 'next_action')),
    summary_text TEXT NOT NULL,
    action_type TEXT NOT NULL,
    channel TEXT NOT NULL,
    rationale TEXT NOT NULL,
    evidence_refs_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    suggested_due_at TIMESTAMPTZ NULL,
    model_version TEXT NOT NULL,
    generation_status TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'generated' CHECK (status IN ('generated', 'accepted', 'dismissed')),
    accepted_task_id UUID NULL,
    version INTEGER NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    FOREIGN KEY (tenant_id, opportunity_id) REFERENCES opportunities(tenant_id, id)
);

CREATE TABLE IF NOT EXISTS notifications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    event_key TEXT NOT NULL,
    recipient_membership_id UUID NOT NULL,
    opportunity_id UUID NULL,
    lead_id UUID NULL,
    notification_type TEXT NOT NULL,
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    due_at TIMESTAMPTZ NULL,
    due_version INTEGER NULL,
    severity TEXT NOT NULL DEFAULT 'info',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    read_at TIMESTAMPTZ NULL,
    FOREIGN KEY (tenant_id, recipient_membership_id) REFERENCES memberships(tenant_id, id),
    FOREIGN KEY (tenant_id, opportunity_id) REFERENCES opportunities(tenant_id, id)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_notification_event_recipient
    ON notifications (tenant_id, event_key, recipient_membership_id);

CREATE INDEX IF NOT EXISTS idx_notifications_unread
    ON notifications (tenant_id, recipient_membership_id, read_at);

CREATE TABLE IF NOT EXISTS audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    actor_membership_id UUID NULL,
    actor_name TEXT NOT NULL,
    action TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    revision INTEGER NULL,
    redacted_change_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    correlation_id TEXT NOT NULL,
    recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS jobs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    job_type TEXT NOT NULL,
    input_refs_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'leased', 'completed', 'failed')),
    attempts INTEGER NOT NULL DEFAULT 0,
    max_attempts INTEGER NOT NULL DEFAULT 3,
    lease_deadline TIMESTAMPTZ NULL,
    idempotency_key TEXT NULL,
    result_json JSONB NULL,
    error_text TEXT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Row Level Security Policies (bound via transaction-local app.current_tenant_id)
ALTER TABLE memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE leads ENABLE ROW LEVEL SECURITY;
ALTER TABLE lead_evidence ENABLE ROW LEVEL SECURITY;
ALTER TABLE opportunities ENABLE ROW LEVEL SECURITY;
ALTER TABLE assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE activities ENABLE ROW LEVEL SECURITY;
ALTER TABLE recommendations ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE routing_runs ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY[
        'memberships','organizations','contacts','leads','lead_evidence',
        'opportunities','assignments','activities','recommendations',
        'notifications','audit_logs','jobs','routing_runs'
    ]
    LOOP
        EXECUTE format(
            'DROP POLICY IF EXISTS tenant_isolation_%I ON %I; CREATE POLICY tenant_isolation_%I ON %I USING (tenant_id = NULLIF(current_setting(''app.current_tenant_id'', true), '''')::uuid);',
            tbl, tbl, tbl, tbl
        );
    END LOOP;
END $$;
