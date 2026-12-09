CREATE TABLE service_drafts (
  id uuid PRIMARY KEY,
  installation_id text NOT NULL,
  team_id text NOT NULL REFERENCES teams(id),
  app_id uuid NOT NULL,
  environment text NOT NULL,
  author_id text NOT NULL REFERENCES persons(id),
  request_key text NOT NULL CHECK (request_key ~ '^sha256:[a-f0-9]{64}$'),
  draft jsonb NOT NULL CHECK (jsonb_typeof(draft) = 'object'),
  UNIQUE (installation_id, team_id, author_id, request_key),
  FOREIGN KEY (app_id, environment) REFERENCES app_environments(app_id, name)
);

CREATE INDEX service_drafts_environment ON service_drafts (installation_id, team_id, app_id, environment, id);
