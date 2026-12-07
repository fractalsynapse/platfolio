CREATE TABLE team_backup_policies (
  team_id text NOT NULL REFERENCES teams(id),
  revision integer NOT NULL CHECK (revision > 0),
  id uuid NOT NULL UNIQUE,
  actor_id text NOT NULL REFERENCES persons(id),
  request_key text NOT NULL,
  document jsonb NOT NULL,
  PRIMARY KEY (team_id, revision),
  UNIQUE (team_id, actor_id, request_key)
);
