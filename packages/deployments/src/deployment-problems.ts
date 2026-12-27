import type { components } from '@platfolio/api-contract/product-types';
import type { AppDeploymentRecord as Record } from '../../contracts/src/app-deployment.ts';
import { needsCheckpoint } from './image-rollback.ts';

type Operation = components['schemas']['Operation'];

export const deploymentProblems = {
  settings_changed: { label: 'Deployment settings changed',
    message: 'The source or saved hosting settings changed. Review the current configuration before applying.' },
  connection_changed: { label: 'Railway connection changed',
    message: 'Reconnect the reviewed Railway workspace before resuming this deployment.' },
  unconfirmed: { label: 'Railway result is unconfirmed',
    message: 'Railway has not confirmed the result. Refresh or retry the saved operation to check provider state.' },
  runtime: { label: 'Running images could not be verified',
    message: 'Railway did not confirm every planned service running on its exact image. Check the services and retry.' },
  secret_required: { label: 'Required secrets are missing',
    message: 'Set the required secrets in Configuration, then review and apply the deployment again.' },
  pin_changed: { label: 'The applied deployment changed',
    message: 'The applied deployment changed. Review the current pin before requesting another change.' },
  volume_changed: { label: 'Storage attachment changed',
    message: 'A selected disk is no longer attached to its reviewed mount. Check Configuration before requesting a new review.' },
  registry: { label: 'Pinned images are unavailable',
    message: 'The registry could not supply the pinned images. Restore access to those digests and retry.' },
  staging_changed: { label: 'The verified staging deployment changed',
    message: 'Staging no longer matches its verified deployment. Check the environment before requesting a fresh review.' },
  staging_unhealthy: { label: 'Staging health is unconfirmed',
    message: 'Railway has not confirmed the new staging build is healthy. Check the app, then verify the saved deployment again.' },
  production_configuration: { label: 'Production configuration is incomplete',
    message: 'A production service is missing required configuration. Check the named inputs in Configuration.' },
  recovery_required: { label: 'A verified recovery checkpoint is required', message: needsCheckpoint },
  rollback_unhealthy: { label: 'Rollback health is unconfirmed',
    message: 'The restored images have not passed health checks. Verify the saved rollback again after the app recovers.' },
  production_unhealthy: { label: 'Production health is unconfirmed',
    message: 'Railway has not confirmed the new production release is healthy. Check the app, then check promotion again.' },
  restore_approval: { label: 'Railway restore approval is required',
    message: 'Approve the reviewed backup replacement in Railway, then check again.' },
  restore_writers: { label: 'App workloads are still running',
    message: 'Stop app deployments in the selected Railway environment, then check the saved restore again.' },
  restore_volume: { label: 'Restored storage could not be verified',
    message: 'Verify the selected backup, any required safety checkpoint, and the replacement volume at the reviewed mount in Railway.' },
  restore_data: { label: 'Restored data or health could not be verified',
    message: 'The expected data or application health could not be verified. Check the restored app and retry verification.' },
  removal_dependants: { label: 'The environment still has dependants',
    message: 'Disconnect dependent apps and revoke any app sign-in client before removing this environment.' },
  removal_pending: { label: 'Railway removal is unconfirmed',
    message: 'Railway is still removing the reviewed services or disks. Check the saved operation again to verify removal.' },
} satisfies { [Reason in NonNullable<Record['reason']>]: { label: string; message: string } };
export function deploymentProblem(reason: NonNullable<Record['reason']>, action?: Record['action']) {
  if (reason === 'production_configuration' && action === 'deploy') {
    return { label: 'Railway rejected the readiness path',
      message: 'Edit the rejected HTTP readiness path in Configuration, then review and apply the deployment again.' };
  }
  return deploymentProblems[reason];
}

export function issue(reason: NonNullable<Record['reason']>, action?: Record['action']): NonNullable<Operation['blockers']>[number] {
  return {
    code: reason === 'removal_dependants' ? 'dependency_in_use' :
      reason === 'settings_changed' || reason === 'pin_changed' || reason === 'staging_changed' || reason === 'volume_changed' ||
      reason === 'production_configuration' || reason === 'secret_required' || reason === 'recovery_required'
      ? 'precondition_failed' : reason === 'connection_changed' || reason === 'restore_approval' ? 'provider_authorization_required'
        : reason === 'registry' ? 'artifact_verification_failed' : 'provider_unavailable',
    message: deploymentProblem(reason, action).message,
  };
}
export const needsReview = (reason?: Record['reason'], action?: Record['action']) => reason === 'settings_changed' || reason === 'pin_changed' ||
  reason === 'staging_changed' || (reason === 'production_configuration' && action === 'deploy') ||
  reason === 'secret_required' || reason === 'recovery_required';
