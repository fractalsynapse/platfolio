ALTER TABLE proposal_ballots ADD COLUMN cast_by text;

-- Opaque correspondence between a feedback session and the local account that authenticated it.
CREATE TABLE support_contacts (
  project_id text NOT NULL,
  reporter text NOT NULL,
  person_id text NOT NULL,
  hub_alias text,
  PRIMARY KEY (project_id, reporter)
);

-- Hub credits use the same actor, cycle and invoice boundary as an explicit ballot.
CREATE TABLE support_credits (
  project_id text NOT NULL,
  id uuid NOT NULL,
  person_id text NOT NULL,
  actor_kind text NOT NULL CHECK (actor_kind IN ('person', 'team')),
  actor_id text NOT NULL,
  cycle_start timestamptz NOT NULL,
  scope text,
  invoice_ref text,
  credits integer NOT NULL CHECK (credits > 0),
  proposal_id uuid,
  released boolean NOT NULL DEFAULT false,
  PRIMARY KEY (project_id, id),
  FOREIGN KEY (scope, invoice_ref) REFERENCES development_periods (scope, invoice_ref) MATCH FULL,
  FOREIGN KEY (project_id, proposal_id) REFERENCES support_proposals (project_id, id),
  CHECK ((actor_kind = 'team') = (scope IS NOT NULL)),
  CHECK (NOT released OR proposal_id IS NULL)
);
CREATE INDEX support_credits_actor ON support_credits (project_id, actor_kind, actor_id, cycle_start) WHERE NOT released;
CREATE INDEX support_credits_invoice ON support_credits (scope, invoice_ref) WHERE NOT released AND invoice_ref IS NOT NULL;
CREATE INDEX support_credits_proposal ON support_credits (project_id, proposal_id) WHERE proposal_id IS NOT NULL;

-- The private queue contains local report IDs. The hub's reservation ID is derived separately.
CREATE TABLE support_credit_links (
  project_id text NOT NULL,
  report_id uuid NOT NULL,
  PRIMARY KEY (project_id, report_id)
);

-- Private project history and a separate public projection. Both are append-only.
CREATE TABLE proposal_delivery (
  project_id text NOT NULL,
  proposal_id uuid NOT NULL,
  revision integer NOT NULL CHECK (revision > 0),
  event_id uuid NOT NULL,
  projected boolean NOT NULL DEFAULT false,
  record jsonb NOT NULL,
  PRIMARY KEY (project_id, proposal_id, revision),
  UNIQUE (project_id, event_id)
);

CREATE TABLE proposal_milestones (
  project_id text NOT NULL,
  proposal_id uuid NOT NULL,
  event_id uuid NOT NULL,
  state text NOT NULL CHECK (state IN ('in-progress', 'delivered')),
  notices_scheduled boolean NOT NULL DEFAULT false,
  record jsonb NOT NULL,
  PRIMARY KEY (project_id, proposal_id, state),
  UNIQUE (project_id, event_id),
  FOREIGN KEY (project_id, proposal_id) REFERENCES support_proposals (project_id, id)
);

CREATE TABLE proposal_notices (
  id text PRIMARY KEY,
  person_id text NOT NULL,
  record jsonb NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  due timestamptz NOT NULL DEFAULT now(),
  lease_id uuid,
  done boolean NOT NULL DEFAULT false,
  sent_at timestamptz
);
CREATE INDEX proposal_notices_due ON proposal_notices (due) WHERE NOT done;
