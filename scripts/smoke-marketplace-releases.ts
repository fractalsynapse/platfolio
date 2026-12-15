import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { createIdentityFixture, defaultIdentityConfig, signToken } from '../packages/contracts/src/index.ts';
import { MarketplaceAcquisitionReceiptSchema } from '../packages/contracts/src/marketplace-release.ts';
import { createKernel, disposeKernel } from '../packages/kernel/src/index.ts';
import { createArtifactGateway, createRegistryGateway } from '../packages/deployments/src/artifacts/artifact-gateway.ts';
import { buildCapabilities } from '../apps/control-plane/src/capabilities.ts';
import { artifactImages, artifactNamespace, loadArtifactGraph, registryAuthorization } from '../packages/deployments/src/artifacts/marketplace-artifacts.ts';
import { customerMarketplaceConnection } from '../packages/deployments/src/hosting/customer-marketplace-connection.ts';
import { customerMarketplaceCopy } from '../packages/deployments/src/artifacts/customer-marketplace-copy.ts';
import { verifyMarketplaceInstall } from '../packages/deployments/src/hosting/customer-marketplace-install.ts';
import { customerMarketplaceRetention, verifyCustomerCopy } from '../packages/deployments/src/artifacts/customer-marketplace-retention.ts';
import { customerRegistryKeys } from '../packages/deployments/src/artifacts/customer-registry-keys.ts';
import { publishMarketplaceBundle } from './publish-marketplace-bundle.ts';

const app = resolve(process.argv[2] ?? '../platfolio-starter-web');
const source = {
  compose: await readFile(join(app, 'compose.yaml'), 'utf8'),
  inventory: await readFile(join(app, 'environment.yaml'), 'utf8'),
  configuration: await readFile(join(app, 'platfolio.marketplace.yaml'), 'utf8'),
};
assert.match(await readFile(join(app, 'src/identity.mjs'), 'utf8'), /openid-client/);
const temporary = await mkdtemp(join(tmpdir(), 'platfolio-release-smoke-'));
const runId = randomBytes(6).toString('hex');
const docker = promisify(execFile);
const containers: string[] = [];
const servers: Server[] = [];
const cleanup: Array<() => Promise<unknown>> = [];
const hash = (data: string | Buffer) => createHash('sha256').update(data).digest('hex');

async function run(image: string, port: number, options: string[] = []) {
  const { stdout } = await docker('docker', ['run', '--detach', '--rm', '--publish', `127.0.0.1::${port}`, ...options, image]);
  const container = stdout.trim();
  containers.push(container);
  const published = await docker('docker', ['port', container, `${port}/tcp`]);
  return { container, origin: 'http://' + published.stdout.trim() };
}

async function ready(url: string) {
  for (let i = 0; i < 100; i += 1) {
    const response = await fetch(url, { signal: AbortSignal.timeout(2000) }).catch(() => undefined);
    if (response?.ok) return response;
    await response?.body?.cancel();
    await delay(250);
  }
  throw new Error(`Local fixture did not become ready at ${new URL(url).pathname}`);
}

async function listen(server: Server) {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  servers.push(server);
  return 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
}

