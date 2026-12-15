import { RailwayAuthorizationDenied, type RailwayTransport } from './railway-transport.ts';

export async function railwayWorkspaceTokenHasScope(transport: RailwayTransport, token: string, workspaceId: string) {
  // Reading a workspace alone would also accept a personal account token.
  const { apiToken, workspace } = await transport.graphql<{
    apiToken?: { workspaces: { id: string }[] };
    workspace?: { id: string };
  }>({
    operation: 'verifyWorkspaceToken',
    query: 'query ($workspaceId: String!) { apiToken { workspaces { id } } workspace(workspaceId: $workspaceId) { id } }',
    variables: { workspaceId }, credential: { kind: 'workspace', token },
  });
  return workspace?.id === workspaceId && apiToken?.workspaces?.length === 1 && apiToken.workspaces[0]?.id === workspaceId;
}

export async function railwayIsWorkspaceToken(transport: RailwayTransport, token: string) {
  try {
    await transport.graphql({ operation: 'excludeAccountToken', query: 'query { me { id } }',
      credential: { kind: 'workspace', token } });
    return false;
  } catch (error) {
    if (error instanceof RailwayAuthorizationDenied) return true;
    throw error;
  }
}
