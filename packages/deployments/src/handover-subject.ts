import { appBackupScopes, type Store } from '@platfolio/contracts';
import type { components } from '@platfolio/api-contract/product-types';
import type { DeploymentAddress, ReadConnection } from './deployment-reviews.ts';
import { checkpointSubject } from './checkpoint-subject.ts';
import { sameDeploymentRecipe } from './hosting-plan.ts';
import { rollbackDeployment } from './image-rollback.ts';
import { appHandoverFiles, handoverSource, type AppHandoverPackageInput } from './handover-package.ts';

type Types = components['schemas'];
type HandoverStore = Parameters<typeof checkpointSubject>[0] & Pick<Store, 'getTeamMember' | 'appCheckpoints'>;
type PinSubject = Extract<Awaited<ReturnType<typeof checkpointSubject>>, { target: object }>;
type Coverage = Pick<PinSubject, 'target' | 'plan' | 'pin'>;
type Readers = {
  connection: ReadConnection;
  domains: (address: DeploymentAddress) => Promise<readonly Types['Domain'][] | undefined>;
  images: (subject: Coverage & { address: DeploymentAddress }) => Promise<Readonly<Record<string, string>> | undefined>;
};
export type AppHandoverSelection = {
  destination: string;
  recipientId: string;
  restorePointId?: string;
  expectedAppliedDigest?: string;
};

export function prepareHandoverSubject(store: HandoverStore, readers: Readers, now = Date.now) {
  async function accessFailure({ teamId, personId }: DeploymentAddress, recipientId: string) {
    const [owner, recipient] = await Promise.all([
      store.getTeamMember(teamId, personId),
      store.getTeamMember(teamId, recipientId),
    ]);
    if (!owner.ok) return { status: 404 } as const;
    if (owner.value.role !== 'owner') return { status: 403 } as const;
    if (!recipient.ok) return { status: 422, reason: 'Choose a current member of this team as the next operator.' } as const;
  }

  return async (address: DeploymentAddress, selection: AppHandoverSelection) => {
    const { teamId, personId, environment } = address;
    if (environment !== 'production' && environment !== 'staging') return { status: 404 } as const;
    const denied = await accessFailure(address, selection.recipientId);
    if (denied) return denied;
    const active = await store.latestAppDeployment(address);
    if (!active) return { status: 422, reason: 'Verify a deployment in this environment before preparing a handover.' } as const;
    const subject = await checkpointSubject(store, readers.connection, { ...address, environment }, personId, active.id).catch(() => undefined);
    if (!subject || 'reason' in subject) {
      return { status: 422, reason: 'Verify the exact source, applied images, and hosting connection before preparing a handover.' } as const;
    }
    const { app, matched, target, plan, pin, acquired } = subject;
    if (selection.expectedAppliedDigest && matched.pin.digest !== selection.expectedAppliedDigest) {
      return { status: 409, reason: 'Open the current applied deployment and review the handover again.' } as const;
    }
    const recipe = plan.environments[0]!;
    if (recipe.buckets.length) return { status: 422, reason: 'Verify the app’s object storage outside the app handover before moving it.' } as const;
    const checkpoint = selection.restorePointId ? await store.appCheckpoints.read(selection.restorePointId) : undefined;
    if (selection.restorePointId || appBackupScopes(recipe).length) {
      const relevant = checkpoint?.teamId === teamId && checkpoint.appId === address.appId && checkpoint.environment === address.environment;
      const from = relevant && await rollbackDeployment(store, address, checkpoint.deploymentId);
      if (!from || from.pin.digest !== matched.pin.digest || from.record.projectId !== active.projectId ||
          !sameDeploymentRecipe(from.review.providerPlan.environments[0], recipe) ||
          from.review.providerTarget !== matched.review.providerTarget) {
        return { status: 422, reason: 'Choose a compatible verified backup of this app and environment.' } as const;
      }
    }
    const [deliveryImages, domains] = await Promise.all([
      readers.images({ target, plan, pin, address }).catch(() => undefined),
      recipe.domains.length ? readers.domains(address).catch(() => undefined) : [],
    ]);
    const current = await checkpointSubject(store, readers.connection, { ...address, environment }, personId, active.id).catch(() => undefined);
    const accessChanged = await accessFailure(address, selection.recipientId);
    if (accessChanged) return accessChanged;
    if (!current) return { status: 503, reason: 'Recheck the source deployment before preparing the handover.' } as const;
    if ('reason' in current && current.reason === 'provider') {
      return { status: 422, reason: 'Reconnect the original hosting workspace before preparing the handover.' } as const;
    }
    if ('reason' in current || current.matched.record.revision !== matched.record.revision) {
      return { status: 409, reason: 'Open the current applied deployment and review the handover again.' } as const;
    }
    if (!deliveryImages || recipe.services.some(({ name, digest }) => !deliveryImages[name]?.endsWith('@' + digest))) {
      return { status: 422, reason: 'Verify the applied image digests in the private registry before exporting.' } as const;
    }
    if (!domains) return { status: 503, reason: 'Check the source environment’s DNS inventory before exporting.' } as const;
    try {
      const source = handoverSource(app, matched.pin, acquired);
      const input: AppHandoverPackageInput = { app, pin: matched.pin, source, recipe, deliveryImages, projectId: pin.projectId,
        ...(checkpoint ? { checkpoint } : {}), domains, destination: selection.destination, now: now() };
      const contents = appHandoverFiles(input);
      const version = matched.pin.kind === 'source' ? { kind: 'source', commit: matched.pin.sourceCommit } as const
        : { kind: 'release', version: acquired?.acquisition.release.version } as const;
      return { status: 200, contents, pin: matched.pin,
        deploymentId: active.id, deploymentRevision: matched.record.revision,
        source: version, published: acquired?.acquisition.release, deliveryImages,
        images: recipe.services.map(({ name, digest }) => ({ service: name, digest })),
        backupSchema: checkpoint?.result?.data?.schema } as const;
    } catch {
      return { status: 422, reason: 'Check the applied Compose source, exact images, and backup coverage before exporting.' } as const;
    }
  };
}
