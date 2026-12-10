import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { createRailwayEnvironment, createRailwayProject, listRailwayProjects, railwayProjectDescription,
  type RailwayProject } from '../packages/contracts/src/railway-project.ts';
import { HttpRailwayTransport, type RailwayCredential, type RailwayTransport } from '../packages/contracts/src/railway-transport.ts';

export const hubProjectName = 'platfolio-hub';
const initialDescription = railwayProjectDescription(hubProjectName);
const ownerPrefix = railwayProjectDescription(hubProjectName, '');

type HubEnvironment = 'staging' | 'production';
type WorkspaceAccess = { transport: RailwayTransport; credential: RailwayCredential };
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

export async function bootstrapHubProject(access: WorkspaceAccess, workspaceId: string): Promise<Topology> {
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

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.env.GITHUB_ACTIONS !== 'true' || process.env.GITHUB_EVENT_NAME !== 'workflow_dispatch' ||
      process.env.GITHUB_REF !== 'refs/heads/staging') throw new Error('Bootstrap the Railway hub through a manual CI run on staging');
  const { RAILWAY_TOKEN: token, RAILWAY_WORKSPACE_ID: workspaceId } = process.env;
  if (!workspaceId || !token) throw new Error('Configure the Railway workspace and its CI grant');
  const topology = await bootstrapHubProject({ transport: new HttpRailwayTransport(), credential: { kind: 'workspace', token } }, workspaceId);
  const lines = ['## Railway hub target', '', `- Project: \`${topology.projectId}\``,
    `- Staging environment: \`${topology.stagingId}\``, `- Production environment: \`${topology.productionId}\``, ''];
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join('\n'));
  else console.log(lines.join('\n'));
}
