CREATE TABLE public_inquiry_receipts (
    token_digest VARCHAR(64) PRIMARY KEY,
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    lead_id UUID NOT NULL,
    submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    FOREIGN KEY (tenant_id, lead_id) REFERENCES leads(tenant_id, id) ON DELETE CASCADE
);

CREATE INDEX idx_public_inquiry_receipt_lead ON public_inquiry_receipts (tenant_id, lead_id);

ALTER TABLE public_inquiry_receipts ENABLE ROW LEVEL SECURITY;
CREATE POLICY public_inquiry_receipt_tenant ON public_inquiry_receipts
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);
