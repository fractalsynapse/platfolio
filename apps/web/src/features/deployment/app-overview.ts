import type { components } from '@platfolio/api-contract/product-types';

type Environment = components['schemas']['Environment'];
type Pin = components['schemas']['Pin'];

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
  return pin.kind === 'source' ? pin.sourceCommit?.slice(0, 7) ?? pin.digest : `Release ${pin.digest.slice(7, 14)}`;
}

export function appRoutes(teamSlug: string, appSlug: string) {
  const apps = `/dashboard/teams/${encodeURIComponent(teamSlug)}/apps`;
  const app = `${apps}/${encodeURIComponent(appSlug)}`;
  return { apps, app, environment: (name: string) => `${app}/environments/${encodeURIComponent(name)}` };
}

export function environmentName(name: string) {
  return name.charAt(0).toUpperCase() + name.slice(1);
}

export function lastProviderDeployment(environment: Environment) {
  // The environment's provider observation identifies the applied deployment journal entry.
  return environment.evidence.find(({ source, reference, result }) => source === 'provider' &&
    result === 'verified' && reference && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(reference));
}

export function deployedWebUrl(environment: Environment | undefined, deploymentId: string) {
  if (environment && lastProviderDeployment(environment)?.reference === deploymentId) return environment.webUrl;
}
