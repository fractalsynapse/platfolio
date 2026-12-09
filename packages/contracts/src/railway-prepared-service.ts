import type { StateSnapshot } from './infra.ts';

export function isPreparedRailwayService(service: StateSnapshot['services'][number] | undefined): boolean {
  // The adapter reports this combination only when Railway shows no source,
  // no latest deployment and an explicitly empty active deployment list.
  return service?.image === 'unknown' && service.status === 'stopped' &&
    service.rawStatus === undefined && service.deploymentId === undefined;
}
