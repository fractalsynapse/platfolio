-- Supports owner-scoped newest-first order history and cursor seek.
CREATE INDEX marketplace_orders_buyer_history
  ON marketplace_orders (buyer_team_id, (record ->> 'createdAt') DESC, id DESC);
