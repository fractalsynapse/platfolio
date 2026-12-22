import { certificateSnapshot, queueCertificateRenewals, certificateOperation } from './fleet/certificate-renewals.ts';
import { canRollbackFleetApp, observeFleetApp, queueFleetApp, reviewFleetApp } from './fleet/app-deployments.ts';
import { queueFleetDecision } from './fleet/delegation.ts';
import { applyFleetReview, reviewFleetChange, reviewInboundFleetOffer } from './fleet/review.ts';
import { prepareFleetDownload, takeFleetDownload, verifyFleetLauncher } from './fleet/shared-fleet-installer.ts';
import { admittedFleetRelease } from './fleet/admitted-release.ts';
import { delegatedFleetCapacity, claimFleetOffer, convergeFleetRelease, fleetInventory, fleetPeerConfiguration, fleetRollout, fleetUpdateArtifact, issueFleetUpdate, listFleetOffers, observeFleetRunner, readFleetExecutionPlan, readFleetRecipe, submitFleetOffer, readFleetWorkload } from './fleet/shared-server-fleet.ts';
import { defineRuntimeIntegration } from '../../../packages/plugin-sdk/src/runtime-integration.ts';

function workspaceOrigins(name: string, suffix: string) {
  const origins = [name, name + '-api', name + '-identity', name + '-registry'].map(label => {
    if (!/^[a-z][a-z0-9-]{0,61}[a-z0-9]$/.test(label) || label.length + 1 + suffix.length > 253) {
      throw new Error('Use a shorter DNS-compatible workspace name for this host');
    }
    return new URL('https://' + label + '.' + suffix).origin;
  });
  return { site: origins[0]!, api: origins[1]!, identity: origins[2]!, registry: origins[3]! };
}

export default defineRuntimeIntegration(() => ({
  installation: { workspaceOrigins, fleetInventory, fleetRollout, fleet: { certificateSnapshot, queueCertificateRenewals, certificateOperation, delegatedFleetCapacity, canRollbackFleetApp, observeFleetApp, queueFleetApp, reviewFleetApp, admittedFleetRelease, claimFleetOffer, convergeFleetRelease, issueFleetUpdate, listFleetOffers, observeFleetRunner, readFleetExecutionPlan, readFleetRecipe, submitFleetOffer, readFleetWorkload, fleetPeerConfiguration,
    fleetUpdateArtifact, prepareFleetDownload, takeFleetDownload, verifyFleetLauncher, applyFleetReview, reviewFleetChange, queueFleetDecision, reviewInboundFleetOffer } },
}));
