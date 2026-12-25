CREATE OR REPLACE VIEW marketplace_purchased_benefits AS
SELECT id AS order_id, buyer_team_id, kind, project_id,
  (record #>> '{fulfillment,through}')::timestamptz AS through
FROM marketplace_orders
WHERE record #>> '{fulfillment,state}' = 'fulfilled'
  AND record ->> 'payment' <> 'refunded'
  AND record #>> '{quote,offer,releaseAccessOnly}' IS DISTINCT FROM 'true';
