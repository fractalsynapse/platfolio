import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { marketplacePublicationDigest, marketplacePublicationPath, type MarketplacePublicationIntent } from '../../contracts/src/marketplace-publication.ts';
import { marketplaceListingTarget, type MarketplaceListingOperation } from './marketplace-listing-proof.ts';
import { serviceRelayTarget, type ServiceRelayOperation } from './service-relay-proof.ts';
export { marketplaceListingPaths, marketplaceListingTarget, type MarketplaceListingOperation } from './marketplace-listing-proof.ts';
export { serviceRelayPaths, serviceRelayTarget, type ServiceRelayOperation } from './service-relay-proof.ts';

const id = /^[A-Za-z0-9_-]{1,128}$/;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const keyPattern = /^[A-Za-z0-9_-]{43}$/;
const bridgeHeader = (operation: string) =>
  Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'platfolio-marketplace-' + operation + '+jwt' })).toString('base64url');
const lifetime = 60;
export const marketplaceEnrollmentPath = '/api/v2/bridge/marketplace/enrollments';
export const marketplaceAcquisitionPath = '/api/v2/bridge/marketplace/acquisitions';
export const sharedServiceDiscoveryPath = '/api/v2/bridge/shared-services';
export type SharedServiceQuery = { serviceId?: string | undefined; capability?: string | undefined; contractVersion?: string | undefined;
  limit?: number | undefined; cursor?: string | undefined };
const serviceQueryHash = ({ serviceId, capability, contractVersion, limit, cursor }: SharedServiceQuery) =>
  createHash('sha256').update(JSON.stringify([serviceId ?? null, capability ?? null, contractVersion ?? null, limit ?? null, cursor ?? null])).digest('hex');
type Acquisition = { releaseId: string; orderId?: string; requestKey: string };
const selectionHash = ({ releaseId, orderId, requestKey }: Acquisition) =>
  createHash('sha256').update(JSON.stringify([releaseId, orderId ?? null, requestKey])).digest('hex');
type Publication = { serviceId: string; requestKey: string; description: string; name: string; version: string; capability: string;
  availability: string; audience: string; allowedHubTeamIds?: string[] | undefined; releaseId?: string | undefined };
const servicePublicationPath = (id: string) => sharedServiceDiscoveryPath + '/' + encodeURIComponent(id);
const servicePublicationHash = ({ requestKey, description, name, version, capability, availability, audience, allowedHubTeamIds, releaseId }: Publication) =>
  createHash('sha256').update(JSON.stringify([requestKey, description, name, version, capability, availability, audience,
    allowedHubTeamIds ?? null, releaseId ?? null])).digest('hex');
type ReleasePhase = MarketplacePublicationIntent & { phase: 'begin' | 'finalize'; intakeId?: string };
const releaseSelection = (input: ReleasePhase, requestKey: string) => marketplacePublicationDigest([
  requestKey, input.planId, input.draftReleaseId, input.digest, input.phase, input.intakeId ?? null, input.projection,
]);
type Withdrawal = Pick<Publication, 'serviceId' | 'requestKey'>;
const serviceWithdrawalHash = ({ requestKey }: Withdrawal) => createHash('sha256').update(JSON.stringify(['DELETE', requestKey])).digest('hex');

export type MarketplaceExtensionRequest = {
  path: string;
  method: 'GET' | 'POST';
  cursor?: string | undefined;
  requestKey?: string | undefined;
  body?: string | undefined;
};

function extensionTarget({ path, method, cursor, requestKey, body }: MarketplaceExtensionRequest) {
  if (!/^\/api\/v2\/bridge\/extensions\/[a-z][a-z0-9-]{0,63}(?:\/[A-Za-z0-9][A-Za-z0-9._~-]{0,159}){1,10}$/.test(path) ||
      (method === 'GET' ? body !== undefined || requestKey !== undefined : cursor !== undefined || !requestKey || !body)) return;
  return createHash('sha256').update(JSON.stringify([method, path, cursor ?? '', requestKey ?? '', body ?? ''])).digest('hex');
}

export interface EnrollmentPlacement {
  intentId: string;
  spokeId: string;
  hubTeamId: string;
  actorId: string;
  hub: string;
}

function valid(value: Partial<EnrollmentPlacement>) {
  return [value.intentId, value.spokeId].every((part) => typeof part === 'string' && uuid.test(part)) &&
    [value.hubTeamId, value.actorId].every((part) => typeof part === 'string' && id.test(part));
}

const mac = (key: string, value: string) => createHmac('sha256', key).update(value).digest('base64url');
export const marketplaceCredentialDigest = (value: string) => createHash('sha256').update(value).digest('hex');
const fields = (value: EnrollmentPlacement) => [value.intentId, value.spokeId, value.hubTeamId, value.actorId, value.hub];
const grantKey = (secret: string, value: EnrollmentPlacement) => mac(secret, 'platfolio:marketplace-placement:v1:' + JSON.stringify(fields(value)));

