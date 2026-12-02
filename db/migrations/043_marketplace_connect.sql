CREATE TABLE marketplace_sellers (
  team_id text PRIMARY KEY REFERENCES teams(id),
  scope text NOT NULL UNIQUE,
  enabled boolean NOT NULL
);

CREATE INDEX marketplace_orders_connected_seller
ON marketplace_orders ((record #>> '{quote,sellerTeamId}'), (record ->> 'createdAt') DESC, id DESC)
WHERE record ? 'connectFeeMinor';

ALTER TABLE marketplace_orders DROP CONSTRAINT marketplace_orders_session_ref_key,
  DROP CONSTRAINT marketplace_orders_payment_ref_key;
CREATE UNIQUE INDEX marketplace_orders_scope_session ON marketplace_orders (provider_scope, session_ref)
  NULLS NOT DISTINCT WHERE session_ref IS NOT NULL;
CREATE UNIQUE INDEX marketplace_orders_scope_payment ON marketplace_orders (provider_scope, payment_ref)
  NULLS NOT DISTINCT WHERE payment_ref IS NOT NULL;
