CREATE TABLE workspace_reviews (
  id uuid PRIMARY KEY,
  team_id text NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  actor_id text NOT NULL REFERENCES persons(id) ON DELETE CASCADE,
  request_key text NOT NULL,
  intent_digest text NOT NULL,
  plan_digest text NOT NULL,
  expires_at timestamptz NOT NULL,
  document jsonb NOT NULL,
  approval_id uuid UNIQUE,
  UNIQUE (team_id, actor_id, request_key)
);
