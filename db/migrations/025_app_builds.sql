CREATE TABLE app_builds (
  id uuid PRIMARY KEY,
  team_id text NOT NULL REFERENCES teams(id),
  actor_id text NOT NULL REFERENCES persons(id),
  app_id uuid NOT NULL,
  environment text NOT NULL,
  request_key text NOT NULL,
  state text NOT NULL CHECK (state IN ('queued', 'dispatching', 'running', 'failed', 'uncertain', 'awaiting_artifacts')),
  revision integer NOT NULL DEFAULT 0,
  next_check timestamptz NOT NULL,
  document jsonb NOT NULL,
  FOREIGN KEY (app_id, environment) REFERENCES app_environments(app_id, name),
  UNIQUE (team_id, actor_id, request_key)
);

CREATE UNIQUE INDEX app_active_build ON app_builds (app_id, environment)
  WHERE state IN ('queued', 'dispatching', 'running', 'uncertain');
CREATE INDEX app_build_queue ON app_builds (team_id, next_check, id)
  WHERE state IN ('queued', 'dispatching', 'running');
