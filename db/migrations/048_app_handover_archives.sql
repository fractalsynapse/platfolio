CREATE TABLE app_handover_archives (
  id uuid PRIMARY KEY REFERENCES workspace_reviews(id) ON DELETE CASCADE,
  archive_digest text NOT NULL CHECK (archive_digest ~ '^sha256:[a-f0-9]{64}$'),
  archive bytea NOT NULL CHECK (octet_length(archive) BETWEEN 1 AND 4194304),
  created_at timestamptz NOT NULL DEFAULT statement_timestamp()
);
