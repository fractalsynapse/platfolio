-- Support intake, agents, proposals, and delivery tracking.

CREATE TABLE agent_configuration (
  project_id text NOT NULL,
  revision integer NOT NULL,
  yaml text NOT NULL,
  CONSTRAINT agent_configuration_revision_check CHECK ((revision > 0))
);

CREATE TABLE agent_runs (
  project_id text NOT NULL,
  id uuid NOT NULL,
  batch_key text NOT NULL,
  input_keys text[] NOT NULL,
  started_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
  finished_at timestamp with time zone,
  record jsonb NOT NULL
);

CREATE TABLE proposal_ballots (
  project_id text NOT NULL,
  actor_kind text NOT NULL,
  actor_id text NOT NULL,
  cycle_start timestamp with time zone NOT NULL,
  scope text,
  invoice_ref text,
  revision integer NOT NULL,
  allocations jsonb NOT NULL,
  credits integer NOT NULL,
  cast_by text,
  CONSTRAINT proposal_ballots_actor_kind_check CHECK ((actor_kind = ANY (ARRAY['person'::text, 'team'::text]))),
  CONSTRAINT proposal_ballots_check CHECK (((actor_kind = 'team'::text) = (scope IS NOT NULL))),
  CONSTRAINT proposal_ballots_credits_check CHECK ((credits >= 0)),
  CONSTRAINT proposal_ballots_revision_check CHECK ((revision > 0))
);

CREATE TABLE proposal_delivery (
  project_id text NOT NULL,
  proposal_id uuid NOT NULL,
  revision integer NOT NULL,
  event_id uuid NOT NULL,
  projected boolean DEFAULT false NOT NULL,
  record jsonb NOT NULL,
  CONSTRAINT proposal_delivery_revision_check CHECK ((revision > 0))
);

CREATE TABLE proposal_milestones (
  project_id text NOT NULL,
  proposal_id uuid NOT NULL,
  event_id uuid NOT NULL,
  state text NOT NULL,
  notices_scheduled boolean DEFAULT false NOT NULL,
  record jsonb NOT NULL,
  CONSTRAINT proposal_milestones_state_check CHECK ((state = ANY (ARRAY['in-progress'::text, 'delivered'::text])))
);

CREATE TABLE proposal_notices (
  id text NOT NULL,
  person_id text NOT NULL,
  record jsonb NOT NULL,
  attempts integer DEFAULT 0 NOT NULL,
  due timestamp with time zone DEFAULT now() NOT NULL,
  lease_id uuid,
  done boolean DEFAULT false NOT NULL,
  sent_at timestamp with time zone
);

CREATE TABLE proposal_reviews (
  project_id text NOT NULL,
  proposal_id uuid NOT NULL,
  revision integer NOT NULL,
  actor_id text NOT NULL,
  record jsonb NOT NULL,
  CONSTRAINT proposal_reviews_revision_check CHECK ((revision > 0))
);

CREATE TABLE proposal_status (
  project_id text NOT NULL,
  proposal_id uuid NOT NULL,
  revision integer NOT NULL,
  record jsonb NOT NULL
);

CREATE TABLE support_agent_work (
  project_id text NOT NULL,
  id uuid NOT NULL,
  revision integer NOT NULL,
  record jsonb NOT NULL
);

CREATE TABLE support_cases (
  project_id text NOT NULL,
  id uuid NOT NULL,
  repository_id bigint NOT NULL,
  issue_number bigint,
  record jsonb NOT NULL
);

CREATE TABLE support_contacts (
  project_id text NOT NULL,
  reporter text NOT NULL,
  person_id text NOT NULL,
  hub_alias text
);

CREATE TABLE support_credit_links (
  project_id text NOT NULL,
  report_id uuid NOT NULL
);

CREATE TABLE support_credits (
  project_id text NOT NULL,
  id uuid NOT NULL,
  person_id text NOT NULL,
  actor_kind text NOT NULL,
  actor_id text NOT NULL,
  cycle_start timestamp with time zone NOT NULL,
  scope text,
  invoice_ref text,
  credits integer NOT NULL,
  proposal_id uuid,
  released boolean DEFAULT false NOT NULL,
  CONSTRAINT support_credits_actor_kind_check CHECK ((actor_kind = ANY (ARRAY['person'::text, 'team'::text]))),
  CONSTRAINT support_credits_check CHECK (((actor_kind = 'team'::text) = (scope IS NOT NULL))),
  CONSTRAINT support_credits_check1 CHECK (((NOT released) OR (proposal_id IS NULL))),
  CONSTRAINT support_credits_credits_check CHECK ((credits > 0))
);

CREATE TABLE support_grants (
  digest text NOT NULL,
  project_id text NOT NULL,
  purpose text NOT NULL,
  origin text NOT NULL,
  expires_at timestamp with time zone NOT NULL,
  grant_record jsonb NOT NULL,
  CONSTRAINT support_grants_purpose_check CHECK ((purpose = ANY (ARRAY['handoff'::text, 'session'::text])))
);

CREATE TABLE support_proposals (
  project_id text NOT NULL,
  id uuid NOT NULL,
  published_at timestamp with time zone NOT NULL,
  proposal_record jsonb NOT NULL
);

CREATE TABLE support_reports (
  project_id text NOT NULL,
  id uuid NOT NULL,
  reporter text NOT NULL,
  submitted_at timestamp with time zone NOT NULL,
  revision integer NOT NULL,
  report_record jsonb NOT NULL
);

-- Keys and constraints.

ALTER TABLE ONLY agent_configuration
  ADD CONSTRAINT agent_configuration_pkey PRIMARY KEY (project_id);
