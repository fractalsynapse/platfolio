CREATE TABLE spoke_publication_drafts (
  team_id text NOT NULL REFERENCES teams(id),
  id text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('listing', 'release')),
  revision text NOT NULL,
  document jsonb NOT NULL,
  PRIMARY KEY (team_id, id)
);

CREATE INDEX spoke_publication_drafts_kind ON spoke_publication_drafts (team_id, kind, id);
