CREATE TABLE marketplace_pilot_orders (
  scope text PRIMARY KEY,
  order_id uuid NOT NULL REFERENCES marketplace_orders(id),
  reserved_at timestamptz NOT NULL DEFAULT now()
);