function registryCredential(key: string, reauthorizationId?: string) {
  return mac(key, 'platfolio:marketplace-registry:v1' + (reauthorizationId ? ':' + reauthorizationId : ''));
}

function freshConsent(value: unknown, launchIntentId: string): value is string {
  return typeof value === 'string' && uuid.test(value) && value !== launchIntentId;
}

export function marketplaceEnrollmentPlacement(secret: string, placement: EnrollmentPlacement & { teamLabel?: string }) {
  if (!valid(placement)) throw new Error('Enrollment must match a verified marketplace placement');
  return JSON.stringify({ ...placement, key: grantKey(secret, placement) });
}

export function spokeMarketplaceEnrollment(raw: string, hub: string) {
  const value = JSON.parse(raw) as EnrollmentPlacement & { key: string; teamLabel?: string };
  if (!value || !valid(value) || value.hub !== hub || typeof value.key !== 'string' || !keyPattern.test(value.key)) {
    throw new Error('Invalid worker marketplace enrollment placement');
  }
  const { intentId, spokeId, hubTeamId, actorId, key } = value;
  function sign(path: string, purpose: string, now: number, reauthorizationId?: string, selection?: string) {
    if (reauthorizationId !== undefined && !freshConsent(reauthorizationId, intentId)) throw new Error('Use a fresh marketplace authorization');
    const iat = Math.floor(now / 1000);
    const payload = Buffer.from(JSON.stringify({ aud: hub + path, sub: spokeId, jti: intentId, hubTeamId, actorId,
      iat, exp: iat + lifetime, ...(reauthorizationId ? { reauthorizationId } : {}), ...(selection ? { selection } : {}) })).toString('base64url');
    const data = bridgeHeader(purpose) + '.' + payload;
    return data + '.' + mac(key, data);
  }
  return {
    intentId, spokeId, hubTeamId, teamLabel: typeof value.teamLabel === 'string' && value.teamLabel.length <= 256 ? value.teamLabel : undefined,
    credential: registryCredential(key),
    credentialFor(reauthorizationId: string) {
      if (!freshConsent(reauthorizationId, intentId)) throw new Error('Use a fresh marketplace authorization');
      return registryCredential(key, reauthorizationId);
    },
    proof(now = Date.now(), reauthorizationId?: string) {
      return sign(marketplaceEnrollmentPath, 'enrollment', now, reauthorizationId);
    },
    acquisitionProof(selection: Acquisition, reauthorizationId?: string, now = Date.now()) {
      return sign(marketplaceAcquisitionPath, 'acquisition', now, reauthorizationId, selectionHash(selection));
    },
    releaseSubmissionProof(input: ReleasePhase, requestKey: string, reauthorizationId?: string, now = Date.now()) {
      const selection = releaseSelection(input, requestKey);
      return { grant: sign(marketplacePublicationPath, 'submit-release', now, reauthorizationId, selection),
        approval: sign(marketplacePublicationPath, 'approved-release', now, reauthorizationId, selection) };
    },
    sharedServiceDiscoveryProof(query: SharedServiceQuery, reauthorizationId?: string, now = Date.now()) {
      return sign(sharedServiceDiscoveryPath, 'discover-shared-services', now, reauthorizationId, serviceQueryHash(query));
    },
    sharedServicePublicationProof(input: Publication, reauthorizationId?: string, now = Date.now()) {
      return sign(servicePublicationPath(input.serviceId), 'publish-shared-service', now, reauthorizationId, servicePublicationHash(input));
    },
    sharedServiceWithdrawalProof(input: Withdrawal, reauthorizationId?: string, now = Date.now()) {
      return sign(servicePublicationPath(input.serviceId), 'withdraw-shared-service', now, reauthorizationId, serviceWithdrawalHash(input));
    },
    listingDecisionProof(operation: MarketplaceListingOperation, reauthorizationId?: string, now = Date.now()) {
      const { path, purpose, digest } = marketplaceListingTarget(operation);
      const grant = sign(path, purpose, now, reauthorizationId, digest);
      return 'decision' in operation
        ? { grant, approval: sign(path, 'approved-' + purpose, now, reauthorizationId, digest) } : { grant };
    },
    extensionProof(input: MarketplaceExtensionRequest, reauthorizationId?: string, now = Date.now()) {
      const selection = extensionTarget(input);
      if (!selection) throw new Error('Invalid Marketplace extension request');
      return sign(input.path, 'extension-bridge', now, reauthorizationId, selection);
    },
    serviceRelayProof(operation: ServiceRelayOperation, reauthorizationId?: string, now = Date.now()) {
      const { path, purpose, digest } = serviceRelayTarget(operation);
      return sign(path, purpose, now, reauthorizationId, digest);
    },
  };
}

