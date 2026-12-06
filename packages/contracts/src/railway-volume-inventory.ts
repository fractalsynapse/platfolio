import type { RailwayCredential, RailwayTransport } from './railway-transport.ts';

export type VolumeAttachment = {
  volumeId: string;
  volume: { name: string } | null;
  serviceId: string | null;
  mountPath: string | null;
  isPendingDeletion: boolean;
};

type VolumePage = {
  edges: { node: VolumeAttachment }[];
  pageInfo: { hasNextPage: boolean; endCursor: string | null };
};

export async function readRailwayVolumeAttachments(
  transport: RailwayTransport, credential: RailwayCredential, projectId: string, environmentId: string,
): Promise<VolumeAttachment[]> {
  const attachments = new Map<string, VolumeAttachment>();
  const cursors = new Set<string>();
  let after: string | null = null;

  for (;;) {
    const data: { environment: { volumeInstances: VolumePage | null } | null } = await transport.graphql({
      operation: 'environment.volumeInstances',
      credential,
      query: 'query ($projectId: String!, $environmentId: String!, $after: String) { environment(projectId: $projectId, id: $environmentId) { volumeInstances(first: 50, after: $after) { edges { node { serviceId mountPath volumeId volume { name } isPendingDeletion } } pageInfo { hasNextPage endCursor } } } }',
      variables: { projectId, environmentId, after },
    });
    const page = data.environment?.volumeInstances;
    if (!page || !Array.isArray(page.edges) || typeof page.pageInfo?.hasNextPage !== 'boolean') {
      throw new Error('Railway volume attachment inventory is incomplete');
    }
    for (const { node } of page.edges) {
      if (!node?.volumeId || typeof node.isPendingDeletion !== 'boolean' || attachments.has(node.volumeId)) {
        throw new Error('Railway volume attachment inventory is incomplete');
      }
      attachments.set(node.volumeId, node);
    }
    if (!page.pageInfo.hasNextPage) return [...attachments.values()];
    const cursor = page.pageInfo.endCursor;
    if (!cursor || cursors.has(cursor)) throw new Error('Railway volume attachment inventory is incomplete');
    cursors.add(cursor);
    after = cursor;
  }
}
