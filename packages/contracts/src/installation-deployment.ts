import { z } from 'zod';
import type { InfraPlan } from './infra.ts';
import type { InstallationAuthorization, InstallationProvider } from './installation-provider.ts';

const workload = z.object({
  name: z.string().min(1),
  image: z.string().regex(/^[^@\s]+@sha256:[a-f0-9]{64}$/).optional(),
  id: z.string().min(1).optional(),
  digest: z.string().regex(/^sha256:[a-f0-9]{64}$/).optional(),
}).strict();

export const installationDeploymentPlan = z.object({
  environment: z.enum(['production', 'staging']),
  projectId: z.string().min(1).optional(),
  revision: z.string().regex(/^[a-f0-9]{40}$/),
  recipeDigest: z.string().regex(/^[a-f0-9]{64}$/),
  workloads: z.array(workload).min(1).refine((items) => new Set(items.map(({ name }) => name)).size === items.length),
}).strict();

export type InstallationDeploymentPlan = z.input<typeof installationDeploymentPlan>;
type ObservedWorkload = { name: string; image: string | undefined; id: string; ready: boolean };

interface InstallationDeployment<State, Result> {
  /** Omit for an earlier submission. Polling never repeats a provider write. */
  apply?(): Promise<void>;
  read(): Promise<{ projectId: string; workloads: ObservedWorkload[]; state: State }>;
  verify(state: State, plan: InstallationDeploymentPlan): Promise<Result | undefined>;
  retry?: { attempts: number; wait(): Promise<unknown> };
}

export interface InstallationReconciler {
  run<State, Result>(plan: InstallationDeploymentPlan, operation: InstallationDeployment<State, Result>): Promise<Result>;
}

/** Each entry point registers its bound adapter without exposing credentials to the kernel. */
export interface InstallationDeploymentProvider {
  id: string;
  contract: string;
  workspace?: InstallationProvider;
  bindWorkspace?(token: string, workspaceId: string): Promise<InstallationAuthorization>;
  deployHub?(plan: InfraPlan, revision: string): Promise<readonly {
    name: string; id: string; image?: string | undefined;
  }[]>;
}

export type InstallationDeploymentProviderFactory = (reconciler: InstallationReconciler) => InstallationDeploymentProvider;

export const reconcileInstallation: InstallationReconciler = {
  async run(input, operation) {
    const plan = installationDeploymentPlan.parse(input);
    await operation.apply?.();
    for (let attempt = 0; attempt < (operation.retry?.attempts ?? 1); attempt++) {
      if (attempt) await operation.retry?.wait();
      const observed = await operation.read();
      if (plan.projectId !== undefined && plan.projectId !== observed.projectId) {
        throw new Error('The provider returned a different installation project');
      }
      if (!plan.workloads.every(({ name, image, id, digest }) => {
        const matches = observed.workloads.filter((entry) => entry.name === name);
        const running = matches[0];
        return matches.length === 1 && running?.ready &&
          (image === undefined || running.image === image) && (id === undefined || running.id === id) &&
          (digest === undefined || running.image?.endsWith('@' + digest));
      })) continue;
      const verified = await operation.verify(observed.state, plan);
      if (verified !== undefined) return verified;
    }
    throw new Error('The new environment did not become ready');
  },
};
