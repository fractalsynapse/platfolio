CREATE TABLE app_definition_revisions (
  app_id uuid NOT NULL REFERENCES app_drafts(id) ON DELETE CASCADE,
  team_id text NOT NULL,
  author_id text NOT NULL,
  operation_id uuid PRIMARY KEY,
  request_digest text NOT NULL,
  definition_digest text NOT NULL,
  document jsonb NOT NULL,
  UNIQUE (team_id, author_id, request_digest)
);

CREATE INDEX app_definition_revisions_definition ON app_definition_revisions (app_id, definition_digest);
