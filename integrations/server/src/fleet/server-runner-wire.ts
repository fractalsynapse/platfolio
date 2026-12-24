import { createHash, createPublicKey, sign, verify, randomUUID, type KeyObject } from 'node:crypto';
import { z } from 'zod';
import { BlockList, isIP } from 'node:net';
import type { components } from '@platfolio/api-contract/product-types';

export type RunnerSchemas = components['schemas'];
export const runnerDigest = (data: Uint8Array | string) => 'sha256:' + createHash('sha256').update(data).digest('hex');
export function runnerCanonicalJson(value: unknown) {
  return JSON.stringify(value, (_key, current) =>
    current && typeof current === 'object' && !Array.isArray(current) ? Object.fromEntries(
      Object.keys(current).sort().map(key => [key, current[key]])) : current);
}
export const runnerDocumentDigest = (value: unknown) => runnerDigest(runnerCanonicalJson(value));
export const runnerFingerprint = (key: string) => 'SHA256:' + createHash('sha256').update(Buffer.from(key, 'base64url')).digest('base64url');

type RunnerNativePublisher = { id: string; origin: string; key: string };
const configuredNativePublisher = z.object({ releaseOrigin: z.string(), releaseKey: z.string().regex(/^[A-Za-z0-9_-]{43}$/) });
const configuredRunnerTrust = configuredNativePublisher.extend({
  jobKey: z.string().regex(/^[A-Za-z0-9_-]{43}$/).optional(),
  additionalPublishers: z.array(configuredNativePublisher).max(16).optional(),
});

export function runnerNativeTrust(config: string | undefined) {
  if (!config) return;
  const { jobKey, additionalPublishers, ...initial } = configuredRunnerTrust.parse(JSON.parse(config));
  const publishers = [initial, ...additionalPublishers ?? []].map(({ releaseKey: key, releaseOrigin: origin }): RunnerNativePublisher => {
    runnerPublicKey(key);
    const url = new URL(origin);
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
      throw new Error('Invalid native Server release origin');
    }
    return { id: 'ed25519-' + runnerFingerprint(key).slice('SHA256:'.length), origin, key };
  });
  return { jobKey, publishers };
}

export function nativePublisherForAsset(publishers: readonly RunnerNativePublisher[], publisherId: string, asset: string) {
  const url = new URL(asset);
  return publishers.find(publisher => {
    const scope = new URL(publisher.origin);
    return publisher.id === publisherId && url.origin === scope.origin &&
      url.pathname.startsWith(scope.pathname.replace(/\/$/, '') + '/');
  });
}

export async function fetchNativeRunnerAsset(scope: URL, asset: URL, signal: AbortSignal, request: typeof fetch = fetch) {
  const prefix = scope.pathname.replace(/\/$/, '') + '/';
  if (scope.protocol !== 'https:' || scope.username || scope.password || scope.search || scope.hash ||
      asset.origin !== scope.origin || !asset.pathname.startsWith(prefix) || asset.username || asset.password || asset.search || asset.hash) {
    throw new Error('The native asset is outside the configured release origin');
  }
  const githubRelease = scope.origin === 'https://github.com' &&
    prefix.startsWith('/fractalsynapse/platfolio/releases/download/');
  const response = await request(asset, { redirect: githubRelease ? 'manual' : 'error', signal });
  if (!githubRelease || response.status !== 302) return response;
  const location = response.headers.get('location');
  await response.body?.cancel();
  const destination = location && URL.parse(location);
  if (!destination || destination.origin !== 'https://release-assets.githubusercontent.com' ||
      !destination.pathname.startsWith('/github-production-release-asset/') || destination.username || destination.password || destination.hash) {
    throw new Error('The native release redirect is outside GitHub’s release asset service');
  }
  return request(destination, { redirect: 'error', signal });
}

export function runnerPublicKey(raw: string) {
  const bytes = Buffer.from(raw, 'base64url');
  if (bytes.length !== 32 || bytes.toString('base64url') !== raw) throw new Error('Invalid runner public key');
  return createPublicKey({ key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), bytes]), type: 'spki', format: 'der' });
}

