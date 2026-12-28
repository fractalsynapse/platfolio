import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { sharedCredentialProvisionerInput } from '../../../contracts/src/deployment-dependency.ts';
import type { DependencyPlacement } from '../../../contracts/src/deployment-dependency-placement.ts';
import type { DeploymentDependencyResult } from '../../../plugin-sdk/src/deployment-dependency.ts';
import type { HostingTarget } from '@platfolio/contracts';
import type { customerOpenBao } from './customer-openbao.ts';
import { publicHttpsRequest } from './public-https.ts';

type Vault = ReturnType<typeof customerOpenBao>;
const requestCredentials = publicHttpsRequest(['POST']);
const credentialResponse = z.strictObject({
  version: z.literal(1),
  bindingId: z.string(),
  expiresAt: z.iso.datetime(),
  outputs: z.record(z.string(), z.string().min(1).max(8192).refine(value => !value.includes('\0') && !value.includes('${{'))),
});

async function body(response: Response) {
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    throw new Error('Credential request failed.');
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let bytes = 0;
  let json = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 256 * 1024) throw new Error('Credential reply exceeds the supported size.');
      json += decoder.decode(value, { stream: true });
    }
    return JSON.parse(json + decoder.decode()) as unknown;
  } finally {
    await reader.cancel();
  }
}

export async function provisionSharedServiceCredentials(target: HostingTarget, environment: string, dependency: DependencyPlacement,
  vault: Pick<Vault['appSecrets'], 'read'> | undefined, store: ReturnType<Vault['dependency']>, request = requestCredentials): Promise<DeploymentDependencyResult> {
  const { capability, credentialOutputs, id, placement } = dependency;
  if (!credentialOutputs || placement.mode !== 'shared' || !placement.local?.credentialProvider || !vault) {
    throw new Error('Use an approved running credential provider from this workspace.');
  }
  const { origin, credentialProvider } = placement.local;
  const url = new URL(origin);
  if (url.protocol !== 'https:' || url.origin !== origin) throw new Error('Use the verified provider HTTPS origin.');

  // Service identity survives ordinary provider updates. The scoped grant remains attached to the consuming environment.
  const bindingId = createHash('sha256').update(JSON.stringify([
    placement.providerId, placement.serviceId, credentialProvider.appId, credentialProvider.environment,
    target.teamId, target.id, environment, id, capability,
  ])).digest('hex');
  const expectedOutputs = Object.keys(credentialOutputs).sort();
  const context = { origin, publicationId: placement.local.publicationId, contractVersion: placement.contractVersion, outputs: credentialOutputs };
  function usable(grant: unknown) {
    const saved = z.strictObject({ context: z.unknown(), reply: credentialResponse }).safeParse(grant).data;
    return saved && isDeepStrictEqual(saved.context, context) && valid(saved.reply) ? saved.reply : undefined;
  }
  function valid(reply: z.infer<typeof credentialResponse>, validFor = 5 * 60_000) {
    return reply.bindingId === bindingId && Date.parse(reply.expiresAt) > Date.now() + validFor &&
      isDeepStrictEqual(Object.keys(reply.outputs).sort(), expectedOutputs);
  }
  const prior = await store.read();
  const cached = usable(prior.grant);
  if (cached) return { outputs: { ...cached.outputs, origin } };
  const token = await vault.read({ appId: credentialProvider.appId, environment: credentialProvider.environment,
    name: sharedCredentialProvisionerInput }, credentialProvider.service);
  if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) {
    throw new Error('Set up the credential provider in this workspace before applying the deployment.');
  }
  let reply: z.infer<typeof credentialResponse>;
  try {
    const response = await request(origin + '/.well-known/shared-service-credentials', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15_000),
      headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ version: 1, bindingId, capability, contractVersion: placement.contractVersion,
        outputs: credentialOutputs }),
    });
    reply = credentialResponse.parse(await body(response));
    if (!valid(reply)) throw new Error('Credential reply did not match the reviewed binding.');
  } catch {
    throw new Error('The approved service could not issue credentials for this binding.');
  }
  try {
    await store.write({ context, reply }, prior.version);
  } catch (error) {
    const saved = usable((await store.read()).grant);
    if (!saved) throw error;
    reply = saved;
  }
  return { outputs: { ...reply.outputs, origin } };
}
