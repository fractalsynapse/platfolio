CREATE TABLE spoke_acquisitions (
  team_id text NOT NULL REFERENCES teams(id),
  release_id text NOT NULL,
  receipt_id text NOT NULL,
  document jsonb NOT NULL,
  PRIMARY KEY (team_id, release_id),
  UNIQUE (team_id, receipt_id)
);

CREATE TABLE spoke_acquisition_requests (
  team_id text NOT NULL REFERENCES teams(id),
  person_id text NOT NULL REFERENCES persons(id),
  request_digest text NOT NULL,
  document jsonb NOT NULL,
  PRIMARY KEY (team_id, person_id, request_digest)
);
