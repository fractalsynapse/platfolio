CREATE TABLE development_prices (
  scope text NOT NULL,
  project_id text NOT NULL,
  stripe_price_id text NOT NULL,
  plan_id text NOT NULL,
  record jsonb NOT NULL,
  PRIMARY KEY (scope, project_id, stripe_price_id),
  UNIQUE (scope, project_id, plan_id)
);

CREATE TABLE development_subscriptions (
  id uuid PRIMARY KEY,
  team_id text NOT NULL REFERENCES teams(id),
  project_id text NOT NULL,
  scope text NOT NULL,
  created_at timestamptz NOT NULL,
  status text NOT NULL CHECK (status IN ('checkout', 'scheduled', 'active', 'past-due', 'canceled')),
  record jsonb NOT NULL,
  UNIQUE (id, scope, team_id, project_id)
);

CREATE UNIQUE INDEX development_subscriptions_one_open
  ON development_subscriptions (team_id, project_id) WHERE status <> 'canceled';

CREATE INDEX development_subscriptions_for_team ON development_subscriptions (team_id, project_id, created_at DESC);

CREATE TABLE development_periods (
  subscription_id uuid NOT NULL,
  scope text NOT NULL,
  team_id text NOT NULL,
  project_id text NOT NULL,
  invoice_ref text NOT NULL,
  cycle_start timestamptz NOT NULL,
  payment text NOT NULL CHECK (payment IN ('unpaid', 'paid', 'refunded')),
  record jsonb NOT NULL,
  PRIMARY KEY (scope, invoice_ref),
  UNIQUE (team_id, project_id, cycle_start),
  FOREIGN KEY (subscription_id, scope, team_id, project_id) REFERENCES development_subscriptions (id, scope, team_id, project_id)
);

CREATE TABLE development_allocations (
  scope text NOT NULL,
  invoice_ref text NOT NULL,
  id uuid NOT NULL,
  credits integer NOT NULL CHECK (credits >= 0),
  state text NOT NULL CHECK (state IN ('active', 'recorded')),
  PRIMARY KEY (scope, invoice_ref, id),
  FOREIGN KEY (scope, invoice_ref) REFERENCES development_periods (scope, invoice_ref)
);

CREATE TABLE development_contributors (
  team_id text NOT NULL REFERENCES teams(id),
  project_id text NOT NULL,
  profile jsonb NOT NULL,
  PRIMARY KEY (team_id, project_id)
);

ALTER TABLE marketplace_payment_events ADD COLUMN billing_resource text
  CHECK (resource = 'payment' AND billing_resource IN ('invoice', 'subscription') OR billing_resource IS NULL);