function verifyBridge(secret: string, hub: string, token: string, now: number,
  path: string, purpose: string, selection?: string) {
  const header = bridgeHeader(purpose);
  const pattern = /^([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]{1,2048})\.([A-Za-z0-9_-]{43})$/;
  const match = pattern.exec(token);
  if (!match || match[1] !== header) return;
  try {
    const payload = match[2]!;
    const signature = match[3]!;
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      aud: string; sub: string; jti: string; hubTeamId: string; actorId: string; iat: number; exp: number;
      reauthorizationId?: string; selection?: string;
    };
    const placement = { intentId: claims.jti, spokeId: claims.sub, hubTeamId: claims.hubTeamId, actorId: claims.actorId, hub };
    const time = Math.floor(now / 1000);
    if (!valid(placement) || claims.aud !== hub + path || claims.selection !== selection ||
        (claims.reauthorizationId !== undefined && !freshConsent(claims.reauthorizationId, placement.intentId)) ||
      !Number.isSafeInteger(claims.iat) || claims.iat > time + 5 || claims.exp <= time || claims.exp !== claims.iat + lifetime) return;
    const key = grantKey(secret, placement);
    if (!timingSafeEqual(Buffer.from(signature), Buffer.from(mac(key, header + '.' + payload)))) return;
    return { ...placement, reauthorizationId: claims.reauthorizationId, expiresAt: new Date(claims.exp * 1000).toISOString(),
      registryDigest: marketplaceCredentialDigest(registryCredential(key, claims.reauthorizationId)) };
  } catch { return; }
}


export function verifyMarketplaceEnrollment(secret: string, hub: string, token: string, now = Date.now()) {
  return verifyBridge(secret, hub, token, now, marketplaceEnrollmentPath, 'enrollment');
}

export function verifyMarketplaceAcquisition(secret: string, hub: string, token: string, selection: Acquisition, now = Date.now()) {
  return verifyBridge(secret, hub, token, now, marketplaceAcquisitionPath, 'acquisition', selectionHash(selection));
}

export function verifySharedServiceDiscovery(secret: string, hub: string, token: string, query: SharedServiceQuery, now = Date.now()) {
  return verifyBridge(secret, hub, token, now, sharedServiceDiscoveryPath, 'discover-shared-services', serviceQueryHash(query));
}

export function verifySharedServicePublication(secret: string, hub: string, token: string, input: Publication, now = Date.now()) {
  return verifyBridge(secret, hub, token, now, servicePublicationPath(input.serviceId), 'publish-shared-service', servicePublicationHash(input));
}

export function verifySharedServiceWithdrawal(secret: string, hub: string, token: string, input: Withdrawal, now = Date.now()) {
  return verifyBridge(secret, hub, token, now, servicePublicationPath(input.serviceId), 'withdraw-shared-service', serviceWithdrawalHash(input));
}

export function verifyMarketplaceListingDecision(secret: string, hub: string, token: string,
  operation: MarketplaceListingOperation, approval?: string, now = Date.now()) {
  const { path, purpose, digest } = marketplaceListingTarget(operation);
  const grant = verifyBridge(secret, hub, token, now, path, purpose, digest);
  if (!grant || !('decision' in operation)) return approval === undefined ? grant : undefined;
  const owner = approval && verifyBridge(secret, hub, approval, now, path, 'approved-' + purpose, digest);
  if (owner && owner.spokeId === grant.spokeId && owner.intentId === grant.intentId &&
      owner.registryDigest === grant.registryDigest && owner.hubTeamId === grant.hubTeamId &&
      owner.actorId === grant.actorId) return grant;
}

export function verifyMarketplaceExtension(secret: string, hub: string, token: string, input: MarketplaceExtensionRequest, now = Date.now()) {
  const selection = extensionTarget(input);
  return selection ? verifyBridge(secret, hub, token, now, input.path, 'extension-bridge', selection) : undefined;
}

export function verifyServiceRelay(secret: string, hub: string, token: string, operation: ServiceRelayOperation, now = Date.now()) {
  const { path, purpose, digest } = serviceRelayTarget(operation);
  return verifyBridge(secret, hub, token, now, path, purpose, digest);
}

export function verifyReleaseSubmission(secret: string, hub: string, token: string, approval: string,
  input: ReleasePhase, requestKey: string, now = Date.now()) {
  const selection = releaseSelection(input, requestKey);
  const grant = verifyBridge(secret, hub, token, now, marketplacePublicationPath, 'submit-release', selection);
  const approved = verifyBridge(secret, hub, approval, now, marketplacePublicationPath, 'approved-release', selection);
  if (grant && approved && grant.intentId === approved.intentId && grant.spokeId === approved.spokeId &&
      grant.hubTeamId === approved.hubTeamId && grant.actorId === approved.actorId &&
      grant.registryDigest === approved.registryDigest) return grant;
}
