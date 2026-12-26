-- Closed by default. Admission and activation are explicit staging operations.
CREATE TABLE priority_credit_programs (
  project_id text PRIMARY KEY,
  cutover_at timestamptz NOT NULL,
  CHECK (cutover_at = (date_trunc('month', cutover_at AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'))
);

CREATE TABLE team_priority_enrollments (
  project_id text NOT NULL REFERENCES priority_credit_programs(project_id),
  team_id text NOT NULL REFERENCES teams(id),
  admitted_at timestamptz NOT NULL,
  PRIMARY KEY (project_id, team_id)
);

CREATE TABLE team_priority_periods (
  project_id text NOT NULL,
  team_id text NOT NULL,
  cycle_start timestamptz NOT NULL,
  free_credits integer NOT NULL DEFAULT 100 CHECK (free_credits = 100),
  revision integer NOT NULL CHECK (revision >= 0),
  allocations jsonb NOT NULL CHECK (jsonb_typeof(allocations) = 'array'),
  cast_by text NOT NULL REFERENCES persons(id),
  PRIMARY KEY (project_id, team_id, cycle_start),
  FOREIGN KEY (project_id, team_id) REFERENCES team_priority_enrollments(project_id, team_id)
);

CREATE TABLE team_priority_shortlists (
  project_id text NOT NULL,
  team_id text NOT NULL,
  proposal_id uuid NOT NULL,
  PRIMARY KEY (project_id, team_id, proposal_id),
  FOREIGN KEY (project_id, team_id) REFERENCES team_priority_enrollments(project_id, team_id),
  FOREIGN KEY (project_id, proposal_id) REFERENCES support_proposals(project_id, id)
);

CREATE TABLE team_priority_ballot_requests (
  project_id text NOT NULL,
  team_id text NOT NULL,
  cycle_start timestamptz NOT NULL,
  person_id text NOT NULL REFERENCES persons(id),
  request_key text NOT NULL,
  payload jsonb NOT NULL,
  result jsonb NOT NULL,
  PRIMARY KEY (project_id, team_id, cycle_start, person_id, request_key),
  FOREIGN KEY (project_id, team_id, cycle_start) REFERENCES team_priority_periods(project_id, team_id, cycle_start)
);
