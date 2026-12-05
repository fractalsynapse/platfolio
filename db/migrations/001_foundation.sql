-- Installation, identity, and provider state.

CREATE TABLE attestations (
  dispatch_id text NOT NULL,
  instance_id text NOT NULL,
  result text NOT NULL,
  plan_hash text NOT NULL,
  nonce text NOT NULL,
  action text NOT NULL,
  environment text NOT NULL,
  error_code text,
  resources jsonb DEFAULT '[]'::jsonb NOT NULL,
  release jsonb NOT NULL,
  duration_ms integer NOT NULL,
  finished_at timestamp with time zone NOT NULL,
  received_at timestamp with time zone DEFAULT now() NOT NULL,
  actor_kind text DEFAULT 'shared-secret'::text NOT NULL,
  actor_ref text,
  CONSTRAINT attestations_actor_kind_check CHECK ((actor_kind = ANY (ARRAY['runner'::text, 'operator'::text, 'shared-secret'::text]))),
  CONSTRAINT attestations_duration_ms_check CHECK ((duration_ms >= 0)),
  CONSTRAINT attestations_result_check CHECK ((result = ANY (ARRAY['ok'::text, 'partial'::text, 'failed'::text, 'noop'::text])))
);

CREATE TABLE audit_log (
  id text NOT NULL,
  at timestamp with time zone DEFAULT now() NOT NULL,
  actor_kind text NOT NULL,
  actor_ref text NOT NULL,
  action text NOT NULL,
  target text NOT NULL,
  detail jsonb DEFAULT '{}'::jsonb NOT NULL,
  seq bigint NOT NULL,
  CONSTRAINT audit_log_action_check CHECK ((char_length(action) <= 120)),
  CONSTRAINT audit_log_actor_kind_check CHECK ((actor_kind = ANY (ARRAY['user'::text, 'runner'::text, 'controller'::text, 'system'::text]))),
  CONSTRAINT audit_log_target_check CHECK ((char_length(target) <= 200))
);

CREATE TABLE capability_bindings (
  consumer_instance_id text NOT NULL,
  capability text NOT NULL,
  provider_instance_id text NOT NULL,
  destinations jsonb DEFAULT '[]'::jsonb NOT NULL,
  state text DEFAULT 'bound'::text NOT NULL,
  bound_at timestamp with time zone DEFAULT now() NOT NULL,
  bound_by text NOT NULL,
  CONSTRAINT capability_bindings_bound_by_check CHECK ((char_length(bound_by) <= 200)),
  CONSTRAINT capability_bindings_capability_check CHECK (((char_length(capability) >= 1) AND (char_length(capability) <= 60))),
  CONSTRAINT capability_bindings_state_check CHECK ((state = ANY (ARRAY['bound'::text, 'stale'::text])))
);

CREATE TABLE capability_offers (
  instance_id text NOT NULL,
  capability text NOT NULL,
  team_id text NOT NULL,
  outputs jsonb DEFAULT '[]'::jsonb NOT NULL,
  published_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT capability_offers_capability_check CHECK (((char_length(capability) >= 1) AND (char_length(capability) <= 60)))
);

CREATE TABLE capability_shares (
  instance_id text NOT NULL,
  capability text NOT NULL,
  to_team_id text NOT NULL,
  shared_at timestamp with time zone DEFAULT now() NOT NULL,
  shared_by text NOT NULL,
  CONSTRAINT capability_shares_shared_by_check CHECK ((char_length(shared_by) <= 200)),
  CONSTRAINT capability_shares_to_team_id_check CHECK (((char_length(to_team_id) >= 1) AND (char_length(to_team_id) <= 120)))
);

CREATE TABLE dispatches (
  id text NOT NULL,
  instance_id text NOT NULL,
  nonce text NOT NULL,
  plan_hash text NOT NULL,
  action text NOT NULL,
  environment text NOT NULL,
  issued_at timestamp with time zone NOT NULL,
  expires_at timestamp with time zone NOT NULL,
  consumed_at timestamp with time zone,
  plan jsonb NOT NULL,
  plan_snapshot jsonb,
  plan_hash_locked text,
  CONSTRAINT dispatches_action_check CHECK ((action = ANY (ARRAY['apply'::text, 'destroy'::text]))),
  CONSTRAINT dispatches_nonce_check CHECK ((char_length(nonce) >= 16))
);

