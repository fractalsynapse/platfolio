import type { components } from '@platfolio/api-contract/product-types';

type Environment = components['schemas']['Environment'];
type Pin = components['schemas']['Pin'];
type Deployment = components['schemas']['Deployment'];
type Observation = components['schemas']['Observation'];

export const appKinds: Record<components['schemas']['PlatformKind'], string> = {
  starter_template: 'Source project', shared_service: 'Shared service', hosted_application: 'Hosted application',
};

const environmentLabels = {
  unconfigured: { label: 'Not configured', tone: 'neutral' },
  ready: { label: 'Ready to deploy', tone: 'info' },
  applying: { label: 'Deploying', tone: 'info' },
  healthy: { label: 'Healthy', tone: 'success' },
  degraded: { label: 'Unavailable', tone: 'danger' },
  stopped: { label: 'Stopped', tone: 'neutral' },
  unknown: { label: 'Health unconfirmed', tone: 'attention' },
} as const satisfies Record<Environment['state'], { label: string; tone: string }>;

export function environmentRemovalEvidence(environment: Environment) {
  return environment.evidence.find(({ link }) => link?.rel === 'environment-removal');
}

export function environmentStatus(environment: Environment) {
  return environmentRemovalEvidence(environment) ? { label: 'Removed', tone: 'neutral' } as const : environmentLabels[environment.state];
}

export const deploymentLabels = {
  waiting: { label: 'Waiting', tone: 'neutral' },
  queued: { label: 'Queued', tone: 'neutral' },
  applying: { label: 'In progress', tone: 'info' },
  verifying: { label: 'Verifying', tone: 'info' },
  succeeded: { label: 'Verified', tone: 'success' },
  failed: { label: 'Blocked', tone: 'danger' },
  uncertain: { label: 'Needs confirmation', tone: 'attention' },
  cancelled: { label: 'Cancelled', tone: 'neutral' },
} as const satisfies Record<components['schemas']['OperationState'], { label: string; tone: string }>;

export function deploymentPin(pin: Pin) {
  return pin.kind === 'source' ? pin.sourceTag ?? 'Recorded source' : `Release ${pin.digest.slice(7, 14)}`;
}

export function appRoutes(teamSlug: string, appSlug: string) {
  const apps = `/dashboard/teams/${encodeURIComponent(teamSlug)}/apps`;
  const app = `${apps}/${encodeURIComponent(appSlug)}`;
  return { apps, app, environment: (name: string) => `${app}/environments/${encodeURIComponent(name)}` };
}

export function environmentName(name: string) {
  return name.charAt(0).toUpperCase() + name.slice(1);
}

export function backupCadence(minutes: number) {
  if (minutes === 1440) return 'Daily';
  if (minutes === 10080) return 'Weekly';
  return `Every ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
}

export function lastProviderDeployment(environment: Environment) {
  // The environment's provider observation identifies the applied deployment journal entry.
  return environment.evidence.find(({ source, reference, result }) => source === 'provider' &&
    result === 'verified' && reference && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(reference));
}

export function openAppUrl(environment: Environment) {
  return environment.openAppUrl ?? (environment.openAppDestination ? undefined : environment.webUrl);
}

export function deployedWebUrl(environment: Environment | undefined, deploymentId: string) {
  if (environment && lastProviderDeployment(environment)?.reference === deploymentId) return openAppUrl(environment);
}

export function sameAppliedPin(left: Pin | undefined, right: Pin | undefined) {
  return Boolean(left && right && left.kind === right.kind && left.digest === right.digest &&
    left.releaseId === right.releaseId && left.recipeDigest === right.recipeDigest &&
    left.sourceCommit === right.sourceCommit && left.composeDigest === right.composeDigest);
}

export function appliedDeployment(candidate: Deployment | undefined, environment: Environment, teamId: string, appId: string) {
  if (candidate?.state === 'succeeded' && candidate.id === lastProviderDeployment(environment)?.reference &&
    candidate.scope.teamId === teamId && candidate.scope.appId === appId && candidate.scope.environment === environment.name &&
    sameAppliedPin(candidate.applied, environment.applied)) return candidate;
}

export function deploymentReceipt(evidence: Observation[], teamSlug: string) {
  const observation = evidence.find(({ source, result, link }) => source === 'platfolio' && result === 'verified' && link?.rel === 'receipt');
  const path = URL.parse(observation?.link?.href ?? '')?.pathname;
  const prefix = '/dashboard/teams/' + encodeURIComponent(teamSlug) + '/marketplace/acquisitions/';
  if (path?.startsWith(prefix) && /^[A-Za-z0-9][A-Za-z0-9._~-]{0,159}$/.test(path.slice(prefix.length))) {
    return { href: path, version: observation?.reference };
  }
}

export function deploymentPlacement(evidence: Observation[]) {
  return evidence.find(({ source, result, link }) => source === 'provider' && result === 'verified' && link?.rel === 'railway-project');
}

export function sourceRepositoryHref(pin: Pin, compose: components['schemas']['ComposeSourceReference'] | undefined) {
  const repository = compose?.repository;
  if (pin.kind === 'source' && compose?.digest === pin.composeDigest && repository &&
    /^[A-Za-z0-9-]+\/(?!\.{1,2}$)[A-Za-z0-9_.-]+$/.test(repository)) {
    const origin = 'https://github.com/' + repository;
    const tag = pin.sourceTag;
    return tag ? origin + '/tree/refs/tags/' + tag.split('/').map(encodeURIComponent).join('/') : origin;
  }
}
