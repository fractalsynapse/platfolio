import { approvedProductContribution, type ProductContract } from '@platfolio/api-contract/product';
import type { RuntimeIntegrationManifest } from '../../../packages/contracts/src/runtime-integration.ts';

export function productContributionPolicy(contract: ProductContract) {
  const expected = new Map<string, ReturnType<typeof approvedProductContribution>>();
  return (manifest: RuntimeIntegrationManifest) => {
    const candidate = manifest.platfolioIntegration.productContribution;
    if (!candidate) return true;
    if (!expected.has(manifest.name)) expected.set(manifest.name, approvedProductContribution(contract, manifest.name));
    const approved = expected.get(manifest.name);
    const sameNames = (left: string[], right: string[]) =>
      left.length === right.length && [...left].sort().every((name, index) => name === right[index]);
    return Boolean(approved && candidate.namespace === approved.namespace && candidate.sdk === approved.sdk &&
      candidate.schemaDigest === approved.schemaDigest && sameNames(candidate.operationIds, approved.operationIds) &&
      sameNames(candidate.routeIds, approved.routeIds) && sameNames(candidate.tools, approved.tools));
  };
}
