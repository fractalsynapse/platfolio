CREATE TABLE spoke_release_retention (
  id uuid PRIMARY KEY,
  team_id text NOT NULL,
  receipt_id text NOT NULL,
  person_id text NOT NULL REFERENCES persons(id),
  request_digest text NOT NULL,
  created_at timestamptz NOT NULL,
  UNIQUE (team_id, person_id, request_digest),
  FOREIGN KEY (team_id, receipt_id) REFERENCES spoke_acquisitions(team_id, receipt_id)
);
