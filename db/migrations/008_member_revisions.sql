ALTER TABLE team_members ADD COLUMN role_revision text NOT NULL DEFAULT gen_random_uuid()::text;

CREATE TABLE team_member_mutations (
  id text PRIMARY KEY,
  team_id text NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  request_hash text NOT NULL,
  result jsonb NOT NULL
);
