CREATE TABLE web_session_records (
  id_hash text PRIMARY KEY CHECK (id_hash ~ '^[0-9a-f]{64}$'),
  kind text NOT NULL CHECK (kind IN ('authorization', 'session')),
  expires_at timestamptz NOT NULL,
  sealed bytea NOT NULL
);

CREATE INDEX web_session_records_expiry ON web_session_records (expires_at);
