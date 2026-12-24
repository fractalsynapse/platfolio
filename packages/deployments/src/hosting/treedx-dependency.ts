import { createHash, generateKeyPairSync, randomBytes } from 'node:crypto';
import { blake3 } from '@noble/hashes/blake3.js';
import { TreeDxApiError, TreeDxClient } from '@treeseed/treedx';
import { importPKCS8, SignJWT } from 'jose';
import { z } from 'zod';
import type { DeploymentDependencyAdapter, DeploymentDependencyContext } from '../../../plugin-sdk/src/deployment-dependency.ts';

const contentCapabilities = ['repos:read', 'git:read', 'git:commit', 'workspace:create', 'files:read', 'files:write', 'files:search'];
const sharedCapabilities = [...contentCapabilities, 'workspace:write'];
const bundledCapabilities = [...contentCapabilities, 'repos:write'];
const bootstrapCapabilities = ['repos:read', 'repos:write', 'policy:read', 'policy:write'];
const day = 86400000;
const signer = z.strictObject({ issuer: z.string().min(1), audience: z.string().min(1), kid: z.string().min(1), key: z.string().min(1) });
const authority = signer.extend({ origin: z.string().url(), token: z.string().min(1) }).strict();
const material = signer.extend({ jwks: z.string().min(1), secretKeyBase: z.string().min(64) }).strict();
const receipt = z.strictObject({ binding: z.string(), actor: z.string(), tenant: z.string(), token: z.string(), expiresAt: z.number(),
  verified: z.boolean(), appliedExpiresAt: z.number().optional(), bundled: material.optional(), renewal: z.string().optional() });
type Receipt = z.infer<typeof receipt>;
const digest = (fields: string[]) => createHash('sha256').update(JSON.stringify(fields)).digest('hex');
const repositoryId = (name: string) => 'repo_' + Buffer.from(blake3(Buffer.from(name))).toString('hex').slice(0, 16);
const repository = z.object({ repoId: z.string(), repositoryName: z.string(), storageKind: z.literal('managed') });
const grantList = z.object({ grants: z.array(z.object({ actorId: z.string(), tenantId: z.string(),
  repoIds: z.array(z.string()), capabilities: z.array(z.string()), revokedAt: z.string().nullish(), expiresAt: z.string().nullish() })) });

async function token(key: z.infer<typeof signer>, actor: string, tenant: string, capabilities: string[], expiresAt: number, repo?: string) {
  return new SignJWT({ treedx_tenant_id: tenant, treedx_capabilities: capabilities,
    ...(repo ? { treedx_repo_ids: [repo] } : {}) })
    .setProtectedHeader({ alg: 'RS256', kid: key.kid }).setSubject(actor)
    .setJti(randomBytes(16).toString('hex'))
    .setIssuer(key.issuer).setAudience(key.audience).setExpirationTime(Math.floor(expiresAt / 1000))
    .sign(await importPKCS8(key.key, 'RS256'));
}

function bundleSigner(id: string) {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const kid = id.slice(0, 32);
  return { issuer: 'urn:platfolio:deployment:treedx:' + id, audience: 'treedx-content', kid,
    key: privateKey.export({ format: 'pem', type: 'pkcs8' }).toString(),
    jwks: JSON.stringify({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid, use: 'sig', alg: 'RS256' }] }),
    secretKeyBase: randomBytes(48).toString('hex') };
}

function sharedOrigin(value: string) {
  const url = new URL(value);
  if (url.href !== url.origin + '/' || url.protocol !== 'https:' || url.username || url.password) {
    throw new Error('Shared TreeDX needs an exact HTTPS origin.');
  }
  return url.origin;
}

