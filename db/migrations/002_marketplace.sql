-- Releases, acquisition, orders, and paid development capacity.

CREATE TABLE development_allocations (
  scope text NOT NULL,
  invoice_ref text NOT NULL,
  id uuid NOT NULL,
  credits integer NOT NULL,
  state text NOT NULL,
  CONSTRAINT development_allocations_credits_check CHECK ((credits >= 0)),
  CONSTRAINT development_allocations_state_check CHECK ((state = ANY (ARRAY['active'::text, 'recorded'::text])))
);

CREATE TABLE development_contributors (
  team_id text NOT NULL,
  project_id text NOT NULL,
  profile jsonb NOT NULL
);

CREATE TABLE development_periods (
  subscription_id uuid NOT NULL,
  scope text NOT NULL,
  team_id text NOT NULL,
  project_id text NOT NULL,
  invoice_ref text NOT NULL,
  cycle_start timestamp with time zone NOT NULL,
  payment text NOT NULL,
  record jsonb NOT NULL,
  CONSTRAINT development_periods_payment_check CHECK ((payment = ANY (ARRAY['unpaid'::text, 'paid'::text, 'refunded'::text])))
);

CREATE TABLE development_prices (
  scope text NOT NULL,
  project_id text NOT NULL,
  stripe_price_id text NOT NULL,
  plan_id text NOT NULL,
  record jsonb NOT NULL
);

CREATE TABLE development_subscriptions (
  id uuid NOT NULL,
  team_id text NOT NULL,
  project_id text NOT NULL,
  scope text NOT NULL,
  created_at timestamp with time zone NOT NULL,
  status text NOT NULL,
  record jsonb NOT NULL,
  CONSTRAINT development_subscriptions_status_check CHECK ((status = ANY (ARRAY['checkout'::text, 'scheduled'::text, 'active'::text, 'past-due'::text, 'canceled'::text])))
);

CREATE TABLE marketplace_checkout_requests (
  buyer_team_id text NOT NULL,
  request_id uuid NOT NULL,
  request jsonb NOT NULL,
  order_id uuid NOT NULL
);

CREATE TABLE marketplace_links (
  installation_id uuid NOT NULL,
  team_id text NOT NULL,
  disconnected boolean DEFAULT false NOT NULL,
  enrollment_digest text,
  enrollment_expires_at timestamp with time zone,
  registry_digest text,
  CONSTRAINT marketplace_links_check CHECK (((enrollment_digest IS NULL) = (enrollment_expires_at IS NULL))),
  CONSTRAINT marketplace_links_check1 CHECK (((enrollment_digest IS NULL) OR (registry_digest IS NULL)))
);

CREATE TABLE marketplace_maintenance (
  platform_id text NOT NULL,
  buyer_team_id text NOT NULL,
  eligible_through timestamp with time zone NOT NULL
);

CREATE TABLE marketplace_offer_revisions (
  offer_id uuid NOT NULL,
  revision integer NOT NULL,
  terms jsonb NOT NULL,
  CONSTRAINT marketplace_offer_revisions_revision_check CHECK ((revision > 0))
);

CREATE TABLE marketplace_offers (
  id uuid NOT NULL,
  seller_team_id text NOT NULL,
  target jsonb NOT NULL,
  project_id text GENERATED ALWAYS AS (COALESCE((target ->> 'projectId'::text), ((target -> 'release'::text) ->> 'platformId'::text))) STORED NOT NULL
);

