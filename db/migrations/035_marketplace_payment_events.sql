ALTER TABLE marketplace_orders ADD COLUMN provider_scope text;

CREATE TABLE marketplace_payment_events (
  scope text NOT NULL,
  event_id text NOT NULL,
  resource text NOT NULL CHECK (resource IN ('session', 'payment')),
  reference text NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  available_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  last_error text,
  PRIMARY KEY (scope, event_id)
);

CREATE INDEX marketplace_payment_events_pending ON marketplace_payment_events (scope, available_at)
  WHERE completed_at IS NULL;