export function runnerRawKey(key: KeyObject) {
  if (key.asymmetricKeyType !== 'ed25519') throw new Error('Expected Ed25519 runner key');
  return (key.type === 'public' ? key : createPublicKey(key)).export({ format: 'jwk' }).x!;
}

const proofType = 'platfolio-server-runner-proof+jwt';
const jobType = 'platfolio-server-runner-job+jwt';
const proofClaims = z.strictObject({
  iss: z.uuid(), sub: z.uuid(), aud: z.string().max(300), hubId: z.string().max(160), teamId: z.string().max(160),
  iat: z.number().int(), exp: z.number().int(), jti: z.uuid(), method: z.enum(['GET', 'POST']),
  path: z.string().startsWith('/').max(600), bodyDigest: z.string().regex(/^sha256:[a-f0-9]{64}$/),
  requestKey: z.string().min(16).max(160).optional(),
});
type ProofTarget = { method: 'GET' | 'POST'; path: string; body: string; requestKey?: string };

function readToken(token: string, type: string, size: number) {
  if (token.length > size) return;
  const [header, body, signature, extra] = token.split('.');
  if (!header || !body || !signature || extra !== undefined || ![header, body, signature].every(value => /^[\w-]+$/.test(value))) return;
  try {
    const protectedHeader = z.strictObject({ alg: z.literal('Ed25519'), typ: z.literal(type), kid: z.string().max(120).optional(),
      ...(type === fleetDelegationType ? { publicKey: z.string().regex(/^[A-Za-z0-9_-]{43}$/) } : {}),
    })
      .parse(JSON.parse(Buffer.from(header, 'base64url').toString('utf8')));
    const bytes = Buffer.from(signature, 'base64url');
    if (bytes.length !== 64 || bytes.toString('base64url') !== signature) return;
    return { header: protectedHeader, payload: JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as unknown,
      signed: Buffer.from(header + '.' + body), signature: bytes };
  } catch { return; }
}

function writeToken(type: string, payload: object, key: KeyObject, kid?: string, publicKey?: string) {
  const header = Buffer.from(JSON.stringify({ alg: 'Ed25519', typ: type, ...(kid ? { kid } : {}), ...(publicKey ? { publicKey } : {}) })).toString('base64url');
  const body = header + '.' + Buffer.from(runnerCanonicalJson(payload)).toString('base64url');
  return body + '.' + sign(null, Buffer.from(body), key).toString('base64url');
}

const ownerSetupType = 'platfolio-server-owner-setup+jwt';
const ownerSetupClockSkewMs = 5_000;
const ownerSetupDigest = z.string().regex(/^sha256:[a-f0-9]{64}$/);
const ownerSetupScopeSchema = z.strictObject({
  hubSite: z.url(), hubApi: z.url(), spokeId: z.string().min(1).max(160),
  teamId: z.string().min(1).max(160), runnerId: z.string().min(1).max(160),
  placementId: z.string().min(1).max(160), bindingRevision: z.number().int().positive(),
  site: z.url(), api: z.url(), identity: z.url(), owner: ownerSetupDigest,
});
export const workspaceBootstrapMount = '/run/platfolio-bootstrap';
export const workspaceBootstrapPurpose = z.enum(['owner', 'identity_admin']);
export type WorkspaceBootstrapPurpose = z.infer<typeof workspaceBootstrapPurpose>;
const bootstrapAccess = z.enum(['available', 'complete', 'unavailable', 'unmanaged']);
export const workspaceBootstrapAccess = z.strictObject({ owner: bootstrapAccess, identity_admin: bootstrapAccess });

