CREATE TABLE app_deployments (
  id uuid PRIMARY KEY REFERENCES workspace_reviews(id),
  team_id text NOT NULL REFERENCES teams(id),
  app_id uuid NOT NULL,
  environment text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  state text NOT NULL CHECK (state IN ('queued', 'applying', 'failed', 'uncertain', 'succeeded', 'cancelled')),
  revision integer NOT NULL DEFAULT 0 CHECK (revision >= 0),
  document jsonb NOT NULL,
  FOREIGN KEY (app_id, environment) REFERENCES app_environments(app_id, name)
);

CREATE UNIQUE INDEX app_first_deployment ON app_deployments (app_id, environment)
  WHERE state <> 'cancelled';
CREATE INDEX app_deployment_queue ON app_deployments (team_id, created_at, id)
  WHERE state IN ('queued', 'applying');
