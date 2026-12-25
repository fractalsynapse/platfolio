CREATE TABLE contributor_recognition (
  project_id text NOT NULL,
  team_id text NOT NULL REFERENCES teams(id),
  profile jsonb NOT NULL CHECK (jsonb_typeof(profile) = 'object'),
  PRIMARY KEY (project_id, team_id)
);

CREATE TABLE contributor_recognition_requests (
  project_id text NOT NULL,
  team_id text NOT NULL REFERENCES teams(id),
  person_id text NOT NULL REFERENCES persons(id),
  request_key text NOT NULL,
  input jsonb NOT NULL CHECK (jsonb_typeof(input) = 'object'),
  PRIMARY KEY (project_id, team_id, person_id, request_key)
);
