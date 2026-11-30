ALTER TABLE leads
    ADD COLUMN IF NOT EXISTS raw_organization_name TEXT,
    ADD COLUMN IF NOT EXISTS raw_contact_name TEXT,
    ADD COLUMN IF NOT EXISTS raw_email TEXT,
    ADD COLUMN IF NOT EXISTS raw_phone TEXT,
    ADD COLUMN IF NOT EXISTS raw_city TEXT,
    ADD COLUMN IF NOT EXISTS specialty TEXT,
    ADD COLUMN IF NOT EXISTS candidate_matches_json JSONB;

ALTER TABLE lead_evidence ALTER COLUMN created_by TYPE TEXT USING created_by::text;

ALTER TABLE activities DROP CONSTRAINT IF EXISTS activities_kind_check;
ALTER TABLE activities ADD CONSTRAINT activities_kind_check
    CHECK (kind IN ('stage_change', 'call', 'meeting', 'email', 'note', 'task', 'due', 'overdue', 'escalation', 'assignment'));

CREATE INDEX IF NOT EXISTS idx_jobs_tenant_claim ON jobs (tenant_id, status, created_at, id);
CREATE INDEX IF NOT EXISTS idx_opportunity_stage_history ON activities (tenant_id, opportunity_id, occurred_at);
