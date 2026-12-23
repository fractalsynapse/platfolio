import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { railwayIssuer } from '../../../../packages/contracts/src/railway-oauth.ts';
import { RailwayMock } from '../../../../packages/contracts/test/railway-mock.ts';

const callback = new URL(process.env.PLATFOLIO_RAILWAY_OAUTH_CALLBACK!);
assert.equal(callback.hostname, '127.0.0.1');
assert.equal(process.env.PLATFOLIO_RAILWAY_OAUTH_CLIENT, 'local-fixture');
const fetchLocal = globalThis.fetch;
const provider = new RailwayMock({ allowWorkspaceServiceActions: true, settleAfter: 0,
  simulateScheduledBackup: true, simulateDatabaseVolume: true, verifiedRoutingFor: ['starter-web.example.test'] });
provider.placementWorkspaces.set('local-fixture', { id: 'local-fixture', name: 'Local Railway fixture' });
const records = new Map<string, string>();
const snapshotRecords = new Map<string, string>();
const record = (environment: string) => records.get(environment) ?? 'original Starter Web fixture record';
let lastEvent = '';
let detachedWorkload: string | undefined;

async function publishVolumeFixture() {
  const path = process.env.PLAYWRIGHT_RAILWAY_VOLUME_FILE;
  if (path) await writeFile(path, JSON.stringify(provider.volumes), { mode: 0o600 });
}

async function applyRecoveryEvent() {
  const path = process.env.PLAYWRIGHT_RAILWAY_RECOVERY_FILE;
  if (!path) return;
  const event = await readFile(path, 'utf8').then((value) => JSON.parse(value) as {
    action: 'change-data' | 'swap' | 'stop' | 'confirm-volume-deletion'; environmentId: string; id: string; backupId?: string;
  }, (error: NodeJS.ErrnoException) => { if (error.code !== 'ENOENT') throw error; });
  if (!event || event.id === lastEvent) return;
  const { environmentId } = event;
  const environment = provider.environments.get(environmentId);
  assert.ok(environment?.name === 'staging' || environment?.name === 'production');
  if (event.action === 'change-data') records.set(environmentId, 'newer Starter Web fixture record');
  else if (event.action === 'confirm-volume-deletion') {
    assert.equal(process.env.PLAYWRIGHT_APP_REMOVAL, '1');
    assert.equal(environment.name, 'staging');
    const pending = provider.volumes.filter((volume) => volume.environmentId === environmentId && volume.pendingDeletion);
    assert.equal(pending.length, 1);
    assert.ok(detachedWorkload);
    assert.equal(provider.instances.get(detachedWorkload)?.status, 'REMOVED');
    provider.volumes = provider.volumes.filter((volume) => volume.id !== pending[0]?.id);
    await publishVolumeFixture();
  }
  else if (event.action === 'stop') {
    for (const [key, instance] of provider.instances) {
      if (key.startsWith(environmentId + ':') && instance.domains.length) instance.status = 'REMOVED';
    }
  } else {
    const volumes = provider.volumes.filter((entry) => entry.environmentId === environmentId && entry.serviceId);
    assert.equal(volumes.length, 1);
    const [source] = volumes;
    assert.ok(source);
    const backups = provider.volumeBackups.get('attachment-' + source.id);
    const backup = backups?.find(({ id }) => id === event.backupId);
    assert.ok(backup);
    const id = 'restored-' + source.id;
    provider.volumes.push({ ...source, id });
    source.serviceId = '';
    provider.volumeBackups.set('attachment-' + id, [{ ...backup, id: 'copy-' + backup.id }]);
    const saved = snapshotRecords.get(backup.id);
    assert.ok(saved);
    records.set(environmentId, saved);
  }
  lastEvent = event.id;
}

