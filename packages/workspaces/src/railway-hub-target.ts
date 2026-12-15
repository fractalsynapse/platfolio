import { createRailwayEnvironment, createRailwayProject, listRailwayProjects, railwayProjectDescription,
  type RailwayProject } from '../../contracts/src/railway-project.ts';
import { physicalServiceName } from '../../contracts/src/railway-provider.ts';
import { retireInstallationSiteDatabaseReference } from '../../contracts/src/railway-installation-inventory.ts';
import type { RailwayAccess } from '../../contracts/src/railway-template.ts';

export const hubProjectName = 'platfolio-hub';
const initialDescription = railwayProjectDescription(hubProjectName);
const ownerPrefix = railwayProjectDescription(hubProjectName, '');

type HubEnvironment = 'staging' | 'production';
type Topology = { projectId: string; stagingId: string; productionId: string };

function existingHub(projects: RailwayProject[], workspaceId: string) {
  const matches = projects.filter(({ name }) => name === hubProjectName);
  const project = matches[0];
  if (matches.length > 1 || (project && (project.workspaceId !== workspaceId || !project.description?.startsWith(ownerPrefix)))) {
    throw new Error('The named Railway hub project does not have the expected workspace and ownership');
  }
  return project;
}

function hubEnvironments(project: RailwayProject) {
  const environments = project.environments.edges.map(({ node }) => node);
  const production = environments.find(({ name }) => name === 'production');
  const staging = environments.find(({ name }) => name === 'staging');
  if (!production?.id || environments.length !== (staging?.id ? 2 : 1) || staging?.id === production.id) {
    throw new Error('Use one Railway production and one separate staging environment for the shared hub');
  }
  return { production, staging };
}

export function bindHubDeployment(projects: RailwayProject[], workspaceId: string, environment: HubEnvironment,
  projectId: string | undefined, environmentId: string | undefined) {
  if (!projectId || !environmentId) throw new Error('Set the approved Railway hub project ID and selected environment ID in CI');
  const project = existingHub(projects, workspaceId);
  if (!project || project.id !== projectId) throw new Error('The approved Railway hub project ID does not match the workspace');
  const environments = hubEnvironments(project);
  if (!environments.staging || environments[environment]?.id !== environmentId) {
    throw new Error('The approved Railway hub environment ID does not match the selected target');
  }
  return { existingId: project.id, environment: { name: environment, id: environmentId } };
}

export async function bootstrapHubProject(access: RailwayAccess, workspaceId: string): Promise<Topology> {
  const read = async () => existingHub(await listRailwayProjects(access, workspaceId), workspaceId);
  let project = await read();
  if (!project) {
    const id = await createRailwayProject(access, { name: hubProjectName, workspaceId, description: initialDescription,
      defaultEnvironmentName: 'production', prDeploys: false });
    project = await read();
    if (project?.id !== id) throw new Error('Railway did not verify the new hub project. Retry bootstrap to reconcile it.');
  }
  const { production, staging } = hubEnvironments(project);
  if (staging) return { projectId: project.id, stagingId: staging.id, productionId: production.id };
  if (project.description !== initialDescription) throw new Error('The existing hub has deployment history. Review its topology before bootstrap.');
  const created = await createRailwayEnvironment(access, project.id, 'staging');
  const verified = await listRailwayProjects(access, workspaceId);
  bindHubDeployment(verified, workspaceId, 'staging', project.id, created.id);
  bindHubDeployment(verified, workspaceId, 'production', project.id, production.id);
  return { projectId: project.id, stagingId: created.id, productionId: production.id };
}

type HubTarget = {
  workspaceId: string;
  environment: HubEnvironment;
  planInstanceId: string;
  preview: boolean;
  projectId?: string | undefined;
  environmentId?: string | undefined;
};

export async function resolveRailwayHubTarget(access: RailwayAccess, target: HubTarget) {
  const { workspaceId, environment, projectId, environmentId, planInstanceId, preview } = target;
  const projectName = preview ? 'platfolio-hub-preview' : hubProjectName;
  const read = () => listRailwayProjects(access, workspaceId);
  const original = await read();
  let binding;
  if (preview) {
    const select = (projects: RailwayProject[]) => {
      const matches = projects.filter(({ name }) => name === projectName);
      if (matches.length > 1) throw new Error('More than one isolated hub preview exists');
      return matches[0];
    };
    let project = select(original);
    if (!project) {
      const id = await createRailwayProject(access, { workspaceId, name: projectName,
        defaultEnvironmentName: environment, description: railwayProjectDescription(planInstanceId), prDeploys: false });
      project = select(await read());
      if (project?.id !== id) throw new Error('Railway did not verify the isolated hub preview');
    }
    const [placement] = project.environments.edges;
    if (project.workspaceId !== workspaceId || !project.description?.startsWith(railwayProjectDescription(planInstanceId, '')) ||
        project.environments.edges.length !== 1 || placement?.node.name !== environment) {
      throw new Error('The named Railway preview must have one owned staging environment');
    }
    binding = { existingId: project.id, environment: placement.node };
  } else {
    binding = bindHubDeployment(original, workspaceId, environment, projectId, environmentId);
  }
  const scope = { projectId: binding.existingId, environmentId: binding.environment.id, workspaceId, projectName, environment };
  return {
    scope,
    async verify(snapshot: readonly { name: string; image?: string | undefined }[]) {
      if (preview) return;
      const after = await read();
      const verified = bindHubDeployment(after, workspaceId, environment, projectId, environmentId);
      const originalIds = new Set(original.map(({ id }) => id));
      if (after.some(({ id }) => !originalIds.has(id))) {
        throw new Error('Hub verification found a different project or a new Railway project in the workspace.');
      }
      const siteName = physicalServiceName('site', environment);
      const siteImage = snapshot.find(({ name }) => name === siteName)?.image;
      if (!siteImage) throw new Error('Could not verify the installed site image');
      await retireInstallationSiteDatabaseReference(access, {
        projectId: verified.existingId, environmentId: verified.environment.id, siteName, siteImage,
      });
    },
  };
}
