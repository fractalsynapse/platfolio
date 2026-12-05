CREATE TABLE app_drafts (
  id uuid PRIMARY KEY,
  operation_id uuid NOT NULL UNIQUE,
  team_id text NOT NULL REFERENCES teams(id),
  author_id text NOT NULL REFERENCES persons(id),
  slug text NOT NULL,
  request_digest text NOT NULL,
  document jsonb NOT NULL,
  UNIQUE (team_id, slug),
  UNIQUE (team_id, author_id, request_digest)
);
