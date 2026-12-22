import assert from 'node:assert/strict';
import { generateKeyPairSync, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { request } from 'node:http';
import { createServer, request as httpsRequest, type Server } from 'node:https';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { createIdentityFixture, signToken } from '../../../packages/contracts/src/index.ts';
import { boot, configFromEnv } from '../../../apps/control-plane/src/index.ts';
import { createProductClient } from '../../../packages/ui/src/sdk/client.ts';
import { signR2Read } from '../../../packages/deployments/src/artifacts/r2-read.ts';
import { productGateway } from '../../../apps/api/src/product.ts';
import { inspectIntegrationTarball, integrationTarballIntegrity } from '../../../packages/integration-marketplace/src/index.ts';
import { newSharedServerFleet, submitFleetOffer } from '../src/fleet/shared-server-fleet.ts';
import { runnerDigest, runnerDocumentDigest, runnerRawKey, type RunnerSchemas as Model } from '../src/fleet/server-runner-wire.ts';
import { serverRunnerState } from '../src/fleet/server-runner-state.ts';
import type { LibvirtFixture } from './libvirt.ts';

type Release = { file: string; version: string; id: string; digest: string; publisher: string; publisherKeyId: string };
export type Inventory = { baseline: Release; candidate: Release; workspace: Model['ServerSpokeInstaller']; api: string; assets: string };
const installationId = 'local-server-rehearsal';
const teamId = 'team-local-server-rehearsal';
const teamSlug = 'local-server-rehearsal';
const ownerScope = { installationId, teamId, installationRole: 'hub' } as const;
const reviewId = 'local-rehearsal-candidate';

function validateInventory(fixture: LibvirtFixture, inventory: Inventory) {
  assert.equal(inventory.assets, `https://${fixture.address}:${fixture.apiPort}`);
  assert.equal(new URL(inventory.workspace.artifact).origin, inventory.assets);
  for (const release of [inventory.baseline, inventory.candidate]) assert.match(release.file, /^[a-zA-Z0-9_.-]+\.tgz$/);
}

export async function localHub(fixture: LibvirtFixture, inventory: Inventory) {
  validateInventory(fixture, inventory);
  const identity = createIdentityFixture();
  const issuer = generateKeyPairSync('ed25519');
  const data = join(fixture.directory, 'data');
  const baselineOrigin = inventory.assets + '/native/baseline/';
  const privateBase = fixture.privateCandidateBase ? new URL(fixture.privateCandidateBase) : undefined;
  const grant = privateBase ? JSON.parse(await readFile(join(data, 'artifact-grant.json'), 'utf8')) : undefined;
  const candidateOrigin = privateBase ? new URL('candidate/', privateBase).href : inventory.assets + '/native/candidate/';
  const ca = await readFile(join(data, 'ca.crt'));
  const requestKeys: typeof fetch = async (input, options) => {
    if (String(input) === identity.issuer + '/certs') return Response.json({ keys: [identity.jwk] });
    const url = new URL(input instanceof Request ? input.url : input);
    if (!privateBase || url.origin !== privateBase.origin || !url.pathname.startsWith(privateBase.pathname)) return fetch(input, options);
    const header = Object.fromEntries(new Headers(options?.headers));
    return new Promise<Response>((resolve, reject) => {
      const operation = httpsRequest({ hostname: fixture.address, port: fixture.apiPort, servername: url.hostname, ca,
        method: options?.method ?? 'GET', path: url.pathname + url.search, signal: options?.signal ?? undefined,
        headers: { ...header, host: url.host }, agent: false }, reply => {
        const headers = new Headers(reply.headers['content-length'] ? { 'content-length': reply.headers['content-length'] } : {});
        resolve(new Response(Readable.toWeb(reply) as ReadableStream<Uint8Array>, { status: reply.statusCode ?? 502, headers }));
      });
      operation.on('error', reject);
      operation.end();
    });
  };
  const env = {
    PLATFOLIO_API_ORIGIN: inventory.api, PLATFOLIO_SITE_ORIGIN: inventory.api, PLATFOLIO_DEPLOY_PROFILE: 'hub',
    PLATFOLIO_INSTALLATION_ID: installationId, PLATFOLIO_INTEGRATION_MARKETPLACE: 'on',
    PLATFOLIO_IDENTITY_ISSUER: identity.issuer, PLATFOLIO_IDENTITY_AUDIENCE: identity.audience,
    PLATFOLIO_IDENTITY_JWKS_URI: identity.issuer + '/certs',
    PLATFOLIO_HUB_INTEGRATION_REVIEWER_SUBJECT: 'owner',
    PLATFOLIO_SERVER_RUNNER_SIGNING_KEY: issuer.privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64url'),
    PLATFOLIO_SERVER_RUNNER_BOOTSTRAP: JSON.stringify({ releaseOrigin: baselineOrigin, releaseKey: inventory.baseline.publisher,
      jobKey: runnerRawKey(issuer.publicKey), additionalPublishers: [{ releaseOrigin: privateBase?.href ?? candidateOrigin,
        releaseKey: inventory.candidate.publisher }] }),
    PLATFOLIO_STAGING_INTEGRATION_POLICY: JSON.stringify({ repository: 'platfolio-fixtures/local-driver', repositoryId: '1',
      sourceRef: 'refs/heads/staging', validationWorkflow: '.github/workflows/integration.yml', buildWorkflow: '.github/workflows/integration.yml',
      installationId, teams: [teamId], trustedFleets: [newSharedServerFleet(ownerScope).id],
      apiOrigin: inventory.api, artifactBase: privateBase?.href ?? candidateOrigin, nativePublisherKeyId: inventory.candidate.publisherKeyId }),
    ...(grant ? { PLATFOLIO_STAGING_CANDIDATE_READ_ACCESS_KEY: grant.accessKeyId,
      PLATFOLIO_STAGING_CANDIDATE_READ_SECRET_KEY: grant.secretAccessKey } : {}),
    HOST: '127.0.0.1', PORT: '0',
  };
  const config = configFromEnv(env);
  let actorId: string;
  const receipts = new Map<string, number>();
  const blocked = new Set<string>();
  let proxy: Server | undefined;
  const gateway = await boot(config, requestKeys, [{
    id: 'local-rehearsal-fixture', requires: ['store'],
    async onBoot({ store }) {
      const person = await store.resolvePerson({ issuer: identity.issuer, subject: 'owner' });
      assert.ok(person.ok);
      actorId = person.value.person.id;
      assert.ok((await store.seedInstallationTeam({ id: teamId, name: teamSlug, personId: actorId, displayName: 'Server rehearsal', requestHash: teamId })).ok);
      for (const [kind, release] of [['baseline', inventory.baseline], ['candidate', inventory.candidate]] as const) {
        const tarball = await readFile(join(data, release.file));
        assert.equal(runnerDigest(tarball), release.digest);
        const artifact = await inspectIntegrationTarball({ name: '@platfolio/server', version: release.version }, tarball, integrationTarballIntegrity(tarball));
        const saved = await store.runtimeIntegrations.retain(artifact, kind === 'candidate' ? {
          channel: 'staging_candidate', receiptId: reviewId, installationId, teamId, commit: inventory.workspace.pin.sourceCommit!,
          validationRunId: '1', validationAttempt: 1, buildRunId: '1', buildAttempt: 1,
          manifestDigest: runnerDigest(reviewId), tarballDigest: release.digest,
        } : undefined);
        assert.equal(saved.id, release.id);
        if (kind === 'baseline') await store.runtimeIntegrations.retainPublication({
          ...saved, publisher: teamId, placement: 'hub_and_spokes', publishedAt: new Date().toISOString(),
        });
        else assert.ok(await store.runtimeIntegrations.submit({ id: reviewId, actorId, teamId, requestKey: reviewId, release: saved,
          source: 'local-rehearsal', notes: 'Locally signed fixture bytes', proof: 'provenance', submittedAt: new Date().toISOString(), status: 'in_review' }));
      }
    },
  }, productGateway(config, env, requestKeys)]);

  try {
    proxy = createServer({ key: await readFile(join(data, 'hub.key')), cert: await readFile(join(data, 'hub.crt')) },
      (incoming, response) => void (async () => {
        let path = new URL(incoming.url ?? '/', inventory.assets).pathname;
        if (privateBase && incoming.headers.host === privateBase.host && path.startsWith(privateBase.pathname + 'candidate/')) {
          const time = String(incoming.headers['x-amz-date'] ?? '');
          const fields = /^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/.exec(time);
          if (incoming.method !== 'GET' || !fields) { response.writeHead(403).end(); return; }
          const [, year, month, day, hour, minute, second] = fields;
          const at = new Date(year + '-' + month + '-' + day + 'T' + hour + ':' + minute + ':' + second + 'Z');
          const signed = signR2Read(new URL(path, privateBase), 'GET', grant, at);
          if (Math.abs(Date.now() - at.getTime()) > 60_000 || incoming.headers.authorization !== signed.authorization ||
              incoming.headers['x-amz-content-sha256'] !== signed['x-amz-content-sha256']) { response.writeHead(403).end(); return; }
          path = '/native/' + path.slice(privateBase.pathname.length);
        } else if (privateBase && path.startsWith('/native/candidate/')) {
          response.writeHead(403).end();
          return;
        }
        if (incoming.method === 'GET' && /^\/(?:workspace\.json|native\/(?:baseline|candidate)\/[a-z0-9_.-]+)$/.test(path)) {
          if (blocked.has(path)) { response.writeHead(503).end(); return; }
          const file = join(data, path);
          const item = await stat(file);
          receipts.set(path, (receipts.get(path) ?? 0) + 1);
          response.writeHead(200, { 'content-length': item.size, 'cache-control': 'no-store' });
          createReadStream(file).pipe(response);
          return;
        }
        if (!path.startsWith('/api/v2/')) { response.writeHead(404).end(); return; }
        const forward = request({ host: '127.0.0.1', port: gateway.address.port, path: incoming.url,
          method: incoming.method, headers: incoming.headers }, upstream => {
          if (path.startsWith('/api/v2/bridge/extensions/server/') && (upstream.statusCode ?? 500) >= 400) {
            console.log('Runner bridge', incoming.method, path.split('/').at(-1), upstream.statusCode);
          }
          response.writeHead(upstream.statusCode ?? 502, upstream.headers);
          upstream.pipe(response);
        });
        forward.on('error', () => response.writeHead(502).end());
        incoming.pipe(forward);
      })().catch(() => { if (!response.headersSent) response.writeHead(500); response.end(); }));
    const listener = proxy;
    await new Promise<void>((resolve, reject) => {
      listener.once('error', reject);
      listener.listen(fixture.apiPort, fixture.address, resolve);
    });
  } catch (error) {
    await gateway.stop();
    throw error;
  }

  const base = 'http://127.0.0.1:' + gateway.address.port;
  const rest = createProductClient({ baseUrl: base + '/api/v2' });
  const path = { teamId };
  const headers = () => ({ Authorization: 'Bearer ' + signToken(identity, { subject: 'owner', scope: 'platfolio.user',
    extra: { azp: 'platfolio-web', sid: 'local-runner-rehearsal', email: 'owner@example.test', email_verified: true,
      auth_time: Math.floor(Date.now() / 1000) } }) });
  const key = () => ({ 'Idempotency-Key': randomUUID() });
  const params = () => ({ path, header: key() });
  const ledger = serverRunnerState(gateway.ctx.store.serverRunners, installationId, inventory.api);
  async function apply(plan?: Model['Plan']) {
    assert.ok(plan, 'The requested local plan could not be generated');
    assert.deepEqual(plan.blockers, []);
    const path = { planId: plan.id };
    const approve = await rest.POST('/plans/{planId}/approvals', { headers: headers(), params: { path, header: key() }, body: { digest: plan.digest } });
    assert.equal(approve.response.status, 200, JSON.stringify(approve.error));
    const result = await rest.POST('/plans/{planId}/applications', { headers: headers(), params: { path, header: key() },
      body: { digest: plan.digest, approvalId: approve.data!.id } });
    assert.equal(result.response.status, 202, JSON.stringify(result.error));
    return result.data!;
  }
  async function activate(releaseId: string, action: 'enable' | 'update' | 'rollback') {
    const current = await gateway.ctx.store.runtimeIntegrations.current({ kind: 'team', teamId }, '@platfolio/server');
    const result = await rest.POST('/teams/{teamId}/integrations/plans', { headers: headers(), params: params(), body: {
      releaseId, action, package: '@platfolio/server', expectedRevision: current?.revision ?? 0,
    } });
    assert.equal(result.response.status, 201, JSON.stringify(result.error));
    return apply(result.data);
  }

  return {
    activate,
    candidateReads() {
      return [...receipts.entries()].filter(([path]) => path.startsWith('/native/candidate/') && /\.(?:deb|rpm)$/.test(path))
        .reduce((total, [, count]) => total + count, 0);
    },
    async admit() {
      const approved = await rest.POST('/administration/integration-reviews/staging-candidates/{submissionId}/decisions', {
        headers: headers(), params: { path: { submissionId: reviewId }, header: key() },
        body: { action: 'approve_for_staging', expectedStatus: 'in_review', expectedManifestDigest: runnerDigest(reviewId),
          reason: 'Verify the signed native rehearsal packages in the isolated test installation.' },
      });
      assert.equal(approved.response.status, 201, JSON.stringify(approved.error));
    },
    async tlsPolicy() {
      const saved = await rest.PUT('/teams/{teamId}/server-runner-tls-policy', { headers: headers(), params: params(),
        body: { expectedRevision: 0, preference: { mode: 'existing_certificate', certificateSlot: 'server-cert', keySlot: 'server-key' } } });
      assert.equal(saved.response.status, 200, JSON.stringify(saved.error));
    },
    async fleet() {
      const result = await rest.GET('/extensions/server/teams/{teamId}/fleet', { headers: headers(), params: { path } });
      assert.equal(result.response.status, 200, JSON.stringify(result.error));
      return result.data!;
    },
    async installer(revision: number) {
      const ready = await rest.POST('/extensions/server/teams/{teamId}/fleet/installer', {
        headers: headers(), params: params(), body: { action: 'enroll', expectedRevision: revision },
      });
      assert.equal(ready.response.status, 201, JSON.stringify(ready.error));
      const download = await fetch(base + new URL(ready.data!.download.href).pathname, { headers: headers() });
      assert.equal(download.status, 200);
      const data = await download.text();
      assert.equal(runnerDigest(data), ready.data!.digest);
      return data;
    },
    async approve(hostname: string) {
      const listing = await rest.GET('/teams/{teamId}/server-runner-discovery', { headers: headers(), params: { path } });
      const selected = listing.data?.items.find(row => row.host.hostname === hostname && row.state === 'pending_approval');
      if (!selected) return false;
      const result = await rest.POST('/teams/{teamId}/server-runner-discovery/{runnerId}/decision', {
        headers: headers(), params: { path: { ...path, runnerId: selected.id }, header: key() },
        body: { action: 'approve', expectedDigest: selected.reviewDigest, keyFingerprint: selected.fingerprint },
      });
      assert.equal(result.response.status, 200, JSON.stringify(result.error));
      return true;
    },
    async configureIngress(revision: number) {
      const prepared = await rest.POST('/extensions/server/teams/{teamId}/fleet/plans', { headers: headers(), params: params(),
        body: { action: 'configure_ingress', expectedRevision: revision, workspaceIngress: { workspaceDomain: fixture.zone, floatingAddress: fixture.vip } } });
      assert.equal(prepared.response.status, 201, JSON.stringify(prepared.error));
      return apply(prepared.data);
    },
    // Seed a locally reviewed launch from the retained first-party attestation. The real fleet broker
    // signs the job, the elected native runner verifies the workspace manifest, and Compose starts the spoke.
    async launch() {
      const active = await gateway.ctx.store.runtimeIntegrations.current({ kind: 'team', teamId }, '@platfolio/server');
      assert.ok(active);
      const result = await ledger.change(teamId, actorId!, ({ managed }, now) => {
        const fleet = managed.sharedFleet;
        assert.ok(fleet && fleet.workspaceIngress?.workspaceDomain === fixture.zone);
        assert.equal(fleet.activationRevision, active.revision);
        const rollout = fleet.rollouts[fleet.desiredRolloutId!]!;
        const operationId = randomUUID();
        const workloadId = randomUUID();
        const subject = { kind: 'workspace', name: fixture.workspaceName, packageReleaseId: inventory.workspace.packageReleaseId } as const;
        const resources = { cpuMillis: 500, memoryBytes: 900_000_000, storageBytes: 1_000_000_000 };
        const serviceNames = ['api', 'database', 'identity', 'registry-storage', 'site', 'vault', 'worker'];
        const origins = Object.fromEntries(Object.values(managed.runners).map(row => [row.receipt.runnerId, {
          site: `https://${fixture.workspaceName}.${fixture.zone}`, api: `https://${fixture.workspaceName}-api.${fixture.zone}`,
          identity: `https://${fixture.workspaceName}-identity.${fixture.zone}`, registry: `https://${fixture.workspaceName}-registry.${fixture.zone}`,
        }]));
        const digest = runnerDocumentDigest([inventory.workspace, subject, serviceNames, origins, resources]);
        const candidates = Object.values(managed.runners).filter(row => row.host.hostname === fixture.workspaceRunner).map(row => ({
          runnerId: row.receipt.runnerId, bindingRevision: row.receipt.bindingRevision!, state: 'eligible' as const,
        }));
        assert.equal(candidates.length, 1, 'The reviewed workload host has one active binding');
        const queued = submitFleetOffer(fleet, ownerScope, { delegationId: fleet.id, operationId, workloadId,
          planDigest: digest, servicePlanDigest: digest, requirements: resources, desiredPin: inventory.workspace.pin },
        { fabricId: fleet.id, fabricRevision: fleet.revision, subject, policy: 'first_eligible', resources,
          integrationDigest: rollout.desired.release.bundleDigest, serviceNames, candidates, servicePlanDigest: digest }, now, undefined,
        { spokeId: workloadId, approvalId: randomUUID(), adapterRevision: active.changeId, installer: inventory.workspace, origins });
        assert.ok('body' in queued, 'The rehearsal placement could not be queued');
        return operationId;
      });
      assert.ok(result);
      return result;
    },
    async placement(id: string) {
      const { managed } = await ledger.read(teamId);
      return managed.sharedFleet?.placements[id];
    },
    async revoke(routeHost: string) {
      const fleet = await this.fleet();
      const backend = fleet.servers.find(server => server.id === routeHost);
      assert.ok(backend);
      const result = await rest.POST('/teams/{teamId}/server-runners/{runnerId}/binding-revocation', {
        headers: headers(), params: { path: { ...path, runnerId: routeHost }, header: key() },
        body: { expectedBindingRevision: backend.bindingRevision, reason: 'Verify route withdrawal in the disposable rehearsal.' },
      });
      assert.equal(result.response.status, 200, JSON.stringify(result.error));
    },
    blockCandidate(value: boolean) {
      for (const filename of ['platfolio-server-runner-x86_64', 'platfolio-server-runner-arm64']) {
        for (const extension of ['deb', 'deb.sig', 'rpm', 'rpm.sig']) {
          const path = '/native/candidate/' + filename + '.' + extension;
          if (value) blocked.add(path);
          else blocked.delete(path);
        }
      }
    },
    async close() {
      proxy?.closeAllConnections();
      if (proxy) await new Promise<void>(resolve => proxy!.close(() => resolve()));
      await gateway.stop();
    },
  };
}
