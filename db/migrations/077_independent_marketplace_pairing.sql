CREATE TABLE marketplace_pairings (
  id text PRIMARY KEY,
  spoke_id uuid NOT NULL,
  expires_at timestamptz NOT NULL,
  document jsonb NOT NULL
);

CREATE INDEX marketplace_pairings_expiry ON marketplace_pairings (expires_at);
CREATE INDEX marketplace_pairings_spoke ON marketplace_pairings (spoke_id);
