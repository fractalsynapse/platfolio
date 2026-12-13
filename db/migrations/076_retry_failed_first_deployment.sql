-- Keep failed deploys in history and let an approved replacement reserve the environment.
DROP INDEX app_first_deployment;
CREATE UNIQUE INDEX app_first_deployment ON app_deployments (app_id, environment)
  WHERE action = 'deploy' AND state NOT IN ('cancelled', 'failed') AND NOT (document ? 'previous');
