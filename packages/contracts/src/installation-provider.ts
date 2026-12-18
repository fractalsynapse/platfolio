import { z } from 'zod';
import type { HostedCustomDomain } from './infra.ts';

const installationEnvironment = z.enum(['staging', 'production']);
export type InstallationEnvironment = z.infer<typeof installationEnvironment>;
export interface InstallationWorkspace { id: string; name: string }
export interface InstallationAuthorization {
  workspaces: readonly InstallationWorkspace[];
  project?: { workspaceId: string; id: string; name: string; spokeId: string };
  expires: number;
  launch(input: InstallationLaunchInput, observe: InstallationObserver): Promise<void>;
  recover?(input: InstallationLaunchInput, observe: InstallationCheckpointObserver, recovery: InstallationRecovery): Promise<void>;
  maintain?(target: InstallationTarget, action: InstallationMaintenance, observe: InstallationCheckpointObserver,
    beforeWrite: () => Promise<void>): Promise<void>;
  inspectRemoval?(target: InstallationTarget): Promise<InstallationRemovalInventory>;
  domains?(target: InstallationDomainTarget, action: InstallationDomainCommand, beforeWrite: () => Promise<void>): Promise<InstallationDomain[]>;
}
export const identityBootstrapVerifier = z.object({
  verifier: z.string().regex(/^[A-Za-z0-9+/]{86}==$/),
  salt: z.string().regex(/^[A-Za-z0-9+/]{22}==$/),
}).strict();
export type IdentityBootstrapVerifier = z.infer<typeof identityBootstrapVerifier>;

export const installationDeploymentControlVariable = 'PLATFOLIO_DEPLOYMENT_CONTROL';
export const managedUpdateCredentialVariable = 'PLATFOLIO_MANAGED_UPDATE_CREDENTIAL';
type InstallationDeploymentControl = 'hub_managed' | 'repository_ci';

export interface InstallationTarget {
  deploymentControl?: InstallationDeploymentControl;
  managedUpdateCredential?: string;
  id: string;
  projectId: string;
  name: string;
  workspaceId: string;
  requested: readonly InstallationEnvironment[];
  hubSignInRegistration?: string;
  identityAdministrator?: IdentityBootstrapVerifier;
}
export type InstallationMaintenance =
  | { action: 'update'; environment: InstallationEnvironment; addServices?: readonly string[];
      additionsSubmitted?: boolean; recipe?: InstallationRecipePin; checkpointAddition?(): Promise<void> }
  | { action: 'wipe'; inventoryDigest?: string };
export interface InstallationRemovalInventory {
  digest: string;
  placementDigest?: string;
  services: readonly string[];
  volumes: readonly string[];
  domains: readonly string[];
}
export const installationPublicServices = ['site', 'api', 'identity', 'registry'] as const;
export type InstallationPublicService = typeof installationPublicServices[number];
export type InstallationPublicOrigins = Record<InstallationPublicService, string>;
export type InstallationDomainTarget = InstallationTarget & { siteOrigin: string };
export type InstallationDomainCommand = { service?: InstallationPublicService } & (
  { action: 'list' }
  | { action: 'attach'; hostname: string }
  | { action: 'activate'; hostname: string; domainId: string }
  | { action: 'detach'; hostname: string; domainId: string; revokeIdentity?: boolean; restoreProviderOrigin?: boolean });
export type InstallationDomain = HostedCustomDomain & { id: string; service?: InstallationPublicService; ingressOrigin?: string; canonical?: boolean };
export const InstallationLaunchInputSchema = z.object({
  workspaceId: z.string().min(1).max(128),
  name: z.string().regex(/^[a-z][a-z0-9-]{1,62}$/),
  environments: z.array(installationEnvironment).min(1).max(2)
    .refine((values) => new Set(values).size === values.length).meta({ uniqueItems: true }),
  // The provider supports variable interpolation in template values.
  ownerEmail: z.string().max(254).regex(/^[^\s${}"\\@]+@[^\s${}"\\@]+\.[^\s${}"\\@]+$/).meta({ format: 'email' }),
  ...identityBootstrapVerifier.shape,
}).strict();
export type InstallationLaunchInput = z.infer<typeof InstallationLaunchInputSchema>;
export interface InstallationObserver {
  step(label: string, state: 'WORKING' | 'READY' | 'FAILED'): void;
  project(id: string): void;
  environment(name: InstallationEnvironment, origin: string): void;
  addresses?(name: InstallationEnvironment, providerOrigins: InstallationPublicOrigins): void;
}
export type InstallationCheckpointObserver = {
  [K in keyof InstallationObserver]: (...args: Parameters<NonNullable<InstallationObserver[K]>>) => Promise<void>;
};
export interface InstallationRecipePin {
  installer?: import('./railway-template.ts').RailwayTemplateConfig;
  profileDigest?: string;
  releaseTag?: string;
  revision: string;
  templateDigest: string;
  images: readonly { service: string; repository?: string; digest: string }[];
}
export interface InstallationRecovery {
  deploymentControl?: InstallationDeploymentControl;
  managedUpdateCredential?: string;
  recipe?: InstallationRecipePin;
  id: string;
  teamSlug?: string;
  projectId?: string;
  projectCreateSubmitted?: boolean;
  verified: readonly InstallationEnvironment[];
  submitted: readonly InstallationEnvironment[];
  firstSignIn?(environment: InstallationEnvironment): Promise<Required<Pick<InstallationLaunchInput, 'verifier' | 'salt'>>>;
  identityAdministrator?(environment: InstallationEnvironment): Promise<IdentityBootstrapVerifier>;
  hubSignInRegistration?(environment: InstallationEnvironment): string;
  marketplaceEnrollment?(projectId: string): string;
  observeApiOrigin?(environment: InstallationEnvironment, origin: string): void;
  beforeWrite(environment?: InstallationEnvironment): Promise<void>;
  beforeProjectCreate?(): Promise<void>;
}
export interface InstallationAuthorizationRequest {
  state: string;
  url: string;
  complete(input: { code: string; state: string; issuer: string; error: string }): Promise<InstallationAuthorization>;
}
export interface InstallationProvider {
  id: string;
  revision: string;
  authorize(): InstallationAuthorizationRequest;
  authorizeProject?(target: InstallationTarget): InstallationAuthorizationRequest;
}