CREATE TABLE marketplace_orders (
  record jsonb NOT NULL,
  id uuid GENERATED ALWAYS AS (((record ->> 'id'::text))::uuid) STORED NOT NULL,
  buyer_team_id text GENERATED ALWAYS AS ((record ->> 'buyerTeamId'::text)) STORED NOT NULL,
  kind text GENERATED ALWAYS AS ((record #>> '{quote,offer,kind}'::text[])) STORED NOT NULL,
  project_id text GENERATED ALWAYS AS (COALESCE((record #>> '{quote,offer,projectId}'::text[]), (record #>> '{quote,offer,release,platformId}'::text[]))) STORED NOT NULL,
  open_attempt boolean GENERATED ALWAYS AS ((((record ->> 'payment'::text) = 'awaiting-payment'::text) OR (((record ->> 'payment'::text) = ANY (ARRAY['paid'::text, 'partially-refunded'::text, 'refund-pending'::text])) AND ((record #>> '{fulfillment,state}'::text[]) = 'pending'::text)))) STORED NOT NULL,
  session_ref text,
  payment_ref text,
  provider_scope text
);

CREATE TABLE marketplace_payment_events (
  scope text NOT NULL,
  event_id text NOT NULL,
  resource text NOT NULL,
  reference text NOT NULL,
  attempts integer DEFAULT 0 NOT NULL,
  available_at timestamp with time zone DEFAULT now() NOT NULL,
  completed_at timestamp with time zone,
  last_error text,
  billing_resource text,
  CONSTRAINT marketplace_payment_events_check CHECK ((((resource = 'payment'::text) AND (billing_resource = ANY (ARRAY['invoice'::text, 'subscription'::text]))) OR (billing_resource IS NULL))),
  CONSTRAINT marketplace_payment_events_resource_check CHECK ((resource = ANY (ARRAY['session'::text, 'payment'::text])))
);

CREATE TABLE marketplace_pilot_orders (
  scope text NOT NULL,
  order_id uuid NOT NULL,
  reserved_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE marketplace_platform_acquisitions (
  team_id text NOT NULL,
  platform_id text NOT NULL,
  version text NOT NULL,
  descriptor_digest text NOT NULL,
  id text NOT NULL,
  acquired_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT marketplace_platform_acquisitions_descriptor_digest_check CHECK ((descriptor_digest ~ '^[a-f0-9]{64}$'::text))
);

CREATE TABLE marketplace_platform_releases (
  platform_id text NOT NULL,
  version text NOT NULL,
  descriptor jsonb NOT NULL,
  CONSTRAINT marketplace_platform_releases_check CHECK ((NOT ((descriptor ->> 'platformId'::text) IS DISTINCT FROM platform_id))),
  CONSTRAINT marketplace_platform_releases_check1 CHECK ((NOT ((descriptor ->> 'version'::text) IS DISTINCT FROM version)))
);

CREATE TABLE marketplace_platforms (
  id text NOT NULL,
  variant text NOT NULL,
  legacy_template text,
  publisher_team_id text,
  slug text,
  title text,
  CONSTRAINT marketplace_platforms_check CHECK ((((legacy_template IS NOT NULL) AND (publisher_team_id IS NULL) AND (slug IS NULL) AND (title IS NULL)) OR ((legacy_template IS NULL) AND (publisher_team_id IS NOT NULL) AND (slug IS NOT NULL) AND (title IS NOT NULL)))),
  CONSTRAINT marketplace_platforms_variant_check CHECK ((variant = ANY (ARRAY['starter-template'::text, 'shared-service'::text, 'hosted-application'::text])))
);

CREATE VIEW marketplace_purchased_benefits AS
 SELECT id AS order_id,
  buyer_team_id,
  kind,
  project_id,
  ((record #>> '{fulfillment,through}'::text[]))::timestamp with time zone AS through
   FROM marketplace_orders
  WHERE (((record #>> '{fulfillment,state}'::text[]) = 'fulfilled'::text) AND ((record ->> 'payment'::text) <> 'refunded'::text));

CREATE TABLE marketplace_recovery_checkpoints (
  id uuid NOT NULL,
  instance_id text NOT NULL,
  backup_id text NOT NULL,
  recorded_at timestamp with time zone NOT NULL,
  checkpoint jsonb NOT NULL
);

CREATE TABLE marketplace_release_pins (
  instance_id text NOT NULL,
  environment text NOT NULL,
  evidence jsonb NOT NULL,
  CONSTRAINT marketplace_release_pins_environment_check CHECK ((environment = ANY (ARRAY['staging'::text, 'production'::text])))
);

CREATE TABLE marketplace_release_updates (
  id uuid NOT NULL,
  instance_id text NOT NULL,
  environment text NOT NULL,
  idempotency_key uuid NOT NULL,
  record jsonb NOT NULL,
  CONSTRAINT marketplace_release_updates_environment_check CHECK ((environment = ANY (ARRAY['staging'::text, 'production'::text])))
);

CREATE TABLE marketplace_releases (
  template text NOT NULL,
  version text NOT NULL,
  revision text NOT NULL,
  installer text NOT NULL,
  image text
);

CREATE TABLE marketplace_sellers (
  team_id text NOT NULL,
  scope text NOT NULL,
  enabled boolean NOT NULL
);

-- Keys and constraints.

ALTER TABLE ONLY development_allocations
  ADD CONSTRAINT development_allocations_pkey PRIMARY KEY (scope, invoice_ref, id);
ALTER TABLE ONLY development_contributors
  ADD CONSTRAINT development_contributors_pkey PRIMARY KEY (team_id, project_id);
ALTER TABLE ONLY development_periods
  ADD CONSTRAINT development_periods_pkey PRIMARY KEY (scope, invoice_ref);
ALTER TABLE ONLY development_periods
  ADD CONSTRAINT development_periods_team_id_project_id_cycle_start_key UNIQUE (team_id, project_id, cycle_start);
ALTER TABLE ONLY development_prices
  ADD CONSTRAINT development_prices_pkey PRIMARY KEY (scope, project_id, stripe_price_id);
ALTER TABLE ONLY development_prices
  ADD CONSTRAINT development_prices_scope_project_id_plan_id_key UNIQUE (scope, project_id, plan_id);
ALTER TABLE ONLY development_subscriptions
  ADD CONSTRAINT development_subscriptions_id_scope_team_id_project_id_key UNIQUE (id, scope, team_id, project_id);
ALTER TABLE ONLY development_subscriptions
  ADD CONSTRAINT development_subscriptions_pkey PRIMARY KEY (id);
ALTER TABLE ONLY marketplace_checkout_requests
  ADD CONSTRAINT marketplace_checkout_requests_pkey PRIMARY KEY (buyer_team_id, request_id);
ALTER TABLE ONLY marketplace_links
  ADD CONSTRAINT marketplace_links_pkey PRIMARY KEY (installation_id);
ALTER TABLE ONLY marketplace_maintenance
  ADD CONSTRAINT marketplace_maintenance_pkey PRIMARY KEY (platform_id, buyer_team_id);
ALTER TABLE ONLY marketplace_offer_revisions
  ADD CONSTRAINT marketplace_offer_revisions_pkey PRIMARY KEY (offer_id, revision);
ALTER TABLE ONLY marketplace_offers
  ADD CONSTRAINT marketplace_offers_pkey PRIMARY KEY (id);
ALTER TABLE ONLY marketplace_orders
  ADD CONSTRAINT marketplace_orders_buyer_team_id_id_key UNIQUE (buyer_team_id, id);
ALTER TABLE ONLY marketplace_orders
  ADD CONSTRAINT marketplace_orders_pkey PRIMARY KEY (id);
ALTER TABLE ONLY marketplace_payment_events
  ADD CONSTRAINT marketplace_payment_events_pkey PRIMARY KEY (scope, event_id);
ALTER TABLE ONLY marketplace_pilot_orders
  ADD CONSTRAINT marketplace_pilot_orders_pkey PRIMARY KEY (scope);
ALTER TABLE ONLY marketplace_platform_acquisitions
  ADD CONSTRAINT marketplace_platform_acquisitions_id_key UNIQUE (id);
ALTER TABLE ONLY marketplace_platform_acquisitions
  ADD CONSTRAINT marketplace_platform_acquisitions_pkey PRIMARY KEY (team_id, platform_id, version);
ALTER TABLE ONLY marketplace_platform_releases
  ADD CONSTRAINT marketplace_platform_releases_pkey PRIMARY KEY (platform_id, version);
ALTER TABLE ONLY marketplace_platforms
  ADD CONSTRAINT marketplace_platforms_legacy_template_key UNIQUE (legacy_template);
ALTER TABLE ONLY marketplace_platforms
  ADD CONSTRAINT marketplace_platforms_pkey PRIMARY KEY (id);
ALTER TABLE ONLY marketplace_platforms
  ADD CONSTRAINT marketplace_platforms_publisher_team_id_slug_key UNIQUE (publisher_team_id, slug);
ALTER TABLE ONLY marketplace_recovery_checkpoints
  ADD CONSTRAINT marketplace_recovery_checkpoints_instance_id_backup_id_key UNIQUE (instance_id, backup_id);
ALTER TABLE ONLY marketplace_recovery_checkpoints
  ADD CONSTRAINT marketplace_recovery_checkpoints_pkey PRIMARY KEY (id);
ALTER TABLE ONLY marketplace_release_pins
  ADD CONSTRAINT marketplace_release_pins_pkey PRIMARY KEY (instance_id, environment);
ALTER TABLE ONLY marketplace_release_updates
  ADD CONSTRAINT marketplace_release_updates_instance_id_idempotency_key_key UNIQUE (instance_id, idempotency_key);
ALTER TABLE ONLY marketplace_release_updates
  ADD CONSTRAINT marketplace_release_updates_pkey PRIMARY KEY (id);
ALTER TABLE ONLY marketplace_releases
  ADD CONSTRAINT marketplace_releases_pkey PRIMARY KEY (template, version);
ALTER TABLE ONLY marketplace_sellers
  ADD CONSTRAINT marketplace_sellers_pkey PRIMARY KEY (team_id);
ALTER TABLE ONLY marketplace_sellers
  ADD CONSTRAINT marketplace_sellers_scope_key UNIQUE (scope);

-- References and indexes.

-- Identifiers used by the retained first-party release ingress during the gateway cutover.
INSERT INTO marketplace_platforms (id, variant, legacy_template) VALUES
  ('platfolio.shared-identity', 'shared-service', 'shared-identity'),
  ('platfolio.starter-web', 'starter-template', 'starter-web'),
  ('platfolio.starter-worker', 'starter-template', 'starter-worker');


CREATE INDEX development_subscriptions_for_team ON development_subscriptions USING btree (team_id, project_id, created_at DESC);
CREATE UNIQUE INDEX development_subscriptions_one_open ON development_subscriptions USING btree (team_id, project_id) WHERE (status <> 'canceled'::text);
CREATE INDEX marketplace_offers_project ON marketplace_offers USING btree (project_id, id);
CREATE INDEX marketplace_orders_buyer_project ON marketplace_orders USING btree (buyer_team_id, kind, project_id);
CREATE INDEX marketplace_orders_connected_seller ON marketplace_orders USING btree (((record #>> '{quote,sellerTeamId}'::text[])), ((record ->> 'createdAt'::text)) DESC, id DESC) WHERE (record ? 'connectFeeMinor'::text);
CREATE UNIQUE INDEX marketplace_orders_one_open ON marketplace_orders USING btree (buyer_team_id, kind, project_id) WHERE open_attempt;
CREATE UNIQUE INDEX marketplace_orders_scope_payment ON marketplace_orders USING btree (provider_scope, payment_ref) NULLS NOT DISTINCT WHERE (payment_ref IS NOT NULL);
CREATE UNIQUE INDEX marketplace_orders_scope_session ON marketplace_orders USING btree (provider_scope, session_ref) NULLS NOT DISTINCT WHERE (session_ref IS NOT NULL);
CREATE INDEX marketplace_payment_events_pending ON marketplace_payment_events USING btree (scope, available_at) WHERE (completed_at IS NULL);
CREATE INDEX marketplace_recovery_checkpoints_instance ON marketplace_recovery_checkpoints USING btree (instance_id, recorded_at DESC, id DESC);
CREATE UNIQUE INDEX marketplace_release_updates_pending ON marketplace_release_updates USING btree (instance_id, environment) WHERE ((((record -> 'operation'::text) ->> 'state'::text) = 'recorded'::text) AND (NOT ((record -> 'operation'::text) ? 'cancelledAt'::text)));
ALTER TABLE ONLY development_allocations
  ADD CONSTRAINT development_allocations_scope_invoice_ref_fkey FOREIGN KEY (scope, invoice_ref) REFERENCES development_periods(scope, invoice_ref);
ALTER TABLE ONLY development_contributors
  ADD CONSTRAINT development_contributors_team_id_fkey FOREIGN KEY (team_id) REFERENCES teams(id);
ALTER TABLE ONLY development_periods
  ADD CONSTRAINT development_periods_subscription_id_scope_team_id_project__fkey FOREIGN KEY (subscription_id, scope, team_id, project_id) REFERENCES development_subscriptions(id, scope, team_id, project_id);
ALTER TABLE ONLY development_subscriptions
  ADD CONSTRAINT development_subscriptions_team_id_fkey FOREIGN KEY (team_id) REFERENCES teams(id);
ALTER TABLE ONLY marketplace_checkout_requests
  ADD CONSTRAINT marketplace_checkout_requests_buyer_team_id_order_id_fkey FOREIGN KEY (buyer_team_id, order_id) REFERENCES marketplace_orders(buyer_team_id, id);
ALTER TABLE ONLY marketplace_links
  ADD CONSTRAINT marketplace_links_team_id_fkey FOREIGN KEY (team_id) REFERENCES teams(id);
ALTER TABLE ONLY marketplace_maintenance
  ADD CONSTRAINT marketplace_maintenance_buyer_team_id_fkey FOREIGN KEY (buyer_team_id) REFERENCES teams(id);
ALTER TABLE ONLY marketplace_maintenance
  ADD CONSTRAINT marketplace_maintenance_platform_id_fkey FOREIGN KEY (platform_id) REFERENCES marketplace_platforms(id);
ALTER TABLE ONLY marketplace_offer_revisions
  ADD CONSTRAINT marketplace_offer_revisions_offer_id_fkey FOREIGN KEY (offer_id) REFERENCES marketplace_offers(id);
ALTER TABLE ONLY marketplace_offers
  ADD CONSTRAINT marketplace_offers_seller_team_id_fkey FOREIGN KEY (seller_team_id) REFERENCES teams(id);
ALTER TABLE ONLY marketplace_orders
  ADD CONSTRAINT marketplace_orders_buyer_team_id_fkey FOREIGN KEY (buyer_team_id) REFERENCES teams(id);
ALTER TABLE ONLY marketplace_pilot_orders
  ADD CONSTRAINT marketplace_pilot_orders_order_id_fkey FOREIGN KEY (order_id) REFERENCES marketplace_orders(id);
ALTER TABLE ONLY marketplace_platform_acquisitions
  ADD CONSTRAINT marketplace_platform_acquisitions_platform_id_fkey FOREIGN KEY (platform_id) REFERENCES marketplace_platforms(id);
ALTER TABLE ONLY marketplace_platform_acquisitions
  ADD CONSTRAINT marketplace_platform_acquisitions_team_id_fkey FOREIGN KEY (team_id) REFERENCES teams(id);
ALTER TABLE ONLY marketplace_platform_releases
  ADD CONSTRAINT marketplace_platform_releases_platform_id_fkey FOREIGN KEY (platform_id) REFERENCES marketplace_platforms(id);
ALTER TABLE ONLY marketplace_platforms
  ADD CONSTRAINT marketplace_platforms_publisher_team_id_fkey FOREIGN KEY (publisher_team_id) REFERENCES teams(id);
ALTER TABLE ONLY marketplace_recovery_checkpoints
  ADD CONSTRAINT marketplace_recovery_checkpoints_instance_id_fkey FOREIGN KEY (instance_id) REFERENCES instances(id) ON DELETE CASCADE;
ALTER TABLE ONLY marketplace_release_pins
  ADD CONSTRAINT marketplace_release_pins_instance_id_fkey FOREIGN KEY (instance_id) REFERENCES instances(id) ON DELETE CASCADE;
ALTER TABLE ONLY marketplace_release_updates
  ADD CONSTRAINT marketplace_release_updates_instance_id_fkey FOREIGN KEY (instance_id) REFERENCES instances(id) ON DELETE CASCADE;
ALTER TABLE ONLY marketplace_releases
  ADD CONSTRAINT marketplace_releases_legacy_platform_fkey FOREIGN KEY (template) REFERENCES marketplace_platforms(legacy_template);
ALTER TABLE ONLY marketplace_sellers
  ADD CONSTRAINT marketplace_sellers_team_id_fkey FOREIGN KEY (team_id) REFERENCES teams(id);
