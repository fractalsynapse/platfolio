CREATE TABLE server_runner_teams (
  hub_id text NOT NULL,
  team_id text NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  code_digests text[] NOT NULL DEFAULT '{}',
  document jsonb NOT NULL DEFAULT '{}',
  PRIMARY KEY (hub_id, team_id)
);

CREATE INDEX server_runner_setup_code_lookup ON server_runner_teams USING gin (code_digests);
