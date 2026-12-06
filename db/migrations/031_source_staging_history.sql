DROP INDEX app_first_deployment;
CREATE UNIQUE INDEX app_first_deployment ON app_deployments (app_id, environment)
  WHERE action = 'deploy' AND state <> 'cancelled' AND NOT (document ? 'previous');
