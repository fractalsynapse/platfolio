CREATE TABLE app_checkpoints (
  id uuid PRIMARY KEY,
  team_id text NOT NULL REFERENCES teams(id),
  app_id uuid NOT NULL REFERENCES app_drafts(id),
  environment text NOT NULL CHECK (environment IN ('production', 'staging')),
  actor_id text NOT NULL REFERENCES persons(id),
  request_key text NOT NULL,
  created_at timestamptz NOT NULL,
  next_check_at timestamptz NOT NULL,
  state text NOT NULL CHECK (state IN ('queued', 'checking', 'succeeded', 'uncertain', 'failed')),
  revision integer NOT NULL DEFAULT 0,
  document jsonb NOT NULL,
  UNIQUE (team_id, actor_id, request_key)
);
CREATE INDEX app_checkpoints_scope_idx ON app_checkpoints (team_id, app_id, environment, created_at DESC, id DESC);
CREATE INDEX app_checkpoints_pending_idx ON app_checkpoints (team_id, next_check_at) WHERE state IN ('queued', 'checking');
