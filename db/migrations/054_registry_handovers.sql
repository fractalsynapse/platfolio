CREATE TABLE registry_handovers (
  id uuid PRIMARY KEY REFERENCES workspace_reviews(id) ON DELETE CASCADE,
  documents_digest text NOT NULL CHECK (documents_digest ~ '^sha256:[a-f0-9]{64}$'),
  documents jsonb NOT NULL CHECK (jsonb_typeof(documents) = 'array' AND octet_length(documents::text) <= 4194304),
  created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  destination_checks jsonb,
  destination_verified_at timestamptz,
  CONSTRAINT registry_handover_verification_complete
    CHECK ((destination_checks IS NULL) = (destination_verified_at IS NULL))
);