function operationName(query: string) {
  if (query.startsWith('query DeploymentPlacement(')) return 'project.placement';
  if (/latestDeployment \{ id status \} activeDeployments \{ id status \}/.test(query)) {
    return 'environment.removableDeployments';
  }
  const top = /\{\s*(\w+)/.exec(query)?.[1];
  if (top === 'project' || top === 'environment') {
    const child = new RegExp(top + '\\([^)]*\\)\\s*\\{\\s*(\\w+)').exec(query)?.[1];
    if (child && ['environments', 'services', 'config', 'serviceInstances', 'volumes', 'volumeInstances'].includes(child)) return top + '.' + child;
  }
  assert.ok(top, 'Missing fixture provider operation');
  return top;
}

async function markOutage(data: unknown, environmentId: string) {
  const path = process.env.PLAYWRIGHT_RAILWAY_OUTAGE_FILE;
  const environment = provider.environments.get(environmentId);
  if (!path || !environment) return;
  const outage = await readFile(path, 'utf8').then(
    (file) => JSON.parse(file) as { projectId: string; environment: string },
    (error: NodeJS.ErrnoException) => { if (error.code !== 'ENOENT') throw error; },
  );
  if (outage?.projectId !== environment.projectId || outage.environment !== environment.name) return;
  type Service = { latestDeployment?: { status: string }; activeDeployments: unknown[] };
  const report = data as { environment: { serviceInstances: { edges: { node: Service }[] } } };
  for (const { node } of report.environment.serviceInstances.edges) {
    if (node.latestDeployment) node.latestDeployment.status = 'CRASHED';
    node.activeDeployments = [];
  }
}

globalThis.fetch = async (input, init) => {
  const target = new URL(input instanceof Request ? input.url : input);
  const deployment = [...provider.instances.entries()].find(([, { domains }]) => domains.includes(target.hostname));
  if (deployment) {
    assert.equal(target.protocol, 'https:');
    assert.equal(init?.redirect, 'error');
    const [key, placed] = deployment;
    if (placed.status === 'SUCCESS' && target.pathname === '/recoveryz') {
      return Response.json({ schema: 'starter-v1', recordDigest: createHash('sha256').update(record(key.split(':')[0]!)).digest('hex') });
    }
    return new Response(null, { status: placed.status === 'SUCCESS' ? 204 : 503 });
  }
  if (target.origin !== railwayIssuer) return fetchLocal(input, init);
  if (target.pathname === '/oauth/token') {
    const body = new URLSearchParams(String(init?.body));
    assert.equal(body.get('client_id'), 'local-fixture');
    assert.equal(body.get('redirect_uri'), callback.href);
    assert.match(body.get('code_verifier') ?? '', /^[A-Za-z0-9_-]{43}$/);
    const code = body.get('code');
    assert.ok(code === 'fixture-other-workspace' || code === 'fixture-approved-workspace');
    return Response.json({ access_token: code, refresh_token: 'fixture-refresh', expires_in: 3600, scope: 'openid workspace:admin' });
  }
  assert.equal(target.pathname, '/graphql/v2');
  const authorization = new Headers(init?.headers).get('authorization');
  const token = authorization?.slice('Bearer '.length);
  const otherWorkspace = token === 'fixture-other-workspace-token';
  const workspaceToken = token === 'fixture-spoke-workspace-token-one' || token === 'fixture-spoke-workspace-token-two' ||
    token === 'fixture-spoke-workspace-token-three' || otherWorkspace;
  const grantedWorkspace = otherWorkspace ? 'unapproved-workspace' : 'local-fixture';
  const revocation = process.env.PLAYWRIGHT_RAILWAY_REVOKED_TOKEN;
  const revoked = revocation && await readFile(revocation, 'utf8');
  if (workspaceToken && token && revoked?.split('\n').includes(token)) return Response.json({ errors: [{ message: 'Not Authorized' }] });
  const denied = () => Response.json({ errors: [{ message: 'Not Authorized' }] });
  const approved = workspaceToken || authorization === 'Bearer fixture-approved-workspace';
  const { query, variables } = JSON.parse(String(init?.body));
  const operation = operationName(query);
  if (operation === 'apiToken') {
    const id = workspaceToken ? grantedWorkspace : 'unapproved-workspace';
    return Response.json({ data: { apiToken: { workspaces: [{ id }] }, workspace: { id } } });
  }
  if (operation === 'workspace' && query.includes('{ id name }') && workspaceToken) {
    return variables?.workspaceId === grantedWorkspace
      ? Response.json({ data: { workspace: { id: grantedWorkspace, name: 'Local Railway fixture' } } }) : denied();
  }
  if (operation === 'me') {
    if (workspaceToken) return denied();
    return Response.json({ data: { me: { workspaces: [{ id: approved ? 'local-fixture' : 'different-fixture', name: 'Local Railway fixture' }] } } });
  }
  assert.ok(approved, 'Provider mutation requires the approved fixture workspace');
  try {
    await applyRecoveryEvent();
    if (operation === 'volumeDelete' && process.env.PLAYWRIGHT_APP_REMOVAL === '1') {
      const volume = provider.volumes.find(({ id }) => id === variables.volumeId);
      assert.ok(volume);
      assert.equal(provider.environments.get(volume.environmentId)?.name, 'staging');
      detachedWorkload = volume.environmentId + ':' + volume.serviceId;
      const instance = provider.instances.get(detachedWorkload);
      assert.equal(instance?.status, 'REMOVED');
      instance.deploymentId = 'fixture-volume-detach-' + volume.id;
      instance.status = 'SUCCESS';
      volume.serviceId = '';
      volume.pendingDeletion = true;
      await publishVolumeFixture();
      return Response.json({ data: { volumeDelete: true } });
    }
    const data = await provider.graphql({ operation, query, variables, credential: await provider.workspace() });
    if (operation === 'volumeInstanceBackupCreate') {
      const volume = provider.volumes.find(({ id }) => 'attachment-' + id === variables.volumeInstanceId);
      const saved = provider.volumeBackups.get(variables.volumeInstanceId)?.at(-1);
      if (volume && saved) snapshotRecords.set(saved.id, record(volume.environmentId));
    }
    if (operation === 'environment.volumeInstances') {
      const edges = (data as { environment: { volumeInstances: { edges: { node: { serviceId: string | null } }[] } } }).environment.volumeInstances.edges;
      for (const { node } of edges) if (node.serviceId === '') node.serviceId = null;
    }
    if (operation === 'environment.serviceInstances') await markOutage(data, String(variables.environmentId));
    if (operation === 'volumeCreate') await publishVolumeFixture();
    return Response.json({ data });
  } catch (error) {
    return Response.json({ errors: [{ message: String(error) }] });
  }
};
