CREATE TABLE marketplace_coverage_invoices (
  scope text NOT NULL,
  invoice_ref text NOT NULL,
  team_id text NOT NULL,
  order_id uuid NOT NULL,
  period_start timestamptz NOT NULL,
  record jsonb NOT NULL CHECK (jsonb_typeof(record) = 'object'),
  PRIMARY KEY (scope, invoice_ref),
  FOREIGN KEY (team_id, order_id) REFERENCES marketplace_orders(buyer_team_id, id)
);
CREATE INDEX marketplace_coverage_invoices_order
  ON marketplace_coverage_invoices (team_id, order_id, period_start DESC, invoice_ref DESC);

CREATE OR REPLACE VIEW marketplace_purchased_benefits AS
SELECT id AS order_id, buyer_team_id, kind, project_id,
  (CASE WHEN record #>> '{quote,offer,coverageInterval}' = 'month'
    THEN record #>> '{renewal,paidThrough}' ELSE record #>> '{fulfillment,through}' END)::timestamptz AS through
FROM marketplace_orders
WHERE record #>> '{fulfillment,state}' = 'fulfilled'
  AND record ->> 'payment' <> 'refunded'
  AND record #>> '{quote,offer,releaseAccessOnly}' IS DISTINCT FROM 'true';
