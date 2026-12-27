import { isDeepStrictEqual } from 'node:util';
import type { components } from '@platfolio/api-contract/product-types';
import type { Store } from '@platfolio/contracts';
import type { AppDraft } from '../../contracts/src/app-draft.ts';
import type { AppEnvironmentDraft } from '../../contracts/src/app-environment.ts';
import { acquiredDeployment } from './acquired-release.ts';
import { compileAcquiredPlan, credentialProviderUpgrade, nameDeploymentDomains, optionalSecretUpgrade, sameDeploymentRecipe } from './hosting-plan.ts';
import type { DeploymentAddress, DeploymentReview } from './deployment-reviews.ts';
import type { DependencyCapabilities } from './deployment-dependencies.ts';

type Scope = Pick<DeploymentAddress, 'teamId' | 'personId'>;
type Issue = components['schemas']['Issue'];
type StoreReads = Pick<Store, 'readSpokeAcquisition' | 'listSpokeAcquisitions'>;
type Applied = NonNullable<Awaited<ReturnType<Store['latestAppDeployment']>>>;
export type CheckRetainedRelease = (scope: Scope, receiptId: string) => Promise<boolean>;

const platformVersion = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

export function isNewerPlatformVersion(candidate: string, installed: string): boolean {
  const next = platformVersion.exec(candidate);
  const previous = platformVersion.exec(installed);
  if (!next || !previous) return false;
  for (const index of [1, 2, 3]) {
    if (next[index] !== previous[index]) return BigInt(next[index]!) > BigInt(previous[index]!);
  }
  if (!next[4] || !previous[4]) return Boolean(!next[4] && previous[4]);
  const left = next[4].split('.');
  const right = previous[4].split('.');
  for (const [index, part] of left.entries()) {
    const other = right[index];
    if (other === undefined) return true;
    if (part === other) continue;
    const number = /^\d+$/.test(part);
    const otherNumber = /^\d+$/.test(other);
    if (number !== otherNumber) return !number;
    return number ? BigInt(part) > BigInt(other) : part > other;
  }
  return false;
}

export async function imageReleaseCandidate(store: StoreReads, address: DeploymentAddress, app: AppDraft,
  settings: AppEnvironmentDraft, applied: DeploymentReview, current: Applied, selected: { releaseId: string; receiptId?: string; reviewSchemaChange?: boolean; keepDependencies?: boolean },
  capabilities?: DependencyCapabilities) {
  const { releaseId, receiptId } = selected;
  const sourceReceipt = applied.artifactReceiptId ?? app.acquisition?.receiptId;
  const original = sourceReceipt && await store.readSpokeAcquisition(address.teamId, sourceReceipt);
  if (!original || applied.plan.proposed?.digest !== original.receipt.pin.digest) {
    return { status: 422, reason: 'Open this app’s verified OCI deployment and confirm its acquisition.' } as const;
  }
  const candidate = receiptId ? await store.readSpokeAcquisition(address.teamId, receiptId)
    : (await store.listSpokeAcquisitions(address.teamId)).find(({ receipt }) => receipt.releaseId === releaseId);
  if (!candidate || candidate.receipt.releaseId !== releaseId || candidate.acquisition.release.platformId !== original.acquisition.release.platformId ||
    candidate.acquisition.variant !== original.acquisition.variant) return { status: 404 } as const;
  if (!isNewerPlatformVersion(candidate.acquisition.release.version, original.acquisition.release.version)) {
    return { status: 422, reason: 'Choose a newer acquired release. Use Lifecycle to review a rollback.' } as const;
  }

  const prior = acquiredDeployment(original);
  const release = acquiredDeployment(candidate);
  if (!prior || !release || !applied.providerPlan) return { status: 422, reason: 'Verify this app’s OCI recipes before staging.' } as const;
  const acquisition = { receiptId: candidate.receipt.id, releaseId, recipeDigest: release.definition.definitionDigest };
  const compiled = compileAcquiredPlan({ ...app, acquisition },
    { ...settings, mappings: { ...settings.mappings, definitionDigest: acquisition.recipeDigest } }, release, applied.providerPlan.provider, capabilities);
  const blockers: Issue[] = [...compiled.issues];
  if (!selected.keepDependencies && (compiled.dependencyPlacements?.length || applied.dependencyPlacements?.length)) {
    blockers.push({ code: 'unsupported_capability', message: 'Use a deployment review to reconcile deployment dependencies before switching images.' });
  }
  const originalPlan = applied.providerPlan.environments.find(({ name }) => name === address.environment);
  const providerPlan = originalPlan && nameDeploymentDomains(compiled.plan, '', app.slug, originalPlan);
  if (providerPlan && !sameDeploymentRecipe(originalPlan, providerPlan.environments[0]) &&
      !(selected.keepDependencies && (credentialProviderUpgrade(originalPlan, providerPlan.environments[0]) ||
        optionalSecretUpgrade(originalPlan, providerPlan.environments[0])))) {
    blockers.push({ code: 'unsupported_capability', message: 'This release changes the hosting recipe. Review its services, configuration and storage before upgrading.' });
  }
  const before = prior.manifest.spec;
  const after = release.manifest.spec;
  const dependencies = (spec: typeof before) => Object.entries(spec.services).map(([name, service]) =>
    [name, service.dependsOn, service.dependencyConditions]);
  if (!isDeepStrictEqual([before.capabilities, before.provides, dependencies(before), prior.definition.dependencies],
    [after.capabilities, after.provides, dependencies(after), release.definition.dependencies]) || after.capabilities.some(({ required }) => required)) {
    blockers.push({ code: 'unsupported_capability', message: 'Review shared service and dependency requirements before upgrading.' });
  }
  if (!selected.reviewSchemaChange && before.dataRecovery?.schema !== after.dataRecovery?.schema) {
    blockers.push({ code: 'precondition_failed', message: 'This release changes the data schema. Review a recovery checkpoint before upgrading.' });
  }
  if (!current.projectId) {
    blockers.push({ code: 'precondition_failed', message: 'Reverify the current deployment to record its Railway project before upgrading.' });
  }
  return { acquisition, release, blockers, previousProbe: before.dataRecovery, previousVersion: prior.manifest.metadata.version, dependencyPlacements: compiled.dependencyPlacements, ...(providerPlan ? { providerPlan } : {}) };
}
