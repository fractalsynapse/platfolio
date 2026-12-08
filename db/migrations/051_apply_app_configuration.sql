ALTER TABLE app_deployments DROP CONSTRAINT app_deployments_action_check;
ALTER TABLE app_deployments ADD CONSTRAINT app_deployments_action_check
  CHECK (action IN ('deploy', 'redeploy', 'apply_configuration', 'stage_release', 'promote_release', 'rollback_images', 'restore', 'stop_keep_data', 'resume', 'remove'));