try {
  const [backend, customer, database] = await Promise.all([
    run('registry:3', 5000), run('registry:3', 5000),
    run('postgres:17.11', 5432, ['-e', 'POSTGRES_PASSWORD=local-fixture-only', '-e', 'POSTGRES_DB=platfolio']),
  ]);
  await Promise.all([ready(backend.origin + '/v2/'), ready(customer.origin + '/v2/')]);
  const spoke = { origin: '', backend: customer.origin };
  const targetTeam = randomUUID();
  const registryKeys = customerRegistryKeys(temporary, targetTeam, async () => ({ state: 'available' }));
  spoke.origin = await listen(createRegistryGateway(spoke, registryKeys.authorize));
  const host = new URL(spoke.origin).host;
  const dockerConfig = join(temporary, 'docker-config');
  await mkdir(dockerConfig, { mode: 0o700 });
  const login = (username: string, secret: string, registry = host) => new Promise<void>((resolve, reject) => {
    const child = execFile('docker', ['--config', dockerConfig, 'login', '--username', username, '--password-stdin', registry],
      (error) => error ? reject(error) : resolve());
    child.stdin!.end(secret);
  });
  const ciKeys = registryKeys.ci(new URL(spoke.origin));
  const ciKey = await ciKeys.create({ label: 'Private CI', repository: 'starter-web' });
  const ciAuth = 'Basic ' + Buffer.from(`${ciKey.id}:${ciKey.password}`).toString('base64');
  const privateRepo = ciKey.image.slice(host.length + 1);
  const privateImages = new Map<string, string>();
  await login(ciKey.id, ciKey.password);
  for (const tag of ['selected', 'internal']) {
    const name = ciKey.image + ':' + tag;
    await docker('docker', ['build', '--quiet', '--provenance=true', '--label', `org.opencontainers.image.revision=${tag}`, '--tag', name, app]);
    const { stdout } = await docker('docker', ['--config', dockerConfig, 'push', name]);
    const digest = /(sha256:[a-f0-9]{64}) size: \d+/.exec(stdout)?.[1];
    assert.ok(digest);
    privateImages.set(tag, digest);
    await docker('docker', ['image', 'rm', name]);
    await docker('docker', ['--config', dockerConfig, 'pull', ciKey.image + '@' + digest]);
  }
  const internal = privateImages.get('internal')!;
  const selected = privateImages.get('selected')!;
  assert.notEqual(internal, selected);
  const spokeRequest = async (path: string, method = 'HEAD', authorization = ciAuth) => {
    const response = await fetch(spoke.origin + path, { method, headers: { authorization } });
    await response.body?.cancel();
    return response.status;
  };
  assert.equal(await spokeRequest(`/v2/${privateRepo}-other/manifests/${selected}`), 404);
  assert.equal(await spokeRequest('/v2/' + privateRepo.replace('/projects/starter-web', '/releases/starter-web/0.1.0/web') + '/blobs/uploads/', 'POST'), 404);
  assert.deepEqual(await (await fetch(backend.origin + '/v2/_catalog')).json(), { repositories: [] });
  console.log('Pushed and cold-pulled two Starter Web builds with no hub running. The hub registry stayed empty.');
  for (let attempt = 0; ; attempt += 1) {
    try { await docker('docker', ['exec', database.container, 'pg_isready', '-h', '127.0.0.1']); break; }
    catch (error) { if (attempt === 30) throw error; await delay(500); }
  }
  const config = { origin: '', backend: backend.origin, key: randomBytes(48).toString('base64url') };
  const gateway = createArtifactGateway(config);
  config.origin = await listen(gateway);
  const identity = createIdentityFixture();
  const hub = await createKernel({
    provider: 'fake', identity: defaultIdentityConfig(identity), identityKeys: [identity.jwk],
    store: { driver: 'postgres', migrate: true, connectionString: `postgresql://postgres:local-fixture-only@${new URL(database.origin).host}/platfolio` },
    server: { port: 0 }, extensions: buildCapabilities({ build: { version: null, commit: '0'.repeat(40), buildTime: new Date(0).toISOString() },
      marketplaceEnabled: true, artifacts: config }),
  });
  const hubStore = hub.store;
  const stopHub = async () => {
    await disposeKernel(hub);
    await hubStore.close();
  };
  cleanup.push(stopHub);
  const api = `http://127.0.0.1:${hub.server.address.port}`;
  const request = (path: string, token: string, body: object, method = 'POST') => fetch(api + path, {
    method, headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' }, body: JSON.stringify(body),
  });

  async function owner(name: string) {
    const person = await hub.store.resolvePerson({ issuer: identity.issuer, subject: name });
    assert.ok(person.ok);
    const team = await hub.store.seedInstallationTeam({ id: randomUUID(), name, personId: person.value.person.id });
    assert.ok(team.ok);
    return { id: team.value.id, token: signToken(identity, { scope: 'platfolio.user', subject: name }) };
  }
  const [seller, buyer, outsider] = await Promise.all([owner('publisher'), owner('buyer'), owner('uncovered')]);
  const publisher = `/api/v1/teams/${seller.id}/marketplace/platforms`;
  const created = await request(publisher, seller.token, { slug: 'starter-web-oidc', title: 'Starter Web with OIDC', variant: 'hosted-application' });
  assert.equal(created.status, 201);
  const { id: platformId } = await created.json() as { id: string };

  async function enroll(teamId: string) {
    const installationId = randomUUID();
    const code = randomBytes(32).toString('base64url');
    const credential = randomBytes(32).toString('base64url');
    assert.ok(await hub.store.issueMarketplaceEnrollment(teamId, installationId, hash(code), new Date(Date.now() + 60_000).toISOString()));
    assert.equal((await request(`/api/v1/marketplace/installations/${installationId}/enrollment`, code, { registryDigest: hash(credential) })).status, 204);
    const client = customerMarketplaceConnection(api, { status: async () => 'ready',
      readMarketplaceGrant: async () => ({ version: 1, grant: { hub: api, installationId, credential, claimed: true } }),
      writeMarketplaceGrant: async () => { throw new Error('Fixture already enrolled'); },
    });
    return { client, installationId };
  }
  const enrolled = await enroll(buyer.id);
  const separate = await enroll(outsider.id);

  const publication = { ...source, api, teamId: seller.id, platformId, token: seller.token, service: 'web', offer: 'maintenance' as const };
  const releases = [];
  for (const version of ['0.1.1', '0.1.2']) {
    const builtImage = `platfolio-starter-web:release-smoke-${runId}-${version}`;
    await docker('docker', ['build', '--quiet', '--provenance=true', '--label', `org.opencontainers.image.version=${version}`, '--tag', builtImage, app]);
    const spokeSource = { image: ciKey.image, digest: selected, username: ciKey.id, password: ciKey.password };
    releases.push(await publishMarketplaceBundle(version === '0.1.2'
      ? { ...publication, version, spoke: spokeSource } : { ...publication, version, builtImage }));
    if (version === '0.1.1') {
      assert.deepEqual(await publishMarketplaceBundle({ ...publication, version, builtImage }), releases[0]);
      await assert.rejects(publishMarketplaceBundle({ ...publication, version, builtImage,
        configuration: source.configuration.replace('independently hosted', 'privately hosted') }), /\(409\)/);
    } else {
      await assert.rejects(publishMarketplaceBundle({ ...publication, version: '0.1.1', builtImage }), /\(409\)/);
    }
  }
  const [first, second] = releases;
  assert.ok(first && second && first.descriptorDigest !== second.descriptorDigest);
  assert.equal(await enrolled.client.acquire({ ...first, descriptorDigest: '0'.repeat(64) }), undefined);
  const coverage = async (open: boolean) => {
    const result = await request(`${publisher}/${platformId}/maintenance`, seller.token, {
      buyerTeamId: buyer.id, through: new Date(Date.now() + (open ? 3_600_000 : -3_600_000)).toISOString(),
    }, 'PUT');
    assert.equal(result.status, 204);
  };
  await coverage(true);
  const firstReceipt = await enrolled.client.acquire(first);
  assert.ok(firstReceipt);
  await coverage(false);
  assert.deepEqual(await enrolled.client.acquire(first), firstReceipt);
  assert.equal(await enrolled.client.acquire(second), undefined);
  await assert.rejects(enrolled.client.pullGrant(second));
  assert.equal(await separate.client.acquire(first), undefined);
  await assert.rejects(separate.client.pullGrant(first));

  const target = { id: randomUUID(), teamId: buyer.id, name: 'starter-web', provider: 'railway' } as const;
  const retainRegistry = { origin: customer.origin };
  const saved = customerMarketplaceCopy(temporary);
  const retention = customerMarketplaceRetention(temporary, target.teamId, retainRegistry, saved.savedLayout);
  const noSource = async () => { throw new Error('OCI installs cannot read the publisher repository'); };
  const verifiedFirst = await verifyMarketplaceInstall(target, firstReceipt, noSource, undefined, () => enrolled.client.pullGrant(first));
  assert.equal((await saved.start(firstReceipt, () => enrolled.client.pullGrant(first))).state, 'copying');
  await coverage(true);
  const secondReceipt = await enrolled.client.acquire(second);
  assert.ok(secondReceipt);
  assert.ok(secondReceipt.release.images[0]?.endsWith('@' + selected));
  const publishedRepo = artifactNamespace(platformId, second.version) + '/web';
  assert.equal((await fetch(backend.origin + '/v2/' + publishedRepo + '/manifests/' + internal, { method: 'HEAD' })).status, 404);
  assert.equal((await fetch(backend.origin + '/v2/' + privateRepo + '/manifests/' + internal, { method: 'HEAD' })).status, 404);
  assert.deepEqual(await ciKeys.list(), [{ id: ciKey.id, label: ciKey.label, createdAt: ciKey.createdAt,
    image: ciKey.image, repository: ciKey.repository }]);
  const otherTeamKeys = customerRegistryKeys(temporary, 'other-team', async () => ({ state: 'available' }));
  assert.equal(await otherTeamKeys.authorize(ciAuth), undefined);
  assert.equal(await otherTeamKeys.ci(new URL(spoke.origin)).revoke(ciKey.id), false);
  assert.ok(await ciKeys.revoke(ciKey.id));
  assert.equal(await spokeRequest(`/v2/${privateRepo}/manifests/${internal}`), 401);
  assert.equal(await spokeRequest(`/v2/${privateRepo}/manifests/${internal}`, 'HEAD', ''), 401);
  const verifiedSecond = await verifyMarketplaceInstall(target, secondReceipt, noSource, undefined, () => enrolled.client.pullGrant(second));
  assert.equal((await retention.start(secondReceipt, () => enrolled.client.pullGrant(second))).state, 'syncing');
  for (let tries = 0; (await retention.status(secondReceipt)).state === 'syncing' && tries < 240; tries += 1) await delay(250);
  assert.equal((await retention.status(secondReceipt)).state, 'ready');
  for (let tries = 0; (await saved.status(firstReceipt)).state === 'copying' && tries < 240; tries += 1) await delay(250);
  const layout = await saved.savedLayout(firstReceipt);
  assert.ok(layout);
  const digests = [verifiedFirst, verifiedSecond].map(({ plan }) => plan?.environments.find(({ name }) => name === 'staging')?.services[0]?.digest);
  assert.ok(digests[0] && digests[1] && digests[0] !== digests[1]);
  for (const receipt of [firstReceipt, secondReceipt]) assert.equal(receipt.release.bundle?.compose, source.compose);
  console.log('Published two immutable Starter Web versions. Verified replay, conflict, expiry, separate buyer and renewal.');

  // Verify digest scoping at the gateway before taking the hub offline.
  const firstGrant = await enrolled.client.pullGrant(first);
  const secondImage = artifactImages({ origin: config.origin }, artifactNamespace(platformId, second.version), secondReceipt.release.images)[0]!;
  assert.equal((await fetch(`${config.origin}/v2/${secondImage.repo}/manifests/${secondImage.digest}`, {
    headers: { authorization: registryAuthorization(firstGrant) },
  })).status, 404);
  const revoke = await request(`/api/v1/teams/${buyer.id}/marketplace/installations/${enrolled.installationId}`, buyer.token, {}, 'DELETE');
  assert.equal(revoke.status, 204);
  await assert.rejects(enrolled.client.pullGrant(first));
  gateway.closeAllConnections();
  await new Promise<void>((resolve) => gateway.close(() => resolve()));
  cleanup.pop();
  await stopHub();
  await assert.rejects(enrolled.client.pullGrant(first));
  let pullAttempts = 0;
  const noHub = async () => { pullAttempts += 1; throw new Error('Imports must work with the hub offline'); };
  const manifestPath = join(layout, 'blobs', 'sha256', digests[0].slice(7));
  const manifest = await readFile(manifestPath);
  await writeFile(manifestPath, Buffer.alloc(manifest.length, 0));
  await assert.rejects(retention.retain(firstReceipt, noHub));
  assert.equal((await retention.status(firstReceipt)).state, 'failed');
  await writeFile(manifestPath, manifest);
  assert.equal((await retention.start(firstReceipt, noHub)).state, 'syncing');
  for (let tries = 0; (await retention.status(firstReceipt)).state === 'syncing' && tries < 240; tries += 1) await delay(250);
  const imported = await retention.status(firstReceipt);
  assert.equal(imported.state, 'ready');
  // An explicit sync checks the retained registry again, even when the receipt already has a copy.
  assert.equal((await retention.start(firstReceipt, noHub)).state, 'syncing');
  for (let tries = 0; (await retention.status(firstReceipt)).state === 'syncing' && tries < 240; tries += 1) await delay(250);
  const verifiedAgain = await retention.status(firstReceipt);
  assert.equal(verifiedAgain.state, 'ready');
  assert.deepEqual(verifiedAgain.images, imported.images);
  assert.equal(verifiedAgain.registry, imported.registry);
  assert.ok(Date.parse(verifiedAgain.verifiedAt) >= Date.parse(imported.verifiedAt));
  assert.equal(pullAttempts, 0);
  const restarted = customerMarketplaceRetention(temporary, target.teamId, retainRegistry, saved.savedLayout);
  assert.deepEqual(await restarted.status(firstReceipt), verifiedAgain);
  const records = join(temporary, 'retained-marketplace-releases');
  const entries = await Promise.all((await readdir(records)).map(async (file) => JSON.parse(await readFile(join(records, file), 'utf8')) as {
    receipt: unknown; registry: string; images: Array<{ published: string; retained: string }>;
  }));
  assert.equal(entries.length, 2);
  const retained = entries.map((record) => {
    const receipt = MarketplaceAcquisitionReceiptSchema.parse(record.receipt);
    assert.ok(record.registry === customer.origin && record.images.length === 1);
    const mapping = record.images[0]!;
    assert.equal(mapping.published, receipt.release.images[0]);
    const match = /^[^/]+\/(.+):([\w.-]+)@(sha256:[a-f0-9]{64})$/.exec(mapping.retained);
    assert.ok(match);
    const [, repo, tag, digest] = match;
    assert.equal(digest, mapping.published.split('@')[1]);
    return { reference: mapping.retained, image: { repo: repo!, tag: tag!, digest: digest! } };
  });
  console.log('Imported the existing saved layout with the hub offline, rejected tampering, and recovered the sync status after restart.');
  const keys = customerRegistryKeys(temporary, target.teamId, retention.status);
  const key = await keys.create(firstReceipt, 'Docker acceptance');
  assert.ok(key);
  const { password, ...metadata } = key;
  assert.deepEqual(await keys.list(firstReceipt), [metadata]);
  assert.deepEqual(await keys.list(secondReceipt), []);
  const stored = await readFile(join(temporary, 'registry-keys', key.id + '.json'), 'utf8');
  assert.ok(!stored.includes(password));
  const outside = customerRegistryKeys(temporary, 'other-team', retention.status);
  assert.deepEqual(await outside.list(firstReceipt), []);
  assert.equal(await outside.revoke(firstReceipt, key.id), false);
  assert.equal(await keys.revoke(secondReceipt, key.id), false);

  const retainedGateway = { origin: '', backend: customer.origin };
  const reopenedKeys = customerRegistryKeys(temporary, target.teamId, restarted.status);
  retainedGateway.origin = await listen(createRegistryGateway(retainedGateway, reopenedKeys.authorize));
  const authorization = 'Basic ' + Buffer.from(`${key.id}:${password}`).toString('base64');
  assert.equal(await outside.authorize(authorization), undefined);
  const [own, otherRelease] = [imported, await retention.status(secondReceipt)].map((status) => {
    assert.equal(status.state, 'ready');
    return status.images[0]!.retained.split('/').slice(1).join('/');
  });
  assert.ok(own && otherRelease);
  const manifestRoute = (ref: string) => '/v2/' + ref.replace(/:[^:@]+@/, '/manifests/');
  const pull = async (ref: string, method = 'GET', headers: Record<string, string> = { authorization }) => {
    const reply = await fetch(retainedGateway.origin + manifestRoute(ref), { method, headers });
    await reply.body?.cancel();
    return reply.status;
  };
  assert.equal(await pull(own, 'GET', {}), 401);
  assert.equal(await pull(own), 200);
  assert.equal(await pull(otherRelease), 404);
  assert.equal(await pull(own, 'PUT'), 404);

  const receiptTarget = { selection: firstReceipt.release, receiptId: firstReceipt.id, images: firstReceipt.release.images };
  const deploymentCopy = await restarted.deploymentCopy(receiptTarget);
  assert.deepEqual(deploymentCopy, { receipt: firstReceipt, images: imported.images });
  assert.equal(await restarted.deploymentCopy({ ...receiptTarget, receiptId: secondReceipt.id }), undefined);
  await assert.rejects(restarted.deploymentCopy({ ...receiptTarget, images: secondReceipt.release.images }));
  assert.ok(deploymentCopy);
  const [deployment, replay] = await Promise.all([keys.deployment(deploymentCopy.receipt), reopenedKeys.deployment(firstReceipt)]);
  assert.deepEqual(replay, deployment);
  assert.deepEqual(await keys.list(firstReceipt), [metadata]);
  assert.equal(await keys.revoke(firstReceipt, deployment.username), false);
  const deploymentAuthorization = 'Basic ' + Buffer.from(`${deployment.username}:${deployment.password}`).toString('base64');
  assert.equal(await pull(own, 'GET', { authorization: deploymentAuthorization }), 200);
  assert.equal(await pull(otherRelease, 'GET', { authorization: deploymentAuthorization }), 404);
  assert.equal(await outside.authorize(deploymentAuthorization), undefined);

  const retainedHost = new URL(retainedGateway.origin).host;
  await login(key.id, password, retainedHost);
  await docker('docker', ['--config', dockerConfig, 'pull', retainedHost + '/' + own]);
  assert.equal(await reopenedKeys.revoke(firstReceipt, key.id), true);
  assert.deepEqual(await reopenedKeys.list(firstReceipt), []);
  assert.equal(await pull(own), 401);
  await assert.rejects(docker('docker', ['--config', dockerConfig, 'pull', retainedHost + '/' + own]));
  await login(deployment.username, deployment.password, retainedHost);
  await docker('docker', ['--config', dockerConfig, 'pull', retainedHost + '/' + own]);
  console.log('Docker pulled with both operator and deployment credentials with the hub offline. Verified release scope, team isolation and operator revocation.');

  for (const { image, reference } of retained) {
    await verifyCustomerCopy(retainRegistry, image);
    const launched = await run(reference, 8080, ['--pull=always']);
    await (await ready(launched.origin + '/healthz')).body?.cancel();
    console.log(`Independently pulled and started ${image.digest} from the customer registry with the hub offline.`);
  }
  const { image } = retained[0]!;
  await assert.rejects(verifyCustomerCopy(retainRegistry, { ...image, repo: image.repo + '-missing' }), /missing/);
  const graph = await loadArtifactGraph(customer.origin, image);
  assert.ok(graph.manifests.size > 1, 'Retained the OCI index and all its child manifests');
  const configBlob = [...graph.blobs.entries()].sort(([, a], [, b]) => a - b)[0]!;
  const damaged = await listen(createServer((req, res) => {
    const path = req.url ?? '/';
    if (req.method === 'GET' && path.endsWith('/blobs/' + configBlob[0])) {
      res.writeHead(200, { 'content-length': configBlob[1] }).end(Buffer.alloc(configBlob[1]));
      return;
    }
    void fetch(customer.origin + path, { method: req.method ?? 'GET', headers: { accept: req.headers.accept ?? '*/*' } }).then(async (response) => {
      res.writeHead(response.status, Object.fromEntries(response.headers)).end(req.method === 'HEAD' ? undefined : Buffer.from(await response.arrayBuffer()));
    }).catch(() => res.writeHead(502).end());
  }));
  await assert.rejects(verifyCustomerCopy({ origin: damaged }, image), /does not match its descriptor/);
  console.log('Rejected missing and altered registry copies. Both retained records matched the original receipts and OCI pins.');
} finally {
  for (const server of servers) { server.closeAllConnections(); server.close(); }
  await Promise.allSettled(cleanup.map((fn) => fn()));
  await Promise.allSettled(containers.map((container) => docker('docker', ['stop', container])));
  await rm(temporary, { recursive: true });
}
