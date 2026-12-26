import { createHash, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { paginateById } from '@platfolio/api-contract';
import type { components } from '@platfolio/api-contract/product-types';
import type { Store } from '@platfolio/contracts';
import { sameServiceEnvironment, type ServiceAddress } from '../../contracts/src/service-drafts.ts';
import type { ServiceRelayPrepareSchema, ReceivedServiceRelaySchema } from '../../contracts/src/service-relay-crypto.ts';
import type { PreparedServiceMessage, SpokeServiceRequest } from '../../contracts/src/spoke-service-requests.ts';
import type { ServiceRelayReceipt } from '../../contracts/src/service-relay.ts';
import { incomingServiceRequestId } from '../../contracts/src/service-binding-peer.ts';
import { bindingConsumerTarget } from './service-binding-target.ts';
import { localDependencyService } from './dependency-request.ts';

type Types = components['schemas'];
type Input = ReturnType<typeof ServiceRelayPrepareSchema.parse>;
type Received = ReturnType<typeof ReceivedServiceRelaySchema.parse>;
type Page = { items: Received[]; nextCursor?: string | undefined };
type Relay = {
  prepare(input: Input): Promise<{ status: 200; prepared: PreparedServiceMessage } | { status: 404 | 409 | 422 | 503 }>;
  send(input: PreparedServiceMessage): Promise<{ status: 200; receipt: ServiceRelayReceipt } | { status: 422 | 503 }>;
  read(cursor?: string): Promise<Page | undefined>;
  acknowledge(id: string): Promise<void>;
};
type RequestsStore = Pick<Store, 'serviceRequests' | 'getTeamMember' | 'findAppDraft' | 'readTeamDirectory' | 'listAppEnvironments' |
  'serviceDrafts' | 'latestAppDeployment' | 'hasAppRemovalFence' | 'readAppDeploymentEvidence' | 'readSpokeAcquisition' | 'readAppBuild' | 'withAppDeploymentExecution'>;

const digest = (parts: unknown[]) => createHash('sha256').update(JSON.stringify(parts)).digest('hex');
const conflict = { status: 409, reason: 'This request already has different saved details. Open Dependencies to review it.' } as const;
const unavailable = { status: 503, reason: 'The service directory is unavailable. Check the marketplace connection and try again.' } as const;

function binding(record: SpokeServiceRequest, siteOrigin: string): Types['Binding'] {
  const { id, consumer, serviceId, contractVersion, decision, receipt, deliveryFailedAt, consumerWork, bindingCallback } = record;
  const work = consumerWork?.revoke ?? consumerWork?.bind;
  if (work) {
    const cutover = record.successorCutover;
    const switching = cutover && cutover.state !== 'succeeded';
    const ready = !switching && !consumerWork?.revoke && work.state === 'succeeded';
    const state = switching ? 'verifying' : work.state === 'uncertain' ? 'failed' : work.state === 'queued' ? 'verifying' : ready ? 'ready' : 'revoked';
    const evidence = { source: 'worker' as const, freshness: 'current' as const, observedAt: work.observedAt ?? work.startedAt,
      result: work.state === 'queued' ? 'pending' as const : work.state === 'uncertain' ? 'failed' as const : 'verified' as const,
      reference: work.planId };
    const successor = cutover ?? record.successorWork;
    const progress: Types['Observation'][] = !successor ? [] : [{ source: 'worker', freshness: 'unknown',
      observedAt: successor.observedAt ?? successor.startedAt,
      link: { rel: 'successor_operation', href: new URL('/dashboard/operations/' + successor.planId, siteOrigin).href } }];
    return { id, consumer, serviceId, contractVersion, state, evidence: [evidence, ...progress],
      ...(ready && bindingCallback ? { environmentUrl: new URL(bindingCallback).origin,
        credentialPresence: { name: 'OIDC_CLIENT_SECRET', status: 'set' as const, destination: 'Railway · web', evidence } } : {}) };
  }
  const state = decision?.choice === 'approve' ? 'approved' : decision || deliveryFailedAt ? 'failed' : 'requested';
  const observedAt = decision?.at ?? receipt?.acceptedAt ?? deliveryFailedAt ?? record.startedAt;
  const result = state === 'failed' ? 'failed' : decision || receipt ? 'verified' : 'pending';
  return { id, consumer, serviceId, contractVersion, state, evidence: [{ source: 'platfolio', freshness: 'current', observedAt, result,
    reference: decision?.messageId ?? receipt?.id ?? id }] };
}

function providerRequest(record: SpokeServiceRequest): Types['ServiceRequest'] {
  const { id, consumer, serviceId, contractVersion, appName, teamName, workspaceName, decision, receipt, deliveryFailedAt } = record;
  const state = decision?.choice === 'approve' ? 'approved' : decision ? 'denied' : 'requested';
  return { id, consumer, serviceId, contractVersion, state, consumerDisplay: { appName, teamName, ...(workspaceName ? { workspaceName } : {}) },
    ...(record.bindingAccess ? { callback: record.bindingAccess.callback } : {}),
    evidence: { source: 'platfolio', freshness: 'current',
    observedAt: receipt?.acceptedAt ?? deliveryFailedAt ?? decision?.at ?? record.startedAt,
    result: deliveryFailedAt ? 'failed' : !decision || receipt || record.peerId === record.scope.installationId ? 'verified' : 'pending',
    reference: decision?.messageId ?? record.acceptedMessage ?? id } };
}

export function serviceRequests(store: RequestsStore, installationId: string, teamId: string, siteOrigin: string,
  apiOrigin: string, workspaceName: string, relay: Relay, now = Date.now,
  identityReady?: (address: ServiceAddress, deploymentId: string) => Promise<boolean>) {
  const records = store.serviceRequests;
  let pending: Promise<void> | undefined;
  let inboxCursor: string | undefined;
  const currentTime = () => new Date(now()).toISOString();

  async function scopeOf(address: ServiceAddress, owner: boolean) {
    if (address.installationId !== installationId || address.teamId !== teamId) return { status: 404 } as const;
    const membership = await store.getTeamMember(teamId, address.personId);
    if (!membership.ok) return { status: 404 } as const;
    if (owner && membership.value.role !== 'owner') return { status: 403 } as const;
    const [app, environments] = await Promise.all([store.findAppDraft(teamId, { id: address.appId }), store.listAppEnvironments(teamId, address.appId)]);
    if (!app || !environments.some(({ name }) => name === address.environment)) return { status: 404 } as const;
    return { status: 200, app } as const;
  }

  async function providerScope(serviceId: string, version?: string, local?: boolean) {
    const draft = await store.serviceDrafts.publishedService(installationId, serviceId);
    if (draft && draft.teamId === teamId && (local === undefined || (draft.input.audience === 'workspace') === local) && draft.input.availability === 'connect_running' &&
        (version === undefined || draft.input.version === version)) return draft;
  }

  async function deliver(record: SpokeServiceRequest) {
    const message = record.outbox;
    if (!message) return record;
    const result = await relay.send(message).catch(() => ({ status: 503 } as const));
    const receipt = result.status === 200 && result.receipt.id === message.id ? result.receipt : undefined;
    const expired = result.status === 422 && Date.parse(message.envelope.expiresAt) <= now();
    return await records.update({ installationId, id: record.id }, undefined, (known) => {
      if (known.outbox?.id !== message.id) return known;
      if (!receipt && !expired) return { ...known, retryAt: new Date(now() + 15_000).toISOString() };
      const { outbox: _, retryAt: _retry, ...rest } = known;
      return receipt ? { ...rest, receipt } : { ...rest, deliveryFailedAt: currentTime() };
    }) ?? record;
  }

  async function receive(item: Received) {
    const { payload, route, senderInstallationId: peerId } = item;
    if (route.recipientInstallationId !== installationId || payload.purpose !== route.purpose || peerId === installationId) return false;
    if (payload.purpose === 'request') {
      if (payload.consumer.installationId !== peerId) return false;
      const provider = await providerScope(route.serviceId, route.contractVersion, false);
      if (!provider) return false;
      if (provider.retirement) return true;
      const id = incomingServiceRequestId(installationId, peerId, route.requestId);
      const scope = { installationId, teamId, appId: provider.appId, environment: provider.environment };
      const workspace = payload.workspaceName ? { workspaceName: payload.workspaceName } : {};
      const saved = await records.reserve({ id, requestId: route.requestId, key: id, scope, direction: 'incoming',
        consumer: payload.consumer, serviceId: route.serviceId, contractVersion: route.contractVersion, appName: payload.appName,
        teamName: payload.teamName, ...workspace, peerId, peerKey: item.senderKey, acceptedMessage: item.id, startedAt: item.acceptedAt,
        ...(payload.bindingAccess ? { bindingAccess: payload.bindingAccess } : {}) });
      return saved !== undefined && saved.acceptedMessage === item.id && saved.peerId === peerId && sameServiceEnvironment(saved.scope, scope);
    }
    const saved = await records.update({ installationId, id: route.requestId }, undefined, (record) => {
      if (record.direction !== 'outgoing' || record.peerId !== peerId || record.serviceId !== route.serviceId ||
          record.contractVersion !== route.contractVersion || !isDeepStrictEqual(record.consumer, payload.consumer)) return;
      if (record.decision) return record.decision.messageId === item.id ? record : undefined;
      const providerApiOrigin = payload.decision === 'approve' ? payload.providerApiOrigin : undefined;
      return { ...record, ...(providerApiOrigin ? { peerKey: item.senderKey } : {}),
        decision: { choice: payload.decision, messageId: item.id, at: item.acceptedAt, ...(providerApiOrigin ? { providerApiOrigin } : {}) } };
    });
    return saved?.decision?.messageId === item.id;
  }

  async function exchange() {
    const results = await Promise.allSettled([sendPending(), readInbox()]);
    for (const result of results) if (result.status === 'rejected') throw result.reason;
  }

  async function sendPending() {
    await Promise.all((await records.pending(installationId, currentTime(), 16)).map(deliver));
  }

  async function readInbox() {
    // Resume the scan next tick if an invalid message remains unacknowledged.
    for (let page = 0; page < 4; page++) {
      const result = await relay.read(inboxCursor);
      if (!result) {
        inboxCursor = undefined;
        return;
      }
      for (const item of result.items) if (await receive(item)) await relay.acknowledge(item.id);
      inboxCursor = result.nextCursor;
      if (!inboxCursor) return;
    }
  }

  return {
    async listBindings(address: ServiceAddress, limit: number, cursor?: string) {
      const allowed = await scopeOf(address, false);
      if (allowed.status !== 200) return allowed;
      const saved = await records.list({ ...address, direction: 'outgoing' });
      const page = paginateById(saved.sort((a, b) => a.id.localeCompare(b.id)), limit, cursor,
        ['service-bindings', installationId, teamId, address.appId, address.environment, address.personId]);
      return { status: 200, body: { ...page, items: page.items.map((row) => binding(row, siteOrigin)) } } as const;
    },
    async listRequests(address: ServiceAddress, serviceId: string, limit: number, cursor?: string) {
      const allowed = await scopeOf(address, true);
      if (allowed.status !== 200) return allowed;
      const provider = await providerScope(serviceId);
      if (!provider || !sameServiceEnvironment(address, provider)) return { status: 404 } as const;
      const saved = await records.list({ ...address, direction: 'incoming', serviceId });
      const page = paginateById(saved.sort((a, b) => a.id.localeCompare(b.id)), limit, cursor,
        ['service-requests', installationId, teamId, address.appId, address.environment, serviceId, address.personId]);
      return { status: 200, body: { ...page, items: page.items.map(providerRequest) } } as const;
    },
    async request(address: ServiceAddress, input: Types['BindingRequest'], requestKey: string) {
      const allowed = await scopeOf(address, true);
      if (allowed.status !== 200) return allowed;
      const { serviceId, contractVersion } = input;
      const consumer = { installationId, teamId, appId: address.appId, environment: address.environment };
      const key = digest(['binding-request', teamId, address.personId, requestKey]);
      const team = (await store.readTeamDirectory(address.personId)).find((entry) => entry.team.id === teamId);
      if (!team || team.role !== 'owner') return { status: 404 } as const;
      const location = new URL('/dashboard/teams/' + encodeURIComponent(team.team.name) + '/apps/' + encodeURIComponent(allowed.app.slug) +
        '/environments/' + encodeURIComponent(address.environment) + '/dependencies', siteOrigin);
      const respond = async (record: SpokeServiceRequest) => {
        if (record.direction !== 'outgoing' || !sameServiceEnvironment(record.scope, consumer) || record.serviceId !== serviceId ||
            record.contractVersion !== contractVersion) return conflict;
        if (record.peerId === installationId) {
          const local = await localDependencyService(store, consumer, serviceId, contractVersion);
          if (!local) return { status: 404 } as const;
          const id = incomingServiceRequestId(installationId, installationId, record.id);
          const incoming = await records.reserve({ ...record, id, key: id, direction: 'incoming', scope: {
            installationId, teamId, appId: local.service.appId, environment: local.service.environment,
          } }, address.personId);
          if (!incoming || incoming.requestId !== record.id) return conflict;
        }
        location.searchParams.set('binding', record.id);
        return { status: 201, body: binding(await deliver(record), siteOrigin), location: location.href } as const;
      };
      const existing = await records.byKey(installationId, key);
      if (existing) return respond(existing);
      const id = randomUUID();
      const appName = allowed.app.displayName;
      const teamName = team.profile.displayName;
      const local = await localDependencyService(store, consumer, serviceId, contractVersion);
      if (local) {
        const saved = await records.reserve({ id, requestId: id, key, direction: 'outgoing', scope: consumer, consumer,
          serviceId, contractVersion, peerId: installationId, appName, teamName, workspaceName,
          startedAt: currentTime() }, address.personId);
        return saved ? respond(saved) : { status: 404 } as const;
      }
      const callback = (await bindingConsumerTarget(store, address))?.callback;
      const encrypted = await relay.prepare({ id, requestId: id, serviceId, contractVersion,
        ...(callback ? { bindingCallback: callback } : {}),
        payload: { purpose: 'request', consumer, appName, teamName, workspaceName } });
      if (encrypted.status !== 200) return encrypted.status === 404 ? { status: 404 } as const : unavailable;
      const { prepared } = encrypted;
      if (prepared.id !== id || prepared.envelope.requestId !== id || prepared.envelope.serviceId !== serviceId ||
          prepared.envelope.contractVersion !== contractVersion || prepared.envelope.purpose !== 'request') return unavailable;
      const saved = await records.reserve({ id, requestId: id, key, direction: 'outgoing', scope: consumer, consumer, serviceId,
        contractVersion, peerId: prepared.envelope.recipientInstallationId, appName, teamName, workspaceName, ...(callback ? { bindingCallback: callback } : {}),
        startedAt: currentTime(), outbox: prepared }, address.personId);
      return saved ? respond(saved) : { status: 404 } as const;
    },
    async decide(address: ServiceAddress, serviceId: string, id: string, input: Types['BindingDecision']) {
      const allowed = await scopeOf(address, true);
      if (allowed.status !== 200) return allowed;
      const prior = await records.get({ installationId, id });
      if (!prior || prior.direction !== 'incoming' || prior.serviceId !== serviceId || !sameServiceEnvironment(prior.scope, address)) return { status: 404 } as const;
      const local = prior.peerId === installationId;
      const provider = await providerScope(serviceId, prior.contractVersion, local);
      if (!provider || !sameServiceEnvironment(provider, address) || !local && !prior.peerKey) return { status: 404 } as const;
      const decisionDigest = digest([input.decision, input.note ?? null]);
      if (local) {
        const saved = await store.withAppDeploymentExecution(address.appId, async () => {
          const outgoing = await records.get({ installationId, id: prior.requestId });
          if (!outgoing || outgoing.direction !== 'outgoing' || outgoing.peerId !== installationId ||
              outgoing.serviceId !== serviceId || outgoing.contractVersion !== prior.contractVersion ||
              !sameServiceEnvironment(outgoing.scope, prior.consumer)) return;
          const current = prior.decision ? undefined : await localDependencyService(store, prior.consumer, serviceId, prior.contractVersion);
          if (!prior.decision && (!current || !sameServiceEnvironment(current.service, address))) return;
          if (current && input.decision === 'approve' && ['oidc@1', 'oidc', 'identity'].includes(current.service.input.capability) &&
              identityReady && !await identityReady(address, current.deployment.id)) return;
          const incoming = await records.update({ installationId, id }, address.personId, row => {
            if (row.decision) return row.decision.digest === decisionDigest ? row : undefined;
            if (!current) return;
            return { ...row, decision: { choice: input.decision, messageId: randomUUID(), at: currentTime(), digest: decisionDigest,
              ...(input.decision === 'approve' ? { providerDeployment: { id: current.deployment.id, revision: current.deployment.revision },
                providerPublicationId: current.publicationId } : {}) } };
          });
          if (!incoming?.decision) return;
          const updated = await records.update({ installationId, id: outgoing.id }, address.personId, row =>
            !row.decision || row.decision.messageId === incoming.decision!.messageId ? { ...row, decision: incoming.decision! } : undefined);
          if (updated) return incoming;
        });
        return saved ? { status: 200, body: providerRequest(saved) } as const : conflict;
      }
      if (prior.decision) return prior.decision.choice === input.decision && prior.decision.digest === decisionDigest
        ? { status: 200, body: providerRequest(await deliver(prior)) } as const : conflict;
      if (provider.retirement) return { status: 409, reason: 'This service has closed access to new consumers.' } as const;
      let providerDeployment: { id: string; revision: number } | undefined;
      if (input.decision === 'approve') {
        const applied = await store.latestAppDeployment(address);
        if (!applied?.observed?.length || applied.action === 'stop_keep_data' || applied.action === 'remove' ||
            await store.hasAppRemovalFence(address.appId, address.environment)) return { status: 409, reason: 'Verify the provider environment before approving access.' } as const;
        if (allowed.app.kind === 'shared_service' && ['identity', 'oidc'].includes(provider.input.capability) &&
            identityReady && !await identityReady(address, applied.id)) {
          return { status: 409, reason: 'Verify the application realm in Shared Identity setup before approving access.' } as const;
        }
        providerDeployment = { id: applied.id, revision: applied.revision };
      }
      const messageId = randomUUID();
      const encrypted = await relay.prepare({ id: messageId, requestId: prior.requestId, serviceId, contractVersion: prior.contractVersion,
        recipient: { installationId: prior.peerId, key: prior.peerKey! }, payload: { purpose: 'decision', consumer: prior.consumer, ...input,
          ...(input.decision === 'approve' && prior.bindingAccess ? { providerApiOrigin: apiOrigin } : {}) } });
      if (encrypted.status !== 200) return unavailable;
      const { prepared } = encrypted;
      if (prepared.id !== messageId || prepared.envelope.requestId !== prior.requestId || prepared.envelope.serviceId !== serviceId ||
          prepared.envelope.contractVersion !== prior.contractVersion || prepared.envelope.purpose !== 'decision' ||
          prepared.envelope.recipientInstallationId !== prior.peerId || prepared.envelope.recipientKeyId !== prior.peerKey!.id) return unavailable;
      const saved = await store.withAppDeploymentExecution(address.appId, async () => {
        const current = await providerScope(serviceId, prior.contractVersion);
        if (!current || current.retirement || !sameServiceEnvironment(current, address)) return;
        if (providerDeployment) {
          const applied = await store.latestAppDeployment(address);
          if (applied?.id !== providerDeployment.id || applied.revision !== providerDeployment.revision ||
              await store.hasAppRemovalFence(address.appId, address.environment)) return;
        }
        return records.update({ installationId, id }, address.personId, (row) => {
          if (row.acceptedMessage !== prior.acceptedMessage) return;
          if (row.decision) return row.decision.digest === decisionDigest ? row : undefined;
          return { ...row, decision: { choice: input.decision, messageId, at: currentTime(), digest: decisionDigest,
            ...(providerDeployment ? { providerDeployment } : {}) }, outbox: prepared };
        });
      });
      return saved ? { status: 200, body: providerRequest(await deliver(saved)) } as const : conflict;
    },
    tick() {
      pending ??= exchange().finally(() => { pending = undefined; });
      return pending;
    },
    async close() { await pending?.catch(() => undefined); },
  };
}
