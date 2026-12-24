export { runtimeIntegrationManifest } from '../../contracts/src/runtime-integration.ts';
export type { RuntimeIntegrationManifest, RuntimeIntegrationCapability, RuntimeProductContribution } from '../../contracts/src/runtime-integration.ts';
export type { MarketplaceCatalogContext, MarketplaceCatalogProvider } from '../../contracts/src/marketplace-catalog-provider.ts';

/** Separate from the startup profile SDK so existing startup locks keep their version. */
export const runtimeIntegrationSdkVersion = '1.0.0';

/** Declare a factory independently of the framework that will run it. */
export function defineRuntimeIntegration<Factory extends (
  settings?: import('../../contracts/src/marketplace-catalog-provider.ts').MarketplaceCatalogContext
) => Partial<Record<import('../../contracts/src/runtime-integration.ts').RuntimeIntegrationCapability, object>>>(
  factory: Factory,
): Factory {
  return factory;
}

export type { IntegrationRpcValue, IntegrationBrokerRequest, ScopedIntegrationBroker } from '../../contracts/src/integration-rpc.ts';

export type {
  RunnerDnsBinding, RunnerDnsBroker, RunnerDnsChallengeAdapter, RunnerDnsChallengeRecord,
} from '../../contracts/src/runner-dns-challenge.ts';
