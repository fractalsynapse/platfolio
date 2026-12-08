-- A first attempt can prepare the reviewed services and then stop for an owner to place secrets.
-- Keep that evidence while allowing a fresh review to become the first deployment.
DROP INDEX app_first_deployment;
CREATE UNIQUE INDEX app_first_deployment ON app_deployments (app_id, environment)
  WHERE action = 'deploy' AND state <> 'cancelled' AND NOT (document ? 'previous')
    AND (state <> 'failed' OR document->>'reason' IS DISTINCT FROM 'secret_required');