async function placeShared(grant: z.infer<typeof authority>, name: string, id: string, current: Receipt) {
  const admin = new TreeDxClient({ baseUrl: sharedOrigin(grant.origin), token: grant.token, timeoutMs: 5000 });
  const advertised = z.object({ capabilities: z.array(z.string()) }).parse(await admin.policy.capabilities());
  if (!advertised.capabilities.includes('workspace:write')) throw new Error('Shared TreeDX must support repository-scoped writable workspaces.');
  const lists = grantList.parse(await admin.policy.grants({ actorId: current.actor, repoId: id })).grants
    .filter(row => row.actorId === current.actor);
  const exact = lists.find(row => row.tenantId === current.tenant && row.repoIds.length === 1 && row.repoIds[0] === id &&
    row.capabilities.length === sharedCapabilities.length && sharedCapabilities.every(value => row.capabilities.includes(value)));
  if (lists.some(row => row.revokedAt || row.expiresAt && Date.parse(row.expiresAt) <= Date.now()) || lists.length && !exact ||
    current.verified && !exact) throw new Error('The shared TreeDX grant changed or was revoked.');
  const existing = await admin.repositories.get(id).catch((error: unknown) => {
    if (!(error instanceof TreeDxApiError) || error.status !== 404 || current.verified) throw error;
  });
  const held = repository.parse(existing ?? z.object({ repo: repository }).parse(await admin.repositories.create({
    repositoryName: name, source: { type: 'empty' }, placement: { mode: 'local' },
  })).repo);
  if (held.repoId !== id || held.repositoryName !== name) throw new Error('TreeDX returned a different repository.');
  if (!exact) await admin.policy.createGrant({ actorId: current.actor, tenantId: current.tenant, repoIds: [id],
    capabilities: sharedCapabilities, refs: ['*'], paths: ['**'] });
  const client = new TreeDxClient({ baseUrl: grant.origin, token: current.token, timeoutMs: 5000 });
  const observed = repository.parse(await client.repositories.get(id));
  const scope = z.object({ effectiveScope: z.object({
    actorId: z.string(), tenantId: z.string(), repoIds: z.array(z.string()), capabilities: z.array(z.string()),
  }) }).parse(await client.effectiveScope()).effectiveScope;
  if (observed.repoId !== id || scope.actorId !== current.actor || scope.tenantId !== current.tenant ||
      scope.repoIds.length !== 1 || scope.repoIds[0] !== id || scope.capabilities.length !== sharedCapabilities.length ||
      !sharedCapabilities.every(capability => scope.capabilities.includes(capability))) {
    throw new Error('The shared TreeDX credential could not be verified.');
  }
}

function placementContext({ plan, target, dependency: { placement, inputs }, companionHostname }: DeploymentDependencyContext) {
  if (target.provider !== 'railway' || plan.environments.length !== 1) throw new Error('Use a reviewed Railway environment.');
  if (placement.mode === 'shared') return { binding: digest([placement.providerId, placement.serviceId,
    placement.contractVersion, ...(placement.local ? [placement.local.publicationId] : [placement.requestId, placement.approvalId])]),
    shared: true as const };
  if (placement.mode !== 'bundled') throw new Error('Select a TreeDX service placement.');
  const environment = plan.environments[0]!;
  const selected = placement;
  const companion = environment.services.find(row => row.name === selected.service);
  if (!companion || companion.port !== 4000 || companion.healthPath !== '/api/v1/ready' || companion.command ||
      companion.preDeployCommand || environment.domains.some(({ service }) => service === companion.name) ||
      !companion.env.some(({ name, literal }) => name === 'PLATFOLIO_TREEDX_BOOTSTRAP' && literal === 'v1') ||
      !environment.volumes?.some(({ service, mountPath }) => service === companion.name && mountPath === '/var/lib/treedx') ||
      inputs.some(({ service }) => service === companion.name) || !companionHostname) {
    throw new Error('The reviewed TreeDX companion needs a private verified bootstrap and data volume.');
  }
  const origin = 'http://' + companionHostname + ':4000';
  return { binding: digest(['bundled', selected.service]), bundled: { service: companion.name, origin } };
}