const ownerSetupClaims = ownerSetupScopeSchema.extend({
  credentialPurpose: workspaceBootstrapPurpose.optional(),
  browserChallenge: ownerSetupDigest, id: z.uuid(), issuedAt: z.number().int(), expiresAt: z.number().int(),
});
export const ownerSetupTrustSchema = ownerSetupScopeSchema.extend({
  issuerKey: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
});
export type ServerOwnerSetupScope = z.infer<typeof ownerSetupScopeSchema>;
export type ServerOwnerSetupTrust = z.infer<typeof ownerSetupTrustSchema>;
export type ServerOwnerSetupClaims = z.infer<typeof ownerSetupClaims>;

export const serverOwnerFingerprint = (email: string) => runnerDigest(email.trim().toLowerCase());

export function signServerOwnerSetup(claims: ServerOwnerSetupClaims, key: KeyObject) {
  return writeToken(ownerSetupType, ownerSetupClaims.parse(claims), key, runnerFingerprint(runnerRawKey(key)));
}

export function verifyServerOwnerSetup(input: string, trust: ServerOwnerSetupTrust, verifier: string, now: number) {
  const envelope = readToken(input, ownerSetupType, 8192);
  const claims = ownerSetupClaims.safeParse(envelope?.payload);
  if (!claims.success || !envelope || envelope.header.kid !== runnerFingerprint(trust.issuerKey)) return;
  const { issuerKey, ...scope } = trust;
  const { browserChallenge, id, issuedAt, expiresAt, credentialPurpose, ...addressed } = claims.data;
  if (browserChallenge !== runnerDigest(verifier) || issuedAt > now + ownerSetupClockSkewMs ||
      expiresAt <= now || expiresAt <= issuedAt || expiresAt - issuedAt > 300_000 ||
      runnerDocumentDigest(scope) !== runnerDocumentDigest(addressed)) return;
  if (verify(null, envelope.signed, runnerPublicKey(issuerKey), envelope.signature)) return { id, expiresAt, credentialPurpose };
}

export function writeRunnerProof(target: ProofTarget, scope: RunnerSchemas['ServerRunnerScope'], runner: string,
  api: string, key: KeyObject, now = Date.now()) {
  const iat = Math.floor(now / 1000);
  return writeToken(proofType, { ...scope, iss: runner, sub: runner, aud: api, iat, exp: iat + 60, jti: randomUUID(),
    method: target.method, path: target.path, bodyDigest: runnerDigest(target.body),
    ...(target.requestKey ? { requestKey: target.requestKey } : {}) }, key);
}

export function readRunnerProof(token: string, target: ProofTarget, hub: string, api: string, now: number) {
  const parsed = readToken(token, proofType, 4096);
  const proof = proofClaims.safeParse(parsed?.payload);
  if (!parsed || !proof.success || parsed.header.kid) return;
  const claims = proof.data;
  const timestamp = Math.floor(now / 1000);
  if (claims.hubId !== hub || claims.aud !== api || claims.iss !== claims.sub || claims.iat > timestamp ||
      claims.exp <= timestamp || claims.exp - claims.iat > 60 || claims.method !== target.method ||
      claims.path !== target.path || claims.requestKey !== target.requestKey || claims.bodyDigest !== runnerDigest(target.body)) return;
  return { ...parsed, claims };
}

export function verifyRunnerProof(proof: { signed: Uint8Array; signature: Uint8Array }, key: string) {
  return verify(null, proof.signed, runnerPublicKey(key), proof.signature);
}

export function signRunnerJob(job: RunnerSchemas['ServerRunnerJob'], key: KeyObject) {
  return writeToken(jobType, job, key, runnerFingerprint(runnerRawKey(key)));
}

export function verifyRunnerJob(envelope: string, key: string) {
  const job = readToken(envelope, jobType, 131072);
  return job && job.header.kid === runnerFingerprint(key) && verify(null, job.signed, runnerPublicKey(key), job.signature)
    ? job.payload : undefined;
}

