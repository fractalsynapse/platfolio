ALTER TABLE app_deployments ADD COLUMN action text NOT NULL DEFAULT 'deploy' CHECK (action IN ('deploy', 'redeploy'));
UPDATE app_deployments SET document = document || '{"action":"deploy"}'::jsonb;
ALTER TABLE app_deployments ALTER COLUMN action DROP DEFAULT;

DROP INDEX app_first_deployment;
CREATE UNIQUE INDEX app_first_deployment ON app_deployments (app_id, environment)
  WHERE action = 'deploy' AND state <> 'cancelled';
CREATE UNIQUE INDEX app_deployment_in_progress ON app_deployments (app_id, environment)
  WHERE state IN ('queued', 'applying', 'uncertain');
CREATE INDEX app_deployment_latest ON app_deployments (app_id, environment, created_at DESC, id DESC)
  WHERE state = 'succeeded';