export const treeDxHosting: DeploymentDependencyAdapter = {
  capability: 'treedx@1',
  providers: ['railway'],
  modes: ['shared', 'bundled'],
  outputs: { origin: 'value', repository: 'value', token: 'secret' },
  renewable: true,
  async prepare(context) {
    const { target, plan, dependency, store, renewal } = context;
    const prepared = placementContext(context);
    const stable = digest([target.teamId, target.workspaceId!, target.id, plan.environments[0]!.name, dependency.id]);
    const name = 'platfolio-' + stable;
    const repo = repositoryId(name);
    const loaded = await store.read();
    const external = prepared.shared ? authority.safeParse(await store.authority()).data : undefined;
    if (prepared.shared && !external) throw new Error('Authorize the exact approved shared TreeDX service.');
    if (dependency.placement.mode === 'shared' && dependency.placement.local &&
        (!external || sharedOrigin(external.origin) !== dependency.placement.local.origin)) {
      throw new Error('The TreeDX authority must match the approved provider deployment.');
    }
    const binding = external ? digest([prepared.binding, sharedOrigin(external.origin), external.issuer, external.audience]) : prepared.binding;
    const existing = loaded.grant === undefined ? undefined : receipt.parse(loaded.grant);
    if (existing && existing.binding !== binding) throw new Error('Review a TreeDX data transfer before changing its storage placement.');
    if (renewal && (!existing?.verified || existing.appliedExpiresAt === undefined)) {
      throw new Error('Renew only a verified TreeDX placement.');
    }
    const durableSigner = prepared.bundled && (existing?.bundled ?? bundleSigner(stable));
    const issuer = durableSigner || external;
    if (!issuer) throw new Error('The selected TreeDX signer is unavailable.');
    const actor = 'platfolio-content-' + stable;
    const tenant = 'platfolio-' + stable;
    const reuse = existing && (renewal ? existing.renewal === renewal : existing.expiresAt > Date.now() + day * 2);
    const expiresAt = reuse ? existing.expiresAt : Math.max(Date.now() + day * 90, (existing?.expiresAt ?? 0) + 1);
    const credential = reuse ? existing.token : await token(issuer, actor, tenant,
      durableSigner ? bundledCapabilities : sharedCapabilities, expiresAt, repo);
    const next: Receipt = { binding, actor, tenant, token: credential, expiresAt,
      verified: existing?.verified ?? false, ...(durableSigner ? { bundled: durableSigner } : {}),
      ...(renewal ? { renewal } : {}),
      ...(existing?.appliedExpiresAt === undefined ? {} : { appliedExpiresAt: existing.appliedExpiresAt }) };
    let version = loaded.version;
    if (!reuse) await store.write(next, version++);
    if (external) {
      await placeShared(external, name, repo, next);
      if (!next.verified) {
        next.verified = true;
        await store.write(next, version++);
      }
    }
    const changed = next.appliedExpiresAt !== expiresAt || !reuse && Boolean(renewal);
    let companionInputs: Record<string, string> | undefined;
    if (prepared.bundled && durableSigner) {
      const bootstrapActor = 'platfolio-bootstrap-' + stable;
      const bootstrap = renewal ? 'disabled-on-renewal' : await token(issuer, bootstrapActor, tenant, bootstrapCapabilities, Date.now() + 20 * 60_000);
      companionInputs = {
        SECRET_KEY_BASE: durableSigner.secretKeyBase,
        TREEDX_JWT_ISSUER: issuer.issuer, TREEDX_JWT_AUDIENCE: issuer.audience,
        TREEDX_AUTH_VERIFIER: 'jwks_oidc', TREEDX_JWT_ALLOWED_ALGS: 'RS256',
        TREEDX_BOOTSTRAP_TRUST_ACTOR_ID: bootstrapActor, TREEDX_BOOTSTRAP_TRUST_TENANT_ID: tenant,
        TREEDX_BOOTSTRAP_TRUST_CAPABILITIES: bootstrapCapabilities.join(','),
        PLATFOLIO_TREEDX_JWKS: durableSigner.jwks, PLATFOLIO_TREEDX_BOOTSTRAP_TOKEN: bootstrap,
        PLATFOLIO_TREEDX_CONTENT_TOKEN: credential, PLATFOLIO_TREEDX_CONTENT_ACTOR: actor,
        PLATFOLIO_TREEDX_CONTENT_CAPABILITIES: bundledCapabilities.join(','),
        PLATFOLIO_TREEDX_REPOSITORY_NAME: name, PLATFOLIO_TREEDX_REPOSITORY_ID: repo,
      };
    }
    const origin = prepared.bundled?.origin ?? sharedOrigin(external!.origin);
    return { outputs: { origin, repository: repo, token: credential },
      ...(companionInputs ? { companionInputs } : {}),
      refresh: changed && existing?.appliedExpiresAt !== undefined,
      ...(changed ? { async complete() {
        await store.write({ ...next, verified: true, appliedExpiresAt: next.expiresAt }, version);
      } } : {}),
    };
  },
};
