import type { RailwayProviderOptions } from '@platfolio/contracts';

type Transport = NonNullable<RailwayProviderOptions['transport']>;

// Only operation names chosen by the adapter belong in the worker log.
const operations = new Set([
  'projects', 'projectCreate', 'projectUpdate', 'project.environments', 'environmentCreate',
  'environment.serviceInstances', 'project.services', 'serviceCreate', 'serviceUpdate',
  'variableUpsert', 'environment.config', 'serviceInstanceLimitsUpdate', 'templateDeployV2',
  'environment.volumeInstances', 'volumeCreate', 'volumeInstanceUpdate',
  'serviceInstanceUpdate', 'serviceInstanceDeploy', 'serviceDomainCreate',
]);

type Stage = 'workspace-grant' | 'retained-release' | 'provider-read' | 'registry-grant' | 'provider-apply' | 'provider-verification';

export function privateRailwayApplyEvidence(transport: Transport) {
  let stage: Stage = 'workspace-grant';
  let lastRequest: { operation: string; returned: boolean } | undefined;
  const tracked: Transport = {
    async graphql<T>(request: Parameters<Transport['graphql']>[0]) {
      const attempt = { operation: operations.has(request.operation) ? request.operation : 'other', returned: false };
      lastRequest = attempt;
      const result = await transport.graphql<T>(request);
      attempt.returned = true;
      return result;
    },
  };
  return {
    transport: tracked,
    enter(next: Stage) {
      stage = next;
      lastRequest = undefined;
    },
    report() {
      // Railway errors and request inputs can contain values. Emit only local
      // labels and whether the adapter's last request returned successfully.
      const request = lastRequest ? ` Last request: ${lastRequest.operation} (${lastRequest.returned ? 'returned' : 'rejected'}).` : '';
      console.warn(`Private hosting Railway apply failed. Stage: ${stage}.${request}`);
    },
  };
}
