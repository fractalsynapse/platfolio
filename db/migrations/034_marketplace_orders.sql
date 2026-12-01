CREATE TABLE marketplace_orders (
  record jsonb NOT NULL,
  id uuid GENERATED ALWAYS AS ((record ->> 'id')::uuid) STORED PRIMARY KEY,
  buyer_team_id text GENERATED ALWAYS AS (record ->> 'buyerTeamId') STORED NOT NULL REFERENCES teams(id),
  kind text GENERATED ALWAYS AS (record #>> '{quote,offer,kind}') STORED NOT NULL,
  project_id text GENERATED ALWAYS AS (coalesce(record #>> '{quote,offer,projectId}', record #>> '{quote,offer,release,platformId}')) STORED NOT NULL,
  open_attempt boolean GENERATED ALWAYS AS (record ->> 'payment' = 'awaiting-payment'
    OR (record ->> 'payment' IN ('paid', 'partially-refunded', 'refund-pending') AND record #>> '{fulfillment,state}' = 'pending')) STORED NOT NULL,
  session_ref text UNIQUE,
  payment_ref text UNIQUE,
  UNIQUE (buyer_team_id, id)
);

CREATE INDEX marketplace_orders_buyer_project ON marketplace_orders (buyer_team_id, kind, project_id);

CREATE UNIQUE INDEX marketplace_orders_one_open ON marketplace_orders (buyer_team_id, kind, project_id)
  WHERE open_attempt;

CREATE TABLE marketplace_checkout_requests (
  buyer_team_id text NOT NULL,
  request_id uuid NOT NULL,
  request jsonb NOT NULL,
  order_id uuid NOT NULL,
  PRIMARY KEY (buyer_team_id, request_id),
  FOREIGN KEY (buyer_team_id, order_id) REFERENCES marketplace_orders(buyer_team_id, id)
);

CREATE VIEW marketplace_purchased_benefits AS
  SELECT id AS order_id, buyer_team_id, kind, project_id, (record #>> '{fulfillment,through}')::timestamptz AS through
  FROM marketplace_orders
  WHERE record #>> '{fulfillment,state}' = 'fulfilled' AND record ->> 'payment' <> 'refunded';
