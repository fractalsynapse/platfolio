import { HostingPlacementSchema } from './infra.ts';
import type { RailwayCredential, RailwayTransport } from './railway-transport.ts';

type ProjectAccess = { transport: RailwayTransport; credential: RailwayCredential };
type Environment = { id: string; name: string };

/** Project ownership and the last applied plan are recorded in the Railway project description. */
export const railwayPlanMarker = 'platfolio:plan=';

export function railwayProjectDescription(instanceId?: string, hash = 'none'): string {
  return `${instanceId ? `platfolio:instance=${instanceId} ` : ''}${railwayPlanMarker}${hash}`;
}

export async function readRailwayProjectPlacement({ transport, credential }: ProjectAccess, projectId: string, workspaceId: string) {
  const { project } = await transport.graphql<{
    project?: { id: string; name: string; workspaceId: string | null; workspace?: { id: string; name: string } | null };
  }>({
    operation: 'project.placement', credential, signal: AbortSignal.timeout(3000),
    query: 'query DeploymentPlacement($id: String!) { project(id: $id) { id name workspaceId workspace { id name } } }',
    variables: { id: projectId },
  });
  if (project?.id !== projectId || project.workspaceId !== workspaceId || project.workspace?.id !== workspaceId) return;
  return HostingPlacementSchema.safeParse({ workspaceId, workspaceName: project.workspace.name, projectName: project.name }).data;
}

export async function createRailwayProject({ transport, credential }: ProjectAccess, input: {
  name: string; workspaceId: string; defaultEnvironmentName: string; description: string; prDeploys?: boolean;
}): Promise<string> {
  const data = await transport.graphql<{ projectCreate: { id: string } }>({
    operation: 'projectCreate', credential,
    query: 'mutation ($input: ProjectCreateInput!) { projectCreate(input: $input) { id } }',
    variables: { input: { ...input, isPublic: false } },
  });
  return data.projectCreate.id;
}

export async function updateRailwayProjectDescription({ transport, credential }: ProjectAccess, projectId: string, description: string) {
  const result = await transport.graphql<{ projectUpdate: { id: string } }>({
    operation: 'projectUpdate', credential,
    query: 'mutation ($id: String!, $input: ProjectUpdateInput!) { projectUpdate(id: $id, input: $input) { id } }',
    variables: { id: projectId, input: { description } },
  });
  if (result.projectUpdate?.id !== projectId) throw new Error('Railway did not confirm the project update');
}

export async function createRailwayEnvironment({ transport, credential }: ProjectAccess, projectId: string, name: string): Promise<Environment> {
  const data = await transport.graphql<{ environmentCreate: Environment }>({
    operation: 'environmentCreate', credential,
    query: 'mutation ($input: EnvironmentCreateInput!) { environmentCreate(input: $input) { id name } }',
    // An empty environment owns its resources. Cloning would share the source environment's service rows.
    variables: { input: { projectId, name, skipInitialDeploys: true } },
  });
  return data.environmentCreate;
}

type Edges<T> = { edges: { node: T }[] };
export type RailwayProject = {
  id: string;
  name: string;
  description: string | null;
  workspaceId: string | null;
  environments: Edges<Environment>;
};

export async function listRailwayProjects({ transport, credential }: ProjectAccess, workspaceId: string): Promise<RailwayProject[]> {
  const projects: RailwayProject[] = [];
  const seen = new Set<string>();
  const cursors = new Set<string>();
  let after: string | null = null;
  do {
    const data: { projects: Edges<RailwayProject> & { pageInfo: { hasNextPage: boolean; endCursor: string | null } } } =
      await transport.graphql({
        operation: 'projects', credential,
        query: 'query ($workspaceId: String!, $after: String) { projects(workspaceId: $workspaceId, first: 100, after: $after) { edges { node { id name description workspaceId environments { edges { node { id name } } } } } pageInfo { hasNextPage endCursor } } }',
        variables: { workspaceId, after },
      });
    if (!Array.isArray(data.projects?.edges) || typeof data.projects.pageInfo?.hasNextPage !== 'boolean') {
      throw new Error('Could not verify the full Railway workspace');
    }
    for (const { node } of data.projects.edges) {
      if (!node?.id || (node.workspaceId !== null && node.workspaceId !== workspaceId) || seen.has(node.id)) {
        throw new Error('Could not verify the full Railway workspace');
      }
      seen.add(node.id);
      projects.push(node);
    }
    if (!data.projects.pageInfo.hasNextPage) return projects;
    const cursor = data.projects.pageInfo.endCursor;
    if (!cursor || cursors.has(cursor)) throw new Error('Could not verify the full Railway workspace');
    cursors.add(cursor);
    after = cursor;
  } while (after);
  return projects;
}
