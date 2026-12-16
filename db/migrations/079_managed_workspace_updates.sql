ALTER TABLE workspace_reviews ADD COLUMN approved_at timestamptz;
ALTER TABLE workspace_reviews ADD COLUMN managed_update_submission jsonb;
CREATE TABLE managed_update_read_proofs (
  installation_id uuid NOT NULL REFERENCES installation_journals(id) ON DELETE CASCADE,
  nonce uuid NOT NULL,
  expires_at timestamptz NOT NULL,
  PRIMARY KEY (installation_id, nonce)
);
CREATE INDEX managed_update_read_proof_expiry ON managed_update_read_proofs (expires_at);
CREATE TABLE managed_update_retries (
  review_id uuid NOT NULL REFERENCES workspace_reviews(id) ON DELETE CASCADE,
  request_digest text NOT NULL,
  PRIMARY KEY (review_id, request_digest)
);
