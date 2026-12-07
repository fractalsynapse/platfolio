import type { components } from '@platfolio/api-contract/product-types';
import type { AppDeploymentRecord as Record } from '../../contracts/src/app-deployment.ts';
import { needsCheckpoint } from './image-rollback.ts';

type Operation = components['schemas']['Operation'];

export const messages = {
  settings_changed: 'The source or saved hosting settings changed. Review the current configuration before applying.',
  connection_changed: 'Reconnect the reviewed Railway workspace before resuming this deployment.',
  unconfirmed: 'Railway has not confirmed the result. Refresh or retry the saved operation to check provider state.',
  runtime: 'Railway did not confirm every planned service running on its exact image. Check the services and retry.',
  secret_required: 'Set the required secrets in Configuration, then review and apply the deployment again.',
  pin_changed: 'The applied deployment changed. Review the current pin before requesting another change.',
  volume_changed: 'A selected disk is no longer attached to its reviewed mount. Check Configuration before requesting a new review.',
  registry: 'The registry could not supply the pinned images. Restore access to those digests and retry.',
  staging_changed: 'Staging no longer matches its verified deployment. Check the environment before requesting a fresh review.',
  staging_unhealthy: 'Railway has not confirmed the new staging build is healthy. Check the app, then verify the saved deployment again.',
  production_configuration: 'A production service is missing required configuration. Check the named inputs in Configuration.',
  recovery_required: needsCheckpoint,
  rollback_unhealthy: 'The restored images have not passed health checks. Verify the saved rollback again after the app recovers.',
  production_unhealthy: 'Railway has not confirmed the new production release is healthy. Check the app, then check promotion again.',
  restore_approval: 'Approve the reviewed staging backup replacement in Railway, then check again.',
  restore_writers: 'Stop staging app deployments in Railway, then check the saved restore again.',
  restore_volume: 'Verify the selected backup and replacement volume at the reviewed mount in Railway.',
  restore_data: 'The expected data or application health could not be verified. Check the restored app and retry verification.',
  removal_dependants: 'Disconnect dependent apps and revoke any app sign-in client before removing this environment.',
  removal_pending: 'Railway is still removing the reviewed services or disks. Check the saved operation again to verify removal.',
};
export function issue(reason: NonNullable<Record['reason']>): NonNullable<Operation['blockers']>[number] {
  return {
    code: reason === 'removal_dependants' ? 'dependency_in_use' :
      reason === 'settings_changed' || reason === 'pin_changed' || reason === 'staging_changed' || reason === 'volume_changed' ||
      reason === 'production_configuration' || reason === 'secret_required' || reason === 'recovery_required'
      ? 'precondition_failed' : reason === 'connection_changed' || reason === 'restore_approval' ? 'provider_authorization_required'
        : reason === 'registry' ? 'artifact_verification_failed' : 'provider_unavailable',
    message: messages[reason],
  };
}
export const needsReview = (reason?: Record['reason']) => reason === 'settings_changed' || reason === 'pin_changed' ||
  reason === 'staging_changed' || reason === 'secret_required' || reason === 'recovery_required';
