CREATE TABLE priority_credit_intents (
  id uuid PRIMARY KEY,
  project_id text NOT NULL REFERENCES priority_credit_programs(project_id),
  publisher_id text NOT NULL,
  reporter_id text NOT NULL REFERENCES persons(id),
  report_alias text NOT NULL,
  request_key text NOT NULL,
  payload jsonb NOT NULL,
  expires_at timestamptz NOT NULL,
  result jsonb,
  UNIQUE (project_id, publisher_id, request_key)
);

CREATE TABLE priority_credit_support (
  id uuid PRIMARY KEY,
  project_id text NOT NULL,
  team_id text NOT NULL,
  cycle_start timestamptz NOT NULL,
  publisher_id text NOT NULL,
  reporter_id text NOT NULL REFERENCES persons(id),
  report_alias text NOT NULL,
  credits integer NOT NULL CHECK (credits BETWEEN 1 AND 100),
  state text NOT NULL CHECK (state IN ('reserved', 'support_used', 'converted', 'released')),
  revision integer NOT NULL DEFAULT 0 CHECK (revision >= 0),
  proposal_id uuid,
  response_evidence_id text,
  support_used_at timestamptz,
  reserved_at timestamptz NOT NULL,
  FOREIGN KEY (project_id, team_id, cycle_start) REFERENCES team_priority_periods(project_id, team_id, cycle_start),
  FOREIGN KEY (project_id, proposal_id) REFERENCES support_proposals(project_id, id),
  CHECK ((state = 'converted') = (proposal_id IS NOT NULL))
);
CREATE UNIQUE INDEX priority_credit_one_support_reservation
  ON priority_credit_support (project_id, publisher_id, report_alias, cycle_start) WHERE state <> 'released';
CREATE INDEX priority_credit_support_budget
  ON priority_credit_support (project_id, team_id, cycle_start);

CREATE TABLE priority_credit_support_requests (
  reservation_id uuid NOT NULL REFERENCES priority_credit_support(id),
  request_key text NOT NULL,
  payload jsonb NOT NULL,
  outcome jsonb NOT NULL,
  PRIMARY KEY (reservation_id, request_key)
);

ALTER TABLE team_priority_periods
  ADD COLUMN paid_allocations jsonb NOT NULL DEFAULT '[]'::jsonb
  CHECK (jsonb_typeof(paid_allocations) = 'array');

ALTER TABLE priority_credit_support
  ADD COLUMN paid_units integer NOT NULL DEFAULT 0,
  ADD COLUMN reversed_units integer NOT NULL DEFAULT 0,
  ADD COLUMN changed_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  ADD CHECK (paid_units >= 0 AND reversed_units >= 0 AND paid_units + reversed_units <= credits);

CREATE TABLE priority_credit_refund_reversals (
  scope text NOT NULL,
  invoice_ref text NOT NULL,
  remaining_units integer NOT NULL,
  target_kind text NOT NULL CHECK (target_kind IN ('vote','support')),
  target_id text NOT NULL,
  reversed_units integer NOT NULL CHECK (reversed_units > 0),
  reversed_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  PRIMARY KEY (scope, invoice_ref, remaining_units, target_kind, target_id),
  FOREIGN KEY (scope, invoice_ref) REFERENCES development_periods(scope, invoice_ref)
);