CREATE TABLE hosted_app_checks (
  instance_id text NOT NULL,
  deployment_id text NOT NULL,
  state text NOT NULL,
  failures integer NOT NULL,
  checked_at timestamp with time zone NOT NULL,
  CONSTRAINT hosted_app_checks_failures_check CHECK (((failures >= 0) AND (failures <= 2))),
  CONSTRAINT hosted_app_checks_state_check CHECK ((state = ANY (ARRAY['checking'::text, 'up'::text, 'down'::text])))
);

CREATE TABLE hosted_starters (
  instance_id text NOT NULL,
  project_id text NOT NULL,
  deployment_id text NOT NULL,
  origin text,
  state text NOT NULL,
  observed_at timestamp with time zone NOT NULL,
  CONSTRAINT hosted_starters_state_check CHECK ((state = ANY (ARRAY['live'::text, 'paused'::text, 'removed'::text])))
);

CREATE TABLE hub_sign_in (
  team_id text NOT NULL,
  issuer text NOT NULL,
  client_id text NOT NULL
);

CREATE TABLE identities (
  issuer text NOT NULL,
  subject text NOT NULL,
  person_id text NOT NULL,
  verified_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE identity_client_reservations (
  consumer_instance_id text NOT NULL,
  capability text DEFAULT 'identity'::text NOT NULL,
  provider_instance_id text NOT NULL,
  bound_at timestamp with time zone NOT NULL,
  environment text NOT NULL,
  target jsonb NOT NULL,
  CONSTRAINT identity_client_reservations_capability_check CHECK ((capability = 'identity'::text)),
  CONSTRAINT identity_client_reservations_environment_check CHECK ((environment = ANY (ARRAY['production'::text, 'staging'::text])))
);

CREATE TABLE installation_journals (
  id uuid NOT NULL,
  team_id text NOT NULL,
  person_id text NOT NULL,
  workspace_id text NOT NULL,
  provider text NOT NULL,
  name text NOT NULL,
  version integer NOT NULL,
  document jsonb NOT NULL,
  CONSTRAINT installation_journals_version_check CHECK ((version >= 0))
);

CREATE TABLE instance_environments (
  instance_id text NOT NULL,
  environment text NOT NULL,
  state text NOT NULL,
  applied_plan_hash text,
  last_attestation_id text,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT instance_environments_environment_check CHECK (((char_length(environment) >= 1) AND (char_length(environment) <= 60))),
  CONSTRAINT instance_environments_state_check CHECK ((state = ANY (ARRAY['pending'::text, 'provisioning'::text, 'live'::text, 'degraded'::text, 'paused'::text, 'failed'::text, 'deprovisioning'::text, 'removed'::text])))
);

CREATE TABLE instances (
  id text NOT NULL,
  team_id text NOT NULL,
  name text NOT NULL,
  template text NOT NULL,
  state text NOT NULL,
  provider text DEFAULT 'railway'::text NOT NULL,
  desired_plan_hash text,
  last_applied_plan_hash text,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  template_repo text,
  template_commit character(40),
  marketplace_receipt jsonb,
  CONSTRAINT instances_name_check CHECK (((char_length(name) >= 1) AND (char_length(name) <= 80))),
  CONSTRAINT instances_name_slug_check CHECK (((template IS NOT NULL) AND (name ~ '^[a-z0-9]([a-z0-9-]{0,78}[a-z0-9])?$'::text))),
  CONSTRAINT instances_state_check CHECK ((state = ANY (ARRAY['pending'::text, 'provisioning'::text, 'live'::text, 'degraded'::text, 'paused'::text, 'failed'::text, 'deprovisioning'::text, 'removed'::text]))),
  CONSTRAINT instances_template_commit_check CHECK (((template_commit IS NULL) OR (template_commit ~ '^[0-9a-f]{40}$'::text)))
);

CREATE TABLE invitations (
  id text NOT NULL,
  team_id text NOT NULL,
  email text NOT NULL,
  role text NOT NULL,
  state text DEFAULT 'pending'::text NOT NULL,
  invited_by text NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  expires_at timestamp with time zone NOT NULL,
  accepted_by text,
  accepted_at timestamp with time zone,
  revoked_at timestamp with time zone,
  email_receipt text,
  email_error text,
  CONSTRAINT invitations_email_check CHECK (((char_length(email) >= 3) AND (char_length(email) <= 320))),
  CONSTRAINT invitations_role_check CHECK ((role = ANY (ARRAY['owner'::text, 'member'::text]))),
  CONSTRAINT invitations_state_check CHECK ((state = ANY (ARRAY['pending'::text, 'accepted'::text, 'revoked'::text, 'expired'::text])))
);

CREATE TABLE notification_email_deliveries (
  person_id text NOT NULL,
  audit_id text NOT NULL,
  lease_id text NOT NULL,
  attempts integer NOT NULL,
  due_at timestamp with time zone,
  CONSTRAINT notification_email_deliveries_attempts_check CHECK (((attempts >= 1) AND (attempts <= 4)))
);

CREATE TABLE notification_email_preferences (
  person_id text NOT NULL,
  issuer text NOT NULL,
  subject text NOT NULL,
  enabled_at timestamp with time zone NOT NULL
);

CREATE TABLE notification_rules (
  id text NOT NULL,
  person_id text NOT NULL,
  instance_id text NOT NULL,
  environment text,
  event text NOT NULL,
  enabled boolean NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  active_since timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT notification_rules_event_check CHECK ((event = ANY (ARRAY['deployment-failed'::text, 'app-outage'::text, 'secret-updated'::text])))
);

CREATE TABLE persons (
  id text NOT NULL,
  kind text DEFAULT 'human'::text NOT NULL,
  label text,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT persons_kind_check CHECK ((kind = ANY (ARRAY['human'::text, 'service'::text]))),
  CONSTRAINT persons_label_check CHECK (((label IS NULL) OR (char_length(label) <= 120)))
);

CREATE TABLE plans (
  instance_id text NOT NULL,
  plan_hash text NOT NULL,
  plan jsonb NOT NULL,
  registered_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT plans_plan_hash_check CHECK ((plan_hash ~ '^[0-9a-f]{64}$'::text))
);

CREATE TABLE provider_connections (
  instance_id text NOT NULL,
  tier text NOT NULL,
  workspace_hint text,
  project_external_id text,
  secrets jsonb DEFAULT '[]'::jsonb NOT NULL,
  connected_at timestamp with time zone NOT NULL,
  CONSTRAINT provider_connections_tier_check CHECK ((tier = ANY (ARRAY['managed'::text, 'self-custody'::text])))
);

CREATE TABLE release_artifacts (
  instance_id text NOT NULL,
  service text NOT NULL,
  image text NOT NULL,
  digest text NOT NULL,
  source_ref text,
  version text,
  reported_at timestamp with time zone DEFAULT now() NOT NULL,
  reported_by text NOT NULL,
  CONSTRAINT release_artifacts_digest_check CHECK ((digest ~ '^sha256:[0-9a-f]{64}$'::text)),
  CONSTRAINT release_artifacts_image_check CHECK (((char_length(image) >= 3) AND (char_length(image) <= 300))),
  CONSTRAINT release_artifacts_reported_by_check CHECK (((char_length(reported_by) >= 1) AND (char_length(reported_by) <= 200))),
  CONSTRAINT release_artifacts_service_check CHECK (((char_length(service) >= 1) AND (char_length(service) <= 60))),
  CONSTRAINT release_artifacts_source_ref_check CHECK (((source_ref IS NULL) OR (source_ref ~ '^[0-9a-f]{40}$'::text))),
  CONSTRAINT release_artifacts_version_check CHECK (((version IS NULL) OR ((char_length(version) >= 1) AND (char_length(version) <= 80))))
);

CREATE TABLE repo_connections (
  instance_id text NOT NULL,
  repo text NOT NULL,
  default_branch text NOT NULL,
  action_ref character(40) NOT NULL,
  installed_at timestamp with time zone NOT NULL,
  CONSTRAINT repo_connections_action_ref_check CHECK ((action_ref ~ '^[0-9a-f]{40}$'::text))
);

CREATE TABLE team_members (
  team_id text NOT NULL,
  role text NOT NULL,
  added_at timestamp with time zone DEFAULT now() NOT NULL,
  person_id text NOT NULL,
  CONSTRAINT team_members_role_check CHECK ((role = ANY (ARRAY['owner'::text, 'member'::text])))
);

CREATE TABLE teams (
  id text NOT NULL,
  name text NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT teams_name_check CHECK (((char_length(name) >= 1) AND (char_length(name) <= 120))),
  CONSTRAINT teams_name_slug_check CHECK ((name ~ '^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$'::text))
);

-- Keys and constraints.

ALTER TABLE audit_log ALTER COLUMN seq ADD GENERATED ALWAYS AS IDENTITY (
  SEQUENCE NAME audit_log_seq_seq
  START WITH 1
  INCREMENT BY 1
  NO MINVALUE
  NO MAXVALUE
  CACHE 1
);
ALTER TABLE ONLY attestations
  ADD CONSTRAINT attestations_pkey PRIMARY KEY (dispatch_id);
ALTER TABLE ONLY audit_log
  ADD CONSTRAINT audit_log_pkey PRIMARY KEY (id);
ALTER TABLE ONLY capability_bindings
  ADD CONSTRAINT capability_bindings_consumer_instance_id_capability_provide_key UNIQUE (consumer_instance_id, capability, provider_instance_id, bound_at);
ALTER TABLE ONLY capability_bindings
  ADD CONSTRAINT capability_bindings_pkey PRIMARY KEY (consumer_instance_id, capability);
ALTER TABLE ONLY capability_offers
  ADD CONSTRAINT capability_offers_pkey PRIMARY KEY (instance_id, capability);
ALTER TABLE ONLY capability_shares
  ADD CONSTRAINT capability_shares_pkey PRIMARY KEY (instance_id, capability, to_team_id);
ALTER TABLE ONLY dispatches
  ADD CONSTRAINT dispatches_pkey PRIMARY KEY (id);
ALTER TABLE ONLY hosted_app_checks
  ADD CONSTRAINT hosted_app_checks_pkey PRIMARY KEY (instance_id);
ALTER TABLE ONLY hosted_starters
  ADD CONSTRAINT hosted_starters_pkey PRIMARY KEY (instance_id);
ALTER TABLE ONLY hosted_starters
  ADD CONSTRAINT hosted_starters_project_id_key UNIQUE (project_id);
ALTER TABLE ONLY hub_sign_in
  ADD CONSTRAINT hub_sign_in_pkey PRIMARY KEY (team_id);
ALTER TABLE ONLY identities
  ADD CONSTRAINT identities_pkey PRIMARY KEY (issuer, subject);
ALTER TABLE ONLY identity_client_reservations
  ADD CONSTRAINT identity_client_reservations_pkey PRIMARY KEY (consumer_instance_id, environment);
ALTER TABLE ONLY installation_journals
  ADD CONSTRAINT installation_journals_pkey PRIMARY KEY (id);
ALTER TABLE ONLY instance_environments
  ADD CONSTRAINT instance_environments_pkey PRIMARY KEY (instance_id, environment);
ALTER TABLE ONLY instances
  ADD CONSTRAINT instances_pkey PRIMARY KEY (id);
ALTER TABLE ONLY invitations
  ADD CONSTRAINT invitations_pkey PRIMARY KEY (id);
ALTER TABLE ONLY notification_email_deliveries
  ADD CONSTRAINT notification_email_deliveries_pkey PRIMARY KEY (person_id, audit_id);
ALTER TABLE ONLY notification_email_preferences
  ADD CONSTRAINT notification_email_preferences_pkey PRIMARY KEY (person_id);
ALTER TABLE ONLY notification_rules
  ADD CONSTRAINT notification_rules_person_id_instance_id_environment_event_key UNIQUE NULLS NOT DISTINCT (person_id, instance_id, environment, event);
ALTER TABLE ONLY notification_rules
  ADD CONSTRAINT notification_rules_pkey PRIMARY KEY (id);
ALTER TABLE ONLY persons
  ADD CONSTRAINT persons_pkey PRIMARY KEY (id);
ALTER TABLE ONLY plans
  ADD CONSTRAINT plans_pkey PRIMARY KEY (instance_id);
ALTER TABLE ONLY provider_connections
  ADD CONSTRAINT provider_connections_pkey PRIMARY KEY (instance_id);
ALTER TABLE ONLY release_artifacts
  ADD CONSTRAINT release_artifacts_pkey PRIMARY KEY (instance_id, service);
ALTER TABLE ONLY repo_connections
  ADD CONSTRAINT repo_connections_pkey PRIMARY KEY (instance_id);
ALTER TABLE ONLY team_members
  ADD CONSTRAINT team_members_pkey PRIMARY KEY (team_id, person_id);
ALTER TABLE ONLY teams
  ADD CONSTRAINT teams_pkey PRIMARY KEY (id);

-- References and indexes.

CREATE INDEX attestations_instance_idx ON attestations USING btree (instance_id, finished_at DESC);
CREATE INDEX audit_at_idx ON audit_log USING btree (at DESC);
CREATE UNIQUE INDEX audit_log_seq_key ON audit_log USING btree (seq);
CREATE INDEX audit_log_target_seq_idx ON audit_log USING btree (target, seq DESC);
CREATE INDEX capability_bindings_provider_idx ON capability_bindings USING btree (provider_instance_id, capability);
CREATE INDEX capability_offers_team_idx ON capability_offers USING btree (team_id, capability);
CREATE INDEX capability_shares_target_idx ON capability_shares USING btree (to_team_id, capability);
CREATE INDEX dispatches_instance_idx ON dispatches USING btree (instance_id, issued_at DESC);
CREATE INDEX identities_person_idx ON identities USING btree (person_id);
CREATE UNIQUE INDEX installation_journals_active_name ON installation_journals USING btree (provider, workspace_id, name) WHERE (NOT (document ? 'removedAt'::text));
CREATE INDEX installation_journals_owner ON installation_journals USING btree (team_id, person_id);
CREATE INDEX instance_environments_instance_idx ON instance_environments USING btree (instance_id);
CREATE INDEX instances_team_idx ON instances USING btree (team_id);
CREATE UNIQUE INDEX instances_team_name_key ON instances USING btree (team_id, name);
CREATE INDEX invitations_email_pending_idx ON invitations USING btree (lower(email)) WHERE (state = 'pending'::text);
CREATE UNIQUE INDEX invitations_team_email_pending_key ON invitations USING btree (team_id, lower(email)) WHERE (state = 'pending'::text);
CREATE INDEX invitations_team_idx ON invitations USING btree (team_id, created_at DESC);
CREATE INDEX notification_email_rule_matches ON notification_rules USING btree (instance_id, person_id) WHERE enabled;
CREATE INDEX notification_rules_person ON notification_rules USING btree (person_id, created_at, id);
CREATE INDEX release_artifacts_instance_idx ON release_artifacts USING btree (instance_id, reported_at DESC);
CREATE INDEX team_members_person_idx ON team_members USING btree (person_id);
CREATE UNIQUE INDEX teams_name_key ON teams USING btree (name);
ALTER TABLE ONLY attestations
  ADD CONSTRAINT attestations_dispatch_id_fkey FOREIGN KEY (dispatch_id) REFERENCES dispatches(id) ON DELETE CASCADE;
ALTER TABLE ONLY attestations
  ADD CONSTRAINT attestations_instance_id_fkey FOREIGN KEY (instance_id) REFERENCES instances(id) ON DELETE CASCADE;
ALTER TABLE ONLY capability_bindings
  ADD CONSTRAINT capability_bindings_consumer_instance_id_fkey FOREIGN KEY (consumer_instance_id) REFERENCES instances(id) ON DELETE CASCADE;
ALTER TABLE ONLY capability_bindings
  ADD CONSTRAINT capability_bindings_provider_instance_id_capability_fkey FOREIGN KEY (provider_instance_id, capability) REFERENCES capability_offers(instance_id, capability) ON DELETE RESTRICT;
ALTER TABLE ONLY capability_bindings
  ADD CONSTRAINT capability_bindings_provider_instance_id_fkey FOREIGN KEY (provider_instance_id) REFERENCES instances(id) ON DELETE RESTRICT;
ALTER TABLE ONLY capability_offers
  ADD CONSTRAINT capability_offers_instance_id_fkey FOREIGN KEY (instance_id) REFERENCES instances(id) ON DELETE CASCADE;
ALTER TABLE ONLY capability_offers
  ADD CONSTRAINT capability_offers_team_id_fkey FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE CASCADE;
ALTER TABLE ONLY capability_shares
  ADD CONSTRAINT capability_shares_instance_id_capability_fkey FOREIGN KEY (instance_id, capability) REFERENCES capability_offers(instance_id, capability) ON DELETE CASCADE;
ALTER TABLE ONLY dispatches
  ADD CONSTRAINT dispatches_instance_id_fkey FOREIGN KEY (instance_id) REFERENCES instances(id) ON DELETE CASCADE;
ALTER TABLE ONLY hosted_app_checks
  ADD CONSTRAINT hosted_app_checks_instance_id_fkey FOREIGN KEY (instance_id) REFERENCES hosted_starters(instance_id) ON DELETE CASCADE;
ALTER TABLE ONLY hosted_starters
  ADD CONSTRAINT hosted_starters_instance_id_fkey FOREIGN KEY (instance_id) REFERENCES instances(id) ON DELETE CASCADE;
ALTER TABLE ONLY hub_sign_in
  ADD CONSTRAINT hub_sign_in_team_id_fkey FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE CASCADE;
ALTER TABLE ONLY identities
  ADD CONSTRAINT identities_person_id_fkey FOREIGN KEY (person_id) REFERENCES persons(id) ON DELETE CASCADE;
ALTER TABLE ONLY identity_client_reservations
  ADD CONSTRAINT identity_client_reservations_consumer_instance_id_capabili_fkey FOREIGN KEY (consumer_instance_id, capability, provider_instance_id, bound_at) REFERENCES capability_bindings(consumer_instance_id, capability, provider_instance_id, bound_at) ON UPDATE RESTRICT ON DELETE RESTRICT;
ALTER TABLE ONLY installation_journals
  ADD CONSTRAINT installation_journals_person_id_fkey FOREIGN KEY (person_id) REFERENCES persons(id) ON DELETE CASCADE;
ALTER TABLE ONLY installation_journals
  ADD CONSTRAINT installation_journals_team_id_fkey FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE CASCADE;
ALTER TABLE ONLY instance_environments
  ADD CONSTRAINT instance_environments_instance_id_fkey FOREIGN KEY (instance_id) REFERENCES instances(id) ON DELETE CASCADE;
ALTER TABLE ONLY instances
  ADD CONSTRAINT instances_team_id_fkey FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE CASCADE;
ALTER TABLE ONLY invitations
  ADD CONSTRAINT invitations_accepted_by_fkey FOREIGN KEY (accepted_by) REFERENCES persons(id) ON DELETE SET NULL;
ALTER TABLE ONLY invitations
  ADD CONSTRAINT invitations_invited_by_fkey FOREIGN KEY (invited_by) REFERENCES persons(id) ON DELETE CASCADE;
ALTER TABLE ONLY invitations
  ADD CONSTRAINT invitations_team_id_fkey FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE CASCADE;
ALTER TABLE ONLY notification_email_deliveries
  ADD CONSTRAINT notification_email_deliveries_audit_id_fkey FOREIGN KEY (audit_id) REFERENCES audit_log(id) ON DELETE CASCADE;
ALTER TABLE ONLY notification_email_deliveries
  ADD CONSTRAINT notification_email_deliveries_person_id_fkey FOREIGN KEY (person_id) REFERENCES persons(id) ON DELETE CASCADE;
ALTER TABLE ONLY notification_email_preferences
  ADD CONSTRAINT notification_email_preferences_issuer_subject_fkey FOREIGN KEY (issuer, subject) REFERENCES identities(issuer, subject) ON DELETE CASCADE;
ALTER TABLE ONLY notification_email_preferences
  ADD CONSTRAINT notification_email_preferences_person_id_fkey FOREIGN KEY (person_id) REFERENCES persons(id) ON DELETE CASCADE;
ALTER TABLE ONLY notification_rules
  ADD CONSTRAINT notification_rules_instance_id_fkey FOREIGN KEY (instance_id) REFERENCES instances(id) ON DELETE CASCADE;
ALTER TABLE ONLY notification_rules
  ADD CONSTRAINT notification_rules_person_id_fkey FOREIGN KEY (person_id) REFERENCES persons(id) ON DELETE CASCADE;
ALTER TABLE ONLY plans
  ADD CONSTRAINT plans_instance_id_fkey FOREIGN KEY (instance_id) REFERENCES instances(id) ON DELETE CASCADE;
ALTER TABLE ONLY provider_connections
  ADD CONSTRAINT provider_connections_instance_id_fkey FOREIGN KEY (instance_id) REFERENCES instances(id) ON DELETE CASCADE;
ALTER TABLE ONLY release_artifacts
  ADD CONSTRAINT release_artifacts_instance_id_fkey FOREIGN KEY (instance_id) REFERENCES instances(id) ON DELETE CASCADE;
ALTER TABLE ONLY repo_connections
  ADD CONSTRAINT repo_connections_instance_id_fkey FOREIGN KEY (instance_id) REFERENCES instances(id) ON DELETE CASCADE;
ALTER TABLE ONLY team_members
  ADD CONSTRAINT team_members_person_fkey FOREIGN KEY (person_id) REFERENCES persons(id) ON DELETE CASCADE;
ALTER TABLE ONLY team_members
  ADD CONSTRAINT team_members_team_id_fkey FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE CASCADE;
