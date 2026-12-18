import { ENDPOINTS } from '../../../api-contract/src/generated/types.ts';
import { createHash, randomBytes } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { FREE_STARTER_RELEASE, MARKETPLACE_RELEASES, readMarketplaceListing, templateCatalogEntry } from '../../../manifest/src/template-catalog.ts';
import type { customerOpenBao, MarketplaceGrant } from './customer-openbao.ts';
import {
  MarketplaceArtifactGrantSchema, MarketplaceAcquisitionReceiptSchema, marketplacePlatformDescriptorDigest, type MarketplacePlatformAcquisitionInput,
} from '../../../contracts/src/marketplace-release.ts';
import { marketplacePublicationPath, type MarketplacePublicationIntent } from '../../../contracts/src/marketplace-publication.ts';
import { matchesMarketplaceRelease } from '../../../contracts/src/marketplace-install.ts';
import { projectServiceAdvertisement, type ServiceAdvertisement } from '../../../contracts/src/service-advertisements.ts';
import { createServiceRelayKey } from '../../../contracts/src/service-relay-crypto.ts';
import { createServiceBindingSigningKey } from '../../../contracts/src/service-binding-peer.ts';
import { marketplaceAcquisitionPath, marketplaceEnrollmentPath, serviceRelayTarget, sharedServiceDiscoveryPath,
  type MarketplaceExtensionRequest, type ServiceRelayOperation, type SharedServiceQuery,
  spokeMarketplaceEnrollment } from '../../../workspaces/src/marketplace-enrollment.ts';
import type { components } from '../../../api-contract/src/generated/product.d.ts';

const { template, version, revision } = FREE_STARTER_RELEASE;
const release = { template, version, revision };
const receipt = { ...FREE_STARTER_RELEASE, repo: templateCatalogEntry(template).repo };
const handoffPattern = /^([0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}):([A-Za-z0-9_-]{43})$/;

type Vault = Pick<ReturnType<typeof customerOpenBao>, 'status' | 'readMarketplaceGrant' | 'writeMarketplaceGrant'>;
type UploadRelease = (ticket: components['schemas']['PublicationIntake'], projection: components['schemas']['ReleasePublicationProjection']) => Promise<void>;
type ConnectionState = 'unconfigured' | 'openbao-required' | 'disconnected' | 'connected' | 'unavailable';

import type { CustomerHostingCommand } from '../../../contracts/src/customer-hosting-commands.ts';
import { marketplaceListingTarget, type MarketplaceListingOperation } from '../../../workspaces/src/marketplace-enrollment.ts';

export function privateMarketplaceOrigin(raw: string | undefined): string | undefined {
  if (!raw) return;
  const url = new URL(raw);
  if ((url.protocol !== 'https:' && !(url.protocol === 'http:' && url.hostname === '127.0.0.1')) ||
      url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('The marketplace origin must be an HTTPS origin configured by the installation owner');
  }
  return url.origin;
}

