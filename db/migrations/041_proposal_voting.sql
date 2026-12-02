CREATE TABLE proposal_ballots (
  project_id text NOT NULL,
  actor_kind text NOT NULL CHECK (actor_kind IN ('person', 'team')),
  actor_id text NOT NULL,
  cycle_start timestamptz NOT NULL,
  scope text,
  invoice_ref text,
  revision integer NOT NULL CHECK (revision > 0),
  allocations jsonb NOT NULL,
  credits integer NOT NULL CHECK (credits >= 0),
  PRIMARY KEY (project_id, actor_kind, actor_id, cycle_start),
  FOREIGN KEY (scope, invoice_ref) REFERENCES development_periods (scope, invoice_ref) MATCH FULL,
  CHECK ((actor_kind = 'team') = (scope IS NOT NULL))
);
CREATE INDEX proposal_ballots_cycle ON proposal_ballots (project_id, cycle_start);
CREATE INDEX proposal_ballots_invoice ON proposal_ballots (scope, invoice_ref) WHERE invoice_ref IS NOT NULL;

CREATE TABLE proposal_status (
  project_id text NOT NULL,
  proposal_id uuid NOT NULL,
  revision integer NOT NULL,
  record jsonb NOT NULL,
  PRIMARY KEY (project_id, proposal_id),
  FOREIGN KEY (project_id, proposal_id) REFERENCES support_proposals (project_id, id)
);

-- Spoke-only technical review history. A spoke need not have a support_proposals row.
CREATE TABLE proposal_reviews (
  project_id text NOT NULL,
  proposal_id uuid NOT NULL,
  revision integer NOT NULL CHECK (revision > 0),
  actor_id text NOT NULL,
  record jsonb NOT NULL,
  PRIMARY KEY (project_id, proposal_id, revision)
);
