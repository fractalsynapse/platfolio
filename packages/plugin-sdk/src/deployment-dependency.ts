import type { DependencyPlacement } from '../../contracts/src/deployment-dependency-placement.ts';
import type { DeploymentDependencyCapability } from '../../contracts/src/deployment-dependency.ts';
import type { HostingTarget } from '../../contracts/src/customer-hosting-commands.ts';
import type { InfraPlan } from '../../contracts/src/infra.ts';

export type { DependencyPlacement, SharedDependencyApproval } from '../../contracts/src/deployment-dependency-placement.ts';
export type { HostingTarget } from '../../contracts/src/customer-hosting-commands.ts';
export type { InfraPlan } from '../../contracts/src/infra.ts';

export interface DeploymentDependencyStore {
  read(): Promise<{ grant?: unknown; version: number }>;
  write(value: object, version: number): Promise<void>;
  authority(): Promise<unknown>;
}

export interface DeploymentIdentityManager {
  issuer: string;
  origin: string;
  clients: string;
  admin(url: string, method?: string, body?: object): Promise<Response>;
  read(response: Response): Promise<unknown>;
}

export interface DeploymentDependencyContext {
  target: HostingTarget;
  plan: InfraPlan;
  dependency: DependencyPlacement;
  store: DeploymentDependencyStore;
  companionHostname?: string;
  identityManager?(grant: { issuer: string; clientId: string; clientSecret: string }): Promise<DeploymentIdentityManager>;
  renewal?: string;
}

export interface DeploymentDependencyResult {
  outputs: Readonly<Record<string, string>>;
  companionInputs?: Readonly<Record<string, string>>;
  refresh?: boolean;
  complete?(): Promise<void>;
}

export type DeploymentDependencyAdapter = DeploymentDependencyCapability & {
  providers: readonly string[];
  callback?: true;
  renewable?: true;
  defaultShared?: true;
  prepare(context: DeploymentDependencyContext): Promise<DeploymentDependencyResult>;
};