const installationProofType = 'platfolio-server-runner-installation-proof+jwt';
const assignmentType = 'platfolio-server-fabric-assignment+jwt';
const installFormat = 'platfolio-server-install-profile-v1';
const installationProofClaims = proofClaims.omit({ hubId: true }).extend({
  installationId: z.string().min(1).max(160),
  installationRole: z.enum(['hub', 'spoke']),
  targetId: z.string().min(1).max(160),
  installProfileDigest: z.string().regex(/^sha256:[a-f0-9]{64}$/),
});

export function writeInstallationRunnerProof(target: ProofTarget,
  receipt: Pick<RunnerSchemas['ServerRunnerProfileReceipt'], 'scope' | 'targetId' | 'runnerId' | 'installProfileDigest'>,
  api: string, key: KeyObject, now = Date.now()) {
  const iat = Math.floor(now / 1000);
  return writeToken(installationProofType, { ...receipt.scope, targetId: receipt.targetId,
    installProfileDigest: receipt.installProfileDigest, iss: receipt.runnerId, sub: receipt.runnerId, aud: api,
    iat, exp: iat + 60, jti: randomUUID(), method: target.method, path: target.path, bodyDigest: runnerDigest(target.body),
    ...(target.requestKey ? { requestKey: target.requestKey } : {}) }, key);
}

export function readInstallationRunnerProof(token: string, target: ProofTarget,
  issuer: Omit<RunnerSchemas['ServerRunnerIssuerScope'], 'teamId'>, api: string, now: number) {
  const parsed = readToken(token, installationProofType, 4096);
  const proof = installationProofClaims.safeParse(parsed?.payload);
  if (!parsed || !proof.success || parsed.header.kid) return;
  const claims = proof.data;
  const timestamp = Math.floor(now / 1000);
  if (claims.installationId !== issuer.installationId || claims.installationRole !== issuer.installationRole ||
      claims.aud !== api || claims.iss !== claims.sub || claims.iat > timestamp || claims.exp <= timestamp ||
      claims.exp - claims.iat > 60 || claims.method !== target.method || claims.path !== target.path ||
      claims.requestKey !== target.requestKey || claims.bodyDigest !== runnerDigest(target.body)) return;
  return { ...parsed, claims };
}

const profileTranscript = (body: Uint8Array) => Buffer.concat([Buffer.from(installFormat), Buffer.of(0), body]);

// These limits validate listener facts, never identify the operator's network.
const privateAddresses = new BlockList();
privateAddresses.addSubnet('10.0.0.0', 8, 'ipv4');
privateAddresses.addSubnet('172.16.0.0', 12, 'ipv4');
privateAddresses.addSubnet('192.168.0.0', 16, 'ipv4');
privateAddresses.addSubnet('fc00::', 7, 'ipv6');
export function privateDiscoveryAddress(value: string) {
  const family = isIP(value);
  return family === 4 ? privateAddresses.check(value, 'ipv4') : family === 6 && !value.includes('%') && privateAddresses.check(value, 'ipv6');
}

export const defaultRunnerFleet = 'default-runner-fleet';
export const runnerDiscoveryProtocol = 'server-runner-discovery-v1';
type DiscoveryProfile = RunnerSchemas['ServerRunnerDiscoveryInstallerProfile'];
export const runnerDiscoveryPlatforms = ['debian-x86_64', 'debian-arm64', 'rhel-x86_64', 'rhel-arm64'] as const;

export function runnerDiscoveryMatrix(packages: DiscoveryProfile['packages']) {
  const first = packages[0];
  return Boolean(first && packages.length === runnerDiscoveryPlatforms.length &&
    runnerDiscoveryPlatforms.every(platform => packages.some(pkg => pkg.platform === platform)) &&
    packages.every(pkg => pkg.protocol === runnerDiscoveryProtocol && pkg.integrationReleaseId === first.integrationReleaseId &&
      pkg.bundleDigest === first.bundleDigest && pkg.descriptorDigest === first.descriptorDigest && pkg.publisherKeyId === first.publisherKeyId &&
      pkg.launcher === first.launcher && pkg.launcherDigest === first.launcherDigest));
}

