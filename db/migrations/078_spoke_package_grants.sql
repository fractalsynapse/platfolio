CREATE TABLE spoke_package_grants (
  team_id text NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  release_id text NOT NULL,
  admission jsonb NOT NULL,
  admitted_by text NOT NULL,
  admitted_at timestamptz NOT NULL DEFAULT now(),
  withdrawn_by text,
  withdrawn_at timestamptz,
  PRIMARY KEY (team_id, release_id),
  CHECK ((withdrawn_by IS NULL) = (withdrawn_at IS NULL))
);