ALTER TABLE ONLY agent_runs
  ADD CONSTRAINT agent_runs_pkey PRIMARY KEY (project_id, id);
ALTER TABLE ONLY proposal_ballots
  ADD CONSTRAINT proposal_ballots_pkey PRIMARY KEY (project_id, actor_kind, actor_id, cycle_start);
ALTER TABLE ONLY proposal_delivery
  ADD CONSTRAINT proposal_delivery_pkey PRIMARY KEY (project_id, proposal_id, revision);
ALTER TABLE ONLY proposal_delivery
  ADD CONSTRAINT proposal_delivery_project_id_event_id_key UNIQUE (project_id, event_id);
ALTER TABLE ONLY proposal_milestones
  ADD CONSTRAINT proposal_milestones_pkey PRIMARY KEY (project_id, proposal_id, state);
ALTER TABLE ONLY proposal_milestones
  ADD CONSTRAINT proposal_milestones_project_id_event_id_key UNIQUE (project_id, event_id);
ALTER TABLE ONLY proposal_notices
  ADD CONSTRAINT proposal_notices_pkey PRIMARY KEY (id);
ALTER TABLE ONLY proposal_reviews
  ADD CONSTRAINT proposal_reviews_pkey PRIMARY KEY (project_id, proposal_id, revision);
ALTER TABLE ONLY proposal_status
  ADD CONSTRAINT proposal_status_pkey PRIMARY KEY (project_id, proposal_id);
ALTER TABLE ONLY support_agent_work
  ADD CONSTRAINT support_agent_work_pkey PRIMARY KEY (project_id, id);
ALTER TABLE ONLY support_cases
  ADD CONSTRAINT support_cases_pkey PRIMARY KEY (project_id, id);
ALTER TABLE ONLY support_cases
  ADD CONSTRAINT support_cases_project_id_repository_id_issue_number_key UNIQUE (project_id, repository_id, issue_number);
ALTER TABLE ONLY support_contacts
  ADD CONSTRAINT support_contacts_pkey PRIMARY KEY (project_id, reporter);
ALTER TABLE ONLY support_credit_links
  ADD CONSTRAINT support_credit_links_pkey PRIMARY KEY (project_id, report_id);
ALTER TABLE ONLY support_credits
  ADD CONSTRAINT support_credits_pkey PRIMARY KEY (project_id, id);
ALTER TABLE ONLY support_grants
  ADD CONSTRAINT support_grants_pkey PRIMARY KEY (digest);
ALTER TABLE ONLY support_proposals
  ADD CONSTRAINT support_proposals_pkey PRIMARY KEY (project_id, id);
ALTER TABLE ONLY support_reports
  ADD CONSTRAINT support_reports_pkey PRIMARY KEY (project_id, id);

-- References and indexes.

CREATE INDEX agent_runs_active ON agent_runs USING btree (project_id) WHERE (finished_at IS NULL);
CREATE INDEX agent_runs_batch ON agent_runs USING btree (project_id, batch_key, started_at DESC);
CREATE INDEX agent_runs_recent ON agent_runs USING btree (project_id, started_at DESC);
CREATE INDEX proposal_ballots_cycle ON proposal_ballots USING btree (project_id, cycle_start);
CREATE INDEX proposal_ballots_invoice ON proposal_ballots USING btree (scope, invoice_ref) WHERE (invoice_ref IS NOT NULL);
CREATE INDEX proposal_notices_due ON proposal_notices USING btree (due) WHERE (NOT done);
CREATE INDEX support_agent_work_inputs ON support_agent_work USING gin (((record -> 'inputs'::text)) jsonb_path_ops);
CREATE INDEX support_credits_actor ON support_credits USING btree (project_id, actor_kind, actor_id, cycle_start) WHERE (NOT released);
CREATE INDEX support_credits_invoice ON support_credits USING btree (scope, invoice_ref) WHERE ((NOT released) AND (invoice_ref IS NOT NULL));
CREATE INDEX support_credits_proposal ON support_credits USING btree (project_id, proposal_id) WHERE (proposal_id IS NOT NULL);
CREATE INDEX support_grants_expiry ON support_grants USING btree (expires_at);
CREATE INDEX support_proposals_project_recent ON support_proposals USING btree (project_id, published_at DESC, id);
CREATE INDEX support_reports_project_recent ON support_reports USING btree (project_id, submitted_at DESC, id);
CREATE INDEX support_reports_submitter_recent ON support_reports USING btree (project_id, reporter, submitted_at DESC, id);
ALTER TABLE ONLY proposal_ballots
  ADD CONSTRAINT proposal_ballots_scope_invoice_ref_fkey FOREIGN KEY (scope, invoice_ref) REFERENCES development_periods(scope, invoice_ref) MATCH FULL;
ALTER TABLE ONLY proposal_milestones
  ADD CONSTRAINT proposal_milestones_project_id_proposal_id_fkey FOREIGN KEY (project_id, proposal_id) REFERENCES support_proposals(project_id, id);
ALTER TABLE ONLY proposal_status
  ADD CONSTRAINT proposal_status_project_id_proposal_id_fkey FOREIGN KEY (project_id, proposal_id) REFERENCES support_proposals(project_id, id);
ALTER TABLE ONLY support_credits
  ADD CONSTRAINT support_credits_project_id_proposal_id_fkey FOREIGN KEY (project_id, proposal_id) REFERENCES support_proposals(project_id, id);
ALTER TABLE ONLY support_credits
  ADD CONSTRAINT support_credits_scope_invoice_ref_fkey FOREIGN KEY (scope, invoice_ref) REFERENCES development_periods(scope, invoice_ref) MATCH FULL;