export function runnerDiscoveryProfileBytes(profile: DiscoveryProfile) {
  return Buffer.from(runnerDiscoveryProtocol + '\0' + runnerCanonicalJson(profile));
}

export function signRunnerDiscoveryProfile(profile: DiscoveryProfile, key: KeyObject) {
  const bytes = runnerDiscoveryProfileBytes(profile);
  return { profile, profileDigest: runnerDigest(bytes), signature: sign(null, bytes, key).toString('base64url') };
}

export function verifyRunnerDiscoveryProfile(installer: Pick<RunnerSchemas['ServerRunnerDiscoveryInstallerBatch']['installers'][number],
  'profile' | 'profileDigest' | 'signature'>, issuerKey: string) {
  const bytes = runnerDiscoveryProfileBytes(installer.profile);
  const signature = Buffer.from(installer.signature, 'base64url');
  return signature.length === 64 && signature.toString('base64url') === installer.signature &&
    runnerDigest(bytes) === installer.profileDigest && verify(null, bytes, runnerPublicKey(issuerKey), signature);
}

export function signRunnerInstallProfile(payload: RunnerSchemas['ServerRunnerInstallProfilePayload'],
  key: KeyObject): RunnerSchemas['ServerRunnerInstallProfile'] {
  const bytes = Buffer.from(runnerCanonicalJson(payload));
  return { format: installFormat, signerId: 'ed25519-' + runnerFingerprint(runnerRawKey(key)).slice('SHA256:'.length),
    payload: bytes.toString('base64url'), installProfileDigest: runnerDigest(bytes),
    signature: sign(null, profileTranscript(bytes), key).toString('base64url') };
}

export function verifyRunnerInstallProfile(profile: RunnerSchemas['ServerRunnerInstallProfile'], trustedKey: string) {
  if (profile.format !== installFormat || profile.payload.length > 65536 ||
      profile.signerId !== 'ed25519-' + runnerFingerprint(trustedKey).slice('SHA256:'.length)) return;
  const bytes = Buffer.from(profile.payload, 'base64url');
  const signature = Buffer.from(profile.signature, 'base64url');
  if (bytes.toString('base64url') !== profile.payload || signature.length !== 64 ||
      signature.toString('base64url') !== profile.signature || runnerDigest(bytes) !== profile.installProfileDigest ||
      !verify(null, profileTranscript(bytes), runnerPublicKey(trustedKey), signature)) return;
  return JSON.parse(bytes.toString('utf8')) as unknown;
}

export function signFabricAssignment(assignment: RunnerSchemas['ServerFabricAssignment'], key: KeyObject) {
  return writeToken(assignmentType, assignment, key, runnerFingerprint(runnerRawKey(key)));
}

export function verifyFabricAssignment(envelope: string, key: string) {
  const assignment = readToken(envelope, assignmentType, 65536);
  if (assignment && assignment.header.kid === runnerFingerprint(key) && verify(null, assignment.signed, runnerPublicKey(key), assignment.signature)) {
    return assignment.payload;
  }
}

const fleetProofType = 'platfolio-server-fleet-runner-proof+jwt';
const fleetUpdateType = 'platfolio-server-fleet-update+jwt';
const fleetProofClaims = proofClaims.omit({ hubId: true, teamId: true, iss: true, sub: true }).extend({
  fleetId: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._~-]{0,159}$/),
  runnerId: z.uuid(),
  bindingRevision: z.number().int().positive(),
});

type FleetProofBinding = Pick<z.infer<typeof fleetProofClaims>, 'fleetId' | 'runnerId' | 'bindingRevision'>;

export function writeFleetRunnerProof(target: ProofTarget, binding: FleetProofBinding, audience: string, key: KeyObject, now: number) {
  const iat = Math.floor(now / 1000);
  return writeToken(fleetProofType, { ...binding, aud: audience, iat, exp: iat + 60, jti: randomUUID(),
    method: target.method, path: target.path, bodyDigest: runnerDigest(target.body),
    ...(target.requestKey ? { requestKey: target.requestKey } : {}) }, key);
}

