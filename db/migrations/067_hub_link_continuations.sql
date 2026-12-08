CREATE TABLE hub_link_continuations (
  id text PRIMARY KEY,
  person_id text NOT NULL REFERENCES persons(id) ON DELETE CASCADE,
  request_key text NOT NULL,
  expires_at timestamptz NOT NULL,
  attempt jsonb,
  UNIQUE (person_id, request_key)
);
CREATE UNIQUE INDEX hub_link_states ON hub_link_continuations ((attempt->>'state')) WHERE attempt IS NOT NULL;
CREATE INDEX hub_link_expiry ON hub_link_continuations (expires_at);