export function customerMarketplaceConnection(hub: string | undefined, bao: Vault, request: typeof fetch = fetch,
  provisioned?: ReturnType<typeof spokeMarketplaceEnrollment>, uploadRelease?: UploadRelease,
  pairing?: ReturnType<typeof import('./spoke-marketplace-pairing.ts').spokeMarketplacePairing>) {
  let enrolling = false;

  function call(grant: MarketplaceGrant, endpoint: 'claim' | 'enrollment' | 'catalog' | 'acquisitions' | 'bundle-acquisitions' | 'receipt-artifacts' | 'pulls' | 'disconnect', bearer: string, body?: object) {
    if (!hub || grant.hub !== hub) throw new Error('Marketplace origin changed');
    const url = new URL(`/api/v1/marketplace/installations/${encodeURIComponent(grant.installationId)}/${endpoint}`, hub);
    if (endpoint === 'catalog') url.searchParams.set('format', 'releases');
    return request(url, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(4_000),
      headers: { authorization: `Bearer ${bearer}`, 'content-type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  }

  async function claim(grant: MarketplaceGrant) {
    const response = await call(grant, 'claim', grant.credential);
    if (response.status === 404) return false;
    if (response.status !== 200) throw new Error('Marketplace unavailable');
    const actual = await response.json() as Record<string, unknown>;
    if (actual?.installationId !== grant.installationId ||
        Object.entries(receipt).some(([key, value]) => actual[key] !== value)) {
      throw new Error('The marketplace returned a different release');
    }
    return true;
  }

  async function connection(): Promise<{ state: ConnectionState; release?: typeof release }> {
    if (!hub) return { state: 'unconfigured' };
    if (await bao.status() !== 'ready') return { state: 'openbao-required' };
    let saved: MarketplaceGrant | undefined;
    try {
      saved = (await bao.readMarketplaceGrant()).grant;
      if (!saved) return { state: 'disconnected' };
      if (saved.revokedBy) return { state: 'disconnected', ...(saved.claimed ? { release } : {}) };
      if (await claim(saved)) return { state: 'connected', release };
      return { state: 'disconnected', ...(saved.claimed ? { release } : {}) };
    } catch {
      return { state: 'unavailable', ...(saved?.claimed ? { release } : {}) };
    }
  }

  async function enroll(handoff: string): Promise<'enrolled' | 'refused' | 'unavailable'> {
    const parsed = handoffPattern.exec(handoff);
    const [, installationId, code] = parsed ?? [];
    if (!installationId || !code || enrolling) return 'refused';
    if (!hub || await bao.status() !== 'ready') return 'unavailable';
    if (enrolling) return 'refused';
    enrolling = true;
    try {
      const saved = await bao.readMarketplaceGrant();
      let currentVersion = saved.version;
      let grant = saved.grant;
      if (grant?.installationId !== installationId) {
        if (grant && !grant.revokedBy && await claim(grant)) return 'refused';
        grant = { installationId, hub, credential: randomBytes(32).toString('base64url'), claimed: false };
        await bao.writeMarketplaceGrant(grant, currentVersion);
        currentVersion += 1;
      }
      if (grant.revokedBy) return 'refused';
      if (!await claim(grant)) {
        const registryDigest = createHash('sha256').update(grant.credential).digest('hex');
        const response = await call(grant, 'enrollment', code, { registryDigest });
        if (response.status !== 204 && response.status !== 404) return 'unavailable';
        // A preceding attempt may have redeemed the code before losing its response.
        if (!await claim(grant)) return response.status === 404 ? 'refused' : 'unavailable';
      }
      if (!grant.claimed) await bao.writeMarketplaceGrant({ ...grant, claimed: true }, currentVersion);
      return 'enrolled';
    } catch {
      return 'unavailable';
    } finally {
      enrolling = false;
    }
  }

  async function canLaunchStarter() {
    if (!hub) return true;
    const { grant } = await bao.readMarketplaceGrant();
    return grant?.claimed === true && !grant.revokedBy;
  }

  function selectedPlacement(grant: MarketplaceGrant | undefined) {
    return provisioned ?? (hub && grant?.independentPlacement
      ? spokeMarketplaceEnrollment(grant.independentPlacement, hub) : undefined);
  }
  function matchesPlacement(grant: MarketplaceGrant | undefined): grant is MarketplaceGrant {
    const managed = selectedPlacement(grant);
    if (!grant || !managed || grant.hub !== hub || grant.installationId !== managed.spokeId) return false;
    const credential = grant.reauthorizationId ? managed.credentialFor(grant.reauthorizationId) : managed.credential;
    return grant.credential === credential;
  }

  async function managedStatus(): Promise<components['schemas']['MarketplaceConnection']> {
    if (!hub) return { state: 'unconnected' };
    try {
      const pending = await pairing?.state();
      const saved = await bao.status() === 'ready' ? (await bao.readMarketplaceGrant()).grant : undefined;
      const managed = selectedPlacement(saved);
      if (!managed) return { state: pending ?? 'unconnected', ...(pairing ? {
        evidence: { source: 'worker', freshness: 'current', result: pending === 'failed' ? 'failed' : 'pending', reference: 'marketplace-pairing' },
      } : {}) };
      const { hubTeamId, teamLabel } = managed;
      const state = !saved?.claimed ? (enrolling ? 'connecting' : 'unconnected')
        : !matchesPlacement(saved) ? 'failed'
        : saved.revokedBy || !await claim(saved) ? 'revoked' : 'connected';
      const result = state === 'connected' || state === 'revoked' ? 'verified' : state === 'failed' ? 'failed' : 'pending';
      return { state, hubTeamId, evidence: { source: 'worker', freshness: 'current', result, ...(teamLabel ? { reference: teamLabel } : {}) } };
    } catch { return { state: 'failed' }; }
  }

  async function connectManaged(teamId: string, intentId: string | undefined, requestKey: string) {
    const managed = provisioned;
    if (!hub || !managed || teamId !== managed.hubTeamId) return 'refused';
    const renewal = intentId && intentId !== managed.intentId ? intentId : undefined;
    if (enrolling) return 'unavailable';
    enrolling = true;
    try {
      if (await bao.status() !== 'ready') return 'unavailable';
      const { grant, version } = await bao.readMarketplaceGrant();
      const { spokeId } = managed;
      if (grant && !matchesPlacement(grant)) return 'refused';
      if (grant?.claimed && !grant.revokedBy && await claim(grant)) {
        return !renewal || grant.reauthorizationId === renewal ? 'enrolled' : 'refused';
      }
      if (!renewal && (grant?.revokedBy || grant?.reauthorizationId)) return 'refused';
      const credential = renewal ? managed.credentialFor(renewal) : managed.credential;
      const placed = { hub, installationId: spokeId, credential, claimed: false,
        ...(renewal ? { reauthorizationId: renewal } : {}) };
      if (!grant && !renewal) await bao.writeMarketplaceGrant(placed, version);
      const response = await request(new URL(marketplaceEnrollmentPath, hub), {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8_000),
        headers: { authorization: 'Bearer ' + managed.proof(Date.now(), renewal),
          'content-type': 'application/json', 'Idempotency-Key': requestKey },
        body: JSON.stringify({ intentId: renewal ?? managed.intentId, spokeId }),
      });
      if ([401, 403, 404, 409].includes(response.status)) return 'refused';
      if (!response.ok) return 'unavailable';
      const checked = await response.json() as components['schemas']['MarketplaceConnection'];
      if (checked.state !== 'connected' || checked.hubTeamId !== teamId || !await claim(placed)) return 'unavailable';
      await bao.writeMarketplaceGrant({ ...placed, claimed: true,
        // Approved providers already know these keys for this installation.
        ...(grant?.serviceRelayKey ? { serviceRelayKey: grant.serviceRelayKey } : {}),
        ...(grant?.serviceBindingSigningKey ? { serviceBindingSigningKey: grant.serviceBindingSigningKey } : {}),
      }, version + (!grant && !renewal ? 1 : 0));
      return 'enrolled';
    } catch { return 'unavailable'; }
    finally { enrolling = false; }
  }

  async function disconnectTarget() {
    if (await bao.status() !== 'ready') return;
    const { grant, version } = await bao.readMarketplaceGrant();
    const managed = selectedPlacement(grant);
    if (!managed || !matchesPlacement(grant) || !grant.claimed || grant.revokedBy || !await claim(grant)) return;
    return { revision: version, hubTeamId: managed.hubTeamId, ...(managed.teamLabel ? { label: managed.teamLabel } : {}) };
  }

  async function disconnectManaged(revision: number, planId: string) {
    if (enrolling) return 'unavailable';
    enrolling = true;
    try {
      if (await bao.status() !== 'ready') return 'unavailable';
      const { grant, version } = await bao.readMarketplaceGrant();
      if (!matchesPlacement(grant) || !grant.claimed) return 'stale';
      if (grant.revokedBy) return grant.revokedBy === planId ? 'revoked' : 'stale';
      if (version !== revision) return 'stale';
      const response = await call(grant, 'disconnect', grant.credential);
      if (response.status === 404) return 'stale';
      if (response.status !== 204 || await claim(grant)) return 'unavailable';
      await bao.writeMarketplaceGrant({ ...grant, revokedBy: planId }, version);
      const saved = (await bao.readMarketplaceGrant()).grant;
      return saved?.revokedBy === planId ? 'revoked' : 'unavailable';
    } catch { return 'unavailable'; }
    finally { enrolling = false; }
  }

  async function catalog() {
    if (!hub) return MARKETPLACE_RELEASES;
    if (await bao.status() !== 'ready') return [];
    const saved = (await bao.readMarketplaceGrant()).grant;
    if (!saved?.claimed || saved.revokedBy) return [];
    const response = await call(saved, 'catalog', saved.credential);
    if (response.status === 404) return [];
    return readCatalog(response);
  }

  async function publicCatalog() {
    if (!hub) throw new Error('Marketplace origin is not configured');
    const { method, path } = ENDPOINTS.getPublicMarketplaceCatalog;
    return readCatalog(await request(new URL(path, hub), {
      method: method.toUpperCase(), redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(4_000),
    }));
  }

  async function readCatalog(response: Response) {
    if (response.status !== 200) throw new Error('Marketplace catalog unavailable');
    const entries = await response.json();
    if (!Array.isArray(entries)) throw new Error('Invalid marketplace catalog');
    return entries.flatMap((entry) => {
      const release = readMarketplaceListing(entry);
      return release ? [release] : [];
    });
  }

  function platformCatalog(platformId?: string, purchase = false) {
    if (!hub) throw new Error('Marketplace origin is not configured');
    const path = platformId === undefined ? ENDPOINTS.listMarketplacePlatforms.path
      : (purchase ? ENDPOINTS.getMarketplacePurchaseOptions : ENDPOINTS.listMarketplacePlatformReleases).path.replace('{platformId}', encodeURIComponent(platformId));
    return request(new URL(path, hub), { redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(4_000) });
  }

  async function acquire(selection: MarketplacePlatformAcquisitionInput, onMaintenanceRequired?: () => void) {
    if (!hub || await bao.status() !== 'ready') return undefined;
    const { grant } = await bao.readMarketplaceGrant();
    if (!grant?.claimed || grant.revokedBy) return undefined;
    let response = await call(grant, 'acquisitions', grant.credential, selection);
    if (response.status === 409) {
      const problem = await response.json() as { error?: string };
      if (problem.error !== 'artifact-delivery-required') return undefined;
      response = await call(grant, 'bundle-acquisitions', grant.credential, selection);
    }
    if (response.status === 409) {
      const problem = await response.json() as { error?: string };
      if (problem.error === 'maintenance-required') onMaintenanceRequired?.();
      return undefined;
    }
    if (response.status === 404) return undefined;
    if (response.status !== 200) throw new Error('Marketplace acquisition unavailable');
    const acquired = MarketplaceAcquisitionReceiptSchema.parse(await response.json());
    const { descriptorDigest, ...descriptor } = acquired.release;
    if (!matchesMarketplaceRelease(acquired.release, selection) || marketplacePlatformDescriptorDigest(descriptor) !== descriptorDigest) {
      throw new Error('Marketplace receipt does not match the approved release');
    }
    return acquired;
  }

  async function browseProduct(path: string, query: Record<string, string | number>) {
    if (!hub) return { status: 503 } as const;
    const url = new URL('/api/v2' + path, hub);
    for (const [name, value] of Object.entries(query)) url.searchParams.set(name, String(value));
    const response = await request(url, { redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(5_000) });
    if (!response.ok) return { status: response.status === 404 ? 404 as const : 503 as const };
    return { status: 200, body: await response.json() as unknown } as const;
  }

  async function acquireProduct(input: components['schemas']['Acquire'], requestKey: string) {
    if (!hub || await bao.status() !== 'ready') return { status: 409 } as const;
    const { grant } = await bao.readMarketplaceGrant();
    const managed = selectedPlacement(grant);
    if (!managed || !matchesPlacement(grant) || !grant.claimed || grant.revokedBy) return { status: 409 } as const;
    const proof = managed.acquisitionProof({ ...input, requestKey }, grant.reauthorizationId);
    const response = await request(new URL(marketplaceAcquisitionPath, hub), {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8_000),
      headers: { authorization: 'Bearer ' + proof, 'content-type': 'application/json', 'Idempotency-Key': requestKey },
      body: JSON.stringify(input),
    });
    if (!response.ok) return { status: response.status === 404 ? 404 as const : response.status === 409 ? 409 as const : 503 as const };
    const receipt = await response.json() as components['schemas']['Receipt'];
    if (!receipt || receipt.teamId !== managed.hubTeamId || receipt.releaseId !== input.releaseId ||
      receipt.orderId !== input.orderId || typeof receipt.id !== 'string') return { status: 503 } as const;
    const resolved = await call(grant, 'receipt-artifacts', grant.credential, { id: receipt.id });
    if (!resolved.ok) return { status: 503 } as const;
    const acquired = MarketplaceAcquisitionReceiptSchema.safeParse(await resolved.json());
    if (!acquired.success) return { status: 503 } as const;
    const { id, teamId, acquiredAt, release } = acquired.data;
    const { descriptorDigest, ...descriptor } = release;
    if (id !== receipt.id || teamId !== receipt.teamId || acquiredAt !== receipt.acquiredAt ||
        receipt.pin?.digest !== 'sha256:' + descriptorDigest || marketplacePlatformDescriptorDigest(descriptor) !== descriptorDigest) {
      return { status: 503 } as const;
    }
    return { status: 200, body: { receipt, acquisition: acquired.data } } as const;
  }

  async function listingDecision(input: Extract<CustomerHostingCommand, { action: 'marketplace-listing-decision' }>['body']) {
    if (!hub || await bao.status() !== 'ready') return { status: 503 };
    const { grant } = await bao.readMarketplaceGrant();
    const managed = selectedPlacement(grant);
    if (!managed || !matchesPlacement(grant) || !grant.claimed || grant.revokedBy) return { status: 401 };
    let operation: MarketplaceListingOperation;
    if (input.kind === 'buyer-coverage-read') {
      operation = { kind: 'coverage-read', listingId: input.listingId, buyerTeamId: managed.hubTeamId, view: 'buyer' };
    } else if (input.kind === 'coverage-read') {
      operation = { ...input, view: 'publisher' };
    } else if (input.kind === 'coverage-write') {
      const { endsAt, ...decision } = input.decision;
      operation = { ...input, decision: { ...decision, ...(endsAt ? { endsAt } : {}) } };
    } else operation = input;
    const proof = managed.listingDecisionProof(operation, grant.reauthorizationId);
    const url = new URL(marketplaceListingTarget(operation).path, hub);
    if ('view' in operation) url.searchParams.set('view', operation.view);
    const headers = new Headers({ authorization: 'Bearer ' + proof.grant });
    let body: string | undefined;
    if ('decision' in operation) {
      headers.set('Idempotency-Key', operation.requestKey);
      headers.set('content-type', 'application/json');
      body = JSON.stringify({ ...operation.decision, approvalProof: proof.approval });
    }
    try {
      const response = await request(url, { headers, method: body ? 'PUT' : 'GET', ...(body ? { body } : {}),
        signal: AbortSignal.timeout(8000), credentials: 'omit', redirect: 'error' });
      return response.ok ? { status: response.status, body: await response.json() as unknown } : { status: response.status };
    } catch { return { status: 503 }; }
  }

  async function submitRelease(intent: MarketplacePublicationIntent) {
    if (!hub || await bao.status() !== 'ready') return { status: 503 };
    const { grant } = await bao.readMarketplaceGrant();
    const managed = selectedPlacement(grant);
    if (!managed || !matchesPlacement(grant) || !grant.claimed || grant.revokedBy) return { status: 401 };
    const url = new URL(marketplacePublicationPath, hub);
    async function send(phase: 'begin' | 'finalize', intakeId?: string) {
      const requestKey = intent.planId + '-' + phase;
      const input = { ...intent, phase, ...(intakeId ? { intakeId } : {}) };
      const proof = managed!.releaseSubmissionProof(input, requestKey, grant!.reauthorizationId);
      return request(url, { method: 'POST', redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(phase === 'begin' ? 40_000 : 6 * 60_000),
        headers: { authorization: 'Bearer ' + proof.grant, 'content-type': 'application/json', 'Idempotency-Key': requestKey },
        body: JSON.stringify({ ...input, approvalProof: proof.approval }) });
    }
    try {
      const begun = await send('begin');
      if (begun.status !== 200) return { status: begun.status };
      const ticket = await begun.json() as components['schemas']['PublicationIntake'];
      if (!ticket || !/^intake-[a-f0-9]{64}$/.test(ticket.id)) return { status: 503 };
      if (ticket.transfer) {
        if (!uploadRelease || Date.parse(ticket.expiresAt) <= Date.now()) return { status: 503 };
        await uploadRelease(ticket, intent.projection as components['schemas']['ReleasePublicationProjection']);
      }
      const finalized = await send('finalize', ticket.id);
      if (finalized.status !== 200) return { status: finalized.status };
      const release = await finalized.json() as components['schemas']['Release'];
      const result = await browseProduct('/platforms/' + encodeURIComponent(release.listingId) + '/releases/' + encodeURIComponent(release.id), {});
      if (result.status !== 200 || !isDeepStrictEqual(result.body, release)) return { status: 503 };
      return { status: 200, body: release };
    } catch { return { status: 503 }; }
  }

  async function sharedServices(query: SharedServiceQuery) {
    if (!hub) return { status: 404 };
    if (await bao.status() !== 'ready') return { status: 503 };
    const { grant } = await bao.readMarketplaceGrant();
    const managed = selectedPlacement(grant);
    if (!managed || !matchesPlacement(grant) || !grant.claimed || grant.revokedBy) return { status: 404 };
    const url = new URL(sharedServiceDiscoveryPath, hub);
    for (const [name, value] of Object.entries(query)) if (value !== undefined) url.searchParams.set(name, String(value));
    const response = await request(url, { redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(5_000),
      headers: { authorization: 'Bearer ' + managed.sharedServiceDiscoveryProof(query, grant.reauthorizationId) } });
    if (!response.ok) return { status: [400, 404].includes(response.status) ? response.status : 503 };
    return { status: 200, body: await response.json() as unknown };
  }

  async function publishService(hubTeamId: string, requestKey: string, advertisement: ServiceAdvertisement) {
    if (!hub || await bao.status() !== 'ready') return { status: 409 };
    const { grant } = await bao.readMarketplaceGrant();
    const managed = selectedPlacement(grant);
    if (!managed || hubTeamId !== managed.hubTeamId || !matchesPlacement(grant) || !grant.claimed || grant.revokedBy) return { status: 409 };
    if (advertisement.availability === 'connect_running' && !await registerServiceRelay()) return { status: 503 };
    const { serviceId } = advertisement;
    const expected = projectServiceAdvertisement(advertisement);
    const response = await request(new URL(sharedServiceDiscoveryPath + '/' + encodeURIComponent(serviceId), hub), {
      method: 'PUT', redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(5_000),
      headers: { authorization: 'Bearer ' + managed.sharedServicePublicationProof({ ...advertisement, requestKey }, grant.reauthorizationId),
        'Content-Type': 'application/json', 'Idempotency-Key': requestKey }, body: JSON.stringify(advertisement),
    });
    if (response.status !== 200 || !isDeepStrictEqual(await response.json(), expected)) return { status: 503 };
    const readBack = await sharedServices({ serviceId });
    const body = readBack.body;
    if (readBack.status !== 200 || !body || typeof body !== 'object' || !('items' in body) || !Array.isArray(body.items) ||
        body.items.length !== 1 || !body.items[0] || typeof body.items[0] !== 'object') return { status: 503 };
    const { provider: _currentPublicProfile, ...observed } = body.items[0] as Record<string, unknown>;
    if (!isDeepStrictEqual(observed, expected)) return { status: 503 };
    return { status: 200, body: expected };
  }

  async function withdrawService(serviceId: string, requestKey: string) {
    if (!hub || await bao.status() !== 'ready') return { status: 409 };
    const { grant } = await bao.readMarketplaceGrant();
    const managed = selectedPlacement(grant);
    if (!managed || !matchesPlacement(grant) || !grant.claimed || grant.revokedBy) return { status: 409 };
    const proof = managed.sharedServiceWithdrawalProof({ serviceId, requestKey }, grant.reauthorizationId);
    const response = await request(new URL(sharedServiceDiscoveryPath + '/' + encodeURIComponent(serviceId), hub), {
      method: 'DELETE', redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(5_000),
      headers: { authorization: 'Bearer ' + proof, 'Idempotency-Key': requestKey },
    });
    if (response.status !== 200) return { status: 503 };
    const retired = await response.json() as components['schemas']['ServiceContract'] | null;
    if (retired?.id !== serviceId || retired.publicationState !== 'retired') return { status: 503 };
    const readBack = await sharedServices({ serviceId });
    const body = readBack.body;
    if (readBack.status !== 200 || !body || typeof body !== 'object' || !('items' in body) || !Array.isArray(body.items) ||
        body.items.length !== 0) return { status: 503 };
    return { status: 200, body: retired };
  }

  async function extensionBridge(input: MarketplaceExtensionRequest) {
    if (!hub || await bao.status() !== 'ready') return { status: 503 };
    const { grant } = await bao.readMarketplaceGrant();
    const managed = selectedPlacement(grant);
    if (!matchesPlacement(grant) || !managed || !grant.claimed || grant.revokedBy) return { status: 403 };
    const authorization = managed.extensionProof(input, grant.reauthorizationId);
    const url = new URL(input.path, hub);
    if (input.cursor) url.searchParams.set('cursor', input.cursor);
    const response = await request(url, { method: input.method, redirect: 'error', signal: AbortSignal.timeout(8000),
      headers: { Authorization: 'Bearer ' + authorization, ...(input.requestKey ? { 'Idempotency-Key': input.requestKey } : {}),
        ...(input.body ? { 'Content-Type': 'application/json' } : {}) }, ...(input.body ? { body: input.body } : {}) });
    return response.ok ? { status: response.status, body: { relay: hub, result: await response.json() } } : { status: response.status };
  }

  async function serviceRelay(operation: ServiceRelayOperation, expectedCredential?: string) {
    if (!hub || await bao.status() !== 'ready') return { status: 404 };
    const { grant } = await bao.readMarketplaceGrant();
    const managed = selectedPlacement(grant);
    if (!managed || !matchesPlacement(grant) || !grant.claimed || grant.revokedBy || expectedCredential && expectedCredential !== grant.credential) return { status: 404 };
    const url = new URL(serviceRelayTarget(operation).path, hub);
    if (operation.kind === 'target') url.searchParams.set('contractVersion', operation.contractVersion);
    if (operation.kind === 'inbox') {
      if (operation.cursor !== undefined) url.searchParams.set('cursor', operation.cursor);
      if (operation.limit !== undefined) url.searchParams.set('limit', String(operation.limit));
    }
    const body = operation.kind === 'key' ? operation.key : operation.kind === 'message' ? operation.envelope : undefined;
    const response = await request(url, { method: 'requestKey' in operation ? 'PUT' : 'GET', redirect: 'error', signal: AbortSignal.timeout(5_000),
      headers: { authorization: 'Bearer ' + managed.serviceRelayProof(operation, grant.reauthorizationId),
        ...('requestKey' in operation ? { 'Idempotency-Key': operation.requestKey } : {}), ...(body ? { 'content-type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}) });
    return response.status === 200 ? { status: 200, body: await response.json() as unknown } : { status: response.status };
  }

  async function registerServiceRelay() {
    if (!hub || await bao.status() !== 'ready') return;
    const { grant, version } = await bao.readMarketplaceGrant();
    if (!matchesPlacement(grant) || !grant.claimed || grant.revokedBy) return;
    if (!grant.serviceRelayKey) {
      const generated = await createServiceRelayKey();
      try { await bao.writeMarketplaceGrant({ ...grant, serviceRelayKey: generated }, version); }
      catch { /* Another worker or a replaced grant can win this CAS. Verify the saved grant below. */ }
    }
    const saved = (await bao.readMarketplaceGrant()).grant;
    if (!matchesPlacement(saved) || saved.credential !== grant.credential || !saved.claimed || saved.revokedBy || !saved.serviceRelayKey) return;
    const key = saved.serviceRelayKey.public;
    const response = await serviceRelay({ kind: 'key', key, requestKey: key.id }, saved.credential);
    return response.status === 200 && isDeepStrictEqual(response.body, key) ? key : undefined;
  }

  async function serviceRelayIdentity() {
    if (await bao.status() !== 'ready') return;
    const { grant } = await bao.readMarketplaceGrant();
    const managed = selectedPlacement(grant);
    if (!managed) return;
    if (matchesPlacement(grant) && grant.claimed && !grant.revokedBy && grant.serviceRelayKey) {
      return { installationId: managed.spokeId, credential: grant.credential, keys: grant.serviceRelayKey };
    }
  }

  async function serviceBindingSigningKey(expectedCredential: string) {
    if (await bao.status() !== 'ready') return;
    const { grant, version } = await bao.readMarketplaceGrant();
    const active = (record: MarketplaceGrant | undefined): record is MarketplaceGrant => matchesPlacement(record) &&
      record.credential === expectedCredential && record.claimed && !record.revokedBy;
    if (!active(grant)) return;
    if (grant.serviceBindingSigningKey) return grant.serviceBindingSigningKey;
    try { await bao.writeMarketplaceGrant({ ...grant, serviceBindingSigningKey: createServiceBindingSigningKey() }, version); }
    catch { /* Recheck the durable winner after a concurrent write. */ }
    const stored = (await bao.readMarketplaceGrant()).grant;
    if (active(stored)) return stored.serviceBindingSigningKey;
  }

  async function serviceBindingRevocationKey(installationId: string) {
    if (await bao.status() !== 'ready') return;
    const { grant } = await bao.readMarketplaceGrant();
    const managed = selectedPlacement(grant);
    if (!managed || managed.spokeId !== installationId) return;
    // A disconnected spoke can still retire a client it was already authorized to use.
    if (matchesPlacement(grant) && grant.claimed) return grant.serviceBindingSigningKey?.privateKey;
  }

  async function pullGrant(selection: MarketplacePlatformAcquisitionInput) {
    if (!hub || await bao.status() !== 'ready') throw new Error('Connect the marketplace before requesting registry access');
    const { grant } = await bao.readMarketplaceGrant();
    if (!grant?.claimed || grant.revokedBy) throw new Error('Connect the marketplace before requesting registry access');
    const response = await call(grant, 'pulls', grant.credential, selection);
    if (!response.ok) throw new Error('The marketplace did not authorize this release pull');
    const ticket = MarketplaceArtifactGrantSchema.parse(await response.json());
    const registry = new URL(ticket.registry);
    const local = new URL(hub).hostname === '127.0.0.1' && registry.hostname === '127.0.0.1' && registry.protocol === 'http:';
    if (registry.origin !== ticket.registry || (registry.protocol !== 'https:' && !local) || Date.parse(ticket.expiresAt) <= Date.now()) {
      throw new Error('The marketplace returned an invalid registry grant');
    }
    return ticket;
  }

  return { connection, enroll, startPairing: () => pairing?.start(), managedStatus, connectManaged, disconnectTarget, disconnectManaged,
    canLaunchStarter, catalog, publicCatalog, platformCatalog, browseProduct, listingDecision, submitRelease, acquire, acquireProduct, sharedServices, publishService, withdrawService, pullGrant,
    extensionBridge, serviceRelay, registerServiceRelay, serviceRelayIdentity, serviceBindingSigningKey, serviceBindingRevocationKey };
}
