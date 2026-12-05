CREATE TABLE app_environments (
  app_id uuid NOT NULL REFERENCES app_drafts(id),
  name text NOT NULL,
  revision text NOT NULL,
  document jsonb NOT NULL,
  PRIMARY KEY (app_id, name)
);

CREATE TABLE app_environment_edits (
  app_id uuid NOT NULL,
  name text NOT NULL,
  actor_id text NOT NULL REFERENCES persons(id),
  edit text NOT NULL CHECK (edit IN ('create', 'map')),
  request_key text NOT NULL,
  request_hash text NOT NULL,
  document jsonb NOT NULL,
  PRIMARY KEY (app_id, edit, actor_id, request_key),
  FOREIGN KEY (app_id, name) REFERENCES app_environments(app_id, name)
);
