import { z } from 'zod';
import { integrationCapability, integrationPackageName } from './runtime-integration.ts';
import { pluginProcess } from './plugin-profile.ts';

const name = z.string().regex(/^[a-z][A-Za-z0-9_-]{0,63}$/);
const brokerId = z.uuid();
export const integrationRpcValue = z.json();
export type IntegrationRpcValue = z.infer<typeof integrationRpcValue>;

export const sandboxStart = z.strictObject({
  package: integrationPackageName,
  bundle: z.base64().min(1).max(11_184_812),
  digest: z.string().regex(/^sha256:[a-f0-9]{64}$/),
  process: pluginProcess,
  capabilities: z.array(integrationCapability).min(1).max(16),
});
export const sandboxInvoke = z.strictObject({
  capability: integrationCapability, method: name, input: integrationRpcValue,
});
export const sandboxOutcome = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('result'), value: integrationRpcValue }),
  z.strictObject({ kind: z.literal('failed') }),
  z.strictObject({ kind: z.literal('broker'), brokerId, operation: name, input: integrationRpcValue }),
]);
export const sandboxResume = z.strictObject({
  brokerId, outcome: z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('result'), value: integrationRpcValue }),
    z.strictObject({ kind: z.literal('failed') }),
  ]),
});
export const sandboxStarted = z.strictObject({ sessionId: z.uuid(), capabilities: z.array(integrationCapability) });
export const sandboxHealth = z.strictObject({ ready: z.literal(true), isolation: z.literal('gvisor'), protocol: z.literal(1) });

export interface IntegrationBrokerRequest {
  integration: string;
  capability: z.infer<typeof integrationCapability>;
  operation: string;
  resource: string;
  access: 'read' | 'write' | 'execute';
  input: IntegrationRpcValue;
}
export type ScopedIntegrationBroker = (request: IntegrationBrokerRequest) => Promise<IntegrationRpcValue>;