export function readFleetRunnerProof(token: string, target: ProofTarget, fleetId: string, runnerId: string, audience: string, now: number) {
  const envelope = readToken(token, fleetProofType, 4096);
  const proof = fleetProofClaims.safeParse(envelope?.payload);
  if (!envelope || !proof.success || envelope.header.kid) return;
  const { data: claims } = proof;
  const timestamp = Math.floor(now / 1000);
  if (claims.fleetId !== fleetId || claims.runnerId !== runnerId || claims.aud !== audience ||
      claims.iat > timestamp || claims.exp <= timestamp || claims.exp - claims.iat > 60 ||
      claims.method !== target.method || claims.path !== target.path || claims.requestKey !== target.requestKey ||
      claims.bodyDigest !== runnerDigest(target.body)) return;
  return { ...envelope, claims };
}

export function signFleetUpdate(assignment: RunnerSchemas['SharedServerFleetUpdateAssignment'], key: KeyObject) {
  return writeToken(fleetUpdateType, assignment, key, runnerFingerprint(runnerRawKey(key)));
}

export function verifyFleetUpdate(envelope: string, issuerKey: string) {
  const update = readToken(envelope, fleetUpdateType, 65536);
  return update && update.header.kid === runnerFingerprint(issuerKey) && verifyRunnerProof(update, issuerKey)
    ? update.payload : undefined;
}

const fleetRouteType = 'platfolio-server-fleet-routes+jwt';

export function signFleetRoutes(configuration: RunnerSchemas['SharedServerFleetRouteConfiguration'], key: KeyObject) {
  return writeToken(fleetRouteType, configuration, key, runnerFingerprint(runnerRawKey(key)));
}

export function verifyFleetRoutes(envelope: string, issuerKey: string) {
  const routes = readToken(envelope, fleetRouteType, 262144);
  return routes && routes.header.kid === runnerFingerprint(issuerKey) && verifyRunnerProof(routes, issuerKey)
    ? routes.payload : undefined;
}

const fleetDelegationType = 'platfolio-server-fleet-delegation+jwt';

export function signFleetDelegationDecision(claims: RunnerSchemas['SharedServerFleetDelegationDecisionClaims'], key: KeyObject) {
  const publicKey = runnerRawKey(key);
  return { signedDecision: writeToken(fleetDelegationType, claims, key, runnerFingerprint(publicKey), publicKey) };
}

export function verifyFleetDelegationDecision(envelope: string, issuerKey: string) {
  const decision = readToken(envelope, fleetDelegationType, 16384);
  return decision && decision.header.kid === runnerFingerprint(issuerKey) && decision.header.publicKey === issuerKey && verifyRunnerProof(decision, issuerKey)
    ? decision.payload : undefined;
}

export function fleetDelegationSigner(envelope: string) {
  const publicKey = readToken(envelope, fleetDelegationType, 16384)?.header.publicKey;
  return typeof publicKey === 'string' ? publicKey : undefined;
}

type FleetTransportClaims = RunnerSchemas['DelegatedServerFleetApprovalClaims'] | RunnerSchemas['DelegatedServerFleetInputAuthorityClaims'];
const fleetTransportTypes = {
  approval: 'platfolio-server-fleet-apply+jwt',
  inputs: 'platfolio-server-fleet-inputs+jwt',
} as const;

export function signFleetTransport(purpose: keyof typeof fleetTransportTypes, claims: FleetTransportClaims, key: KeyObject) {
  return writeToken(fleetTransportTypes[purpose], claims, key, runnerFingerprint(runnerRawKey(key)));
}

export function readFleetTransport(purpose: keyof typeof fleetTransportTypes, token: string, issuerKey: string) {
  const envelope = readToken(token, fleetTransportTypes[purpose], 16384);
  if (envelope?.header.kid === runnerFingerprint(issuerKey) && verifyRunnerProof(envelope, issuerKey)) return envelope.payload;
}
