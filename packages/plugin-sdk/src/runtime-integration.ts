export { runtimeIntegrationManifest } from '../../contracts/src/runtime-integration.ts';
export type { RuntimeIntegrationManifest, RuntimeIntegrationCapability, RuntimeProductContribution } from '../../contracts/src/runtime-integration.ts';

/** Separate from the startup profile SDK so existing startup locks keep their version. */
export const runtimeIntegrationSdkVersion = '1.0.0';

/** Declare a factory independently of the framework that will run it. */
export function defineRuntimeIntegration<T extends Partial<Record<import('../../contracts/src/runtime-integration.ts').RuntimeIntegrationCapability, object>>>(
  factory: () => T,
): () => T {
  return factory;
}

export type { IntegrationRpcValue, IntegrationBrokerRequest, ScopedIntegrationBroker } from '../../contracts/src/integration-rpc.ts';

export type {
  RunnerDnsBinding, RunnerDnsBroker, RunnerDnsChallengeAdapter, RunnerDnsChallengeRecord,
} from '../../contracts/src/runner-dns-challenge.ts';

export type {
  KnowledgeDescriptor, KnowledgeEdition, KnowledgeMarketplaceBinding, KnowledgePublicationInput,
} from '../../contracts/src/knowledge-marketplace.ts';
