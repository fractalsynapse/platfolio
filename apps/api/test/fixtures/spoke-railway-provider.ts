import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { railwayIssuer } from '../../../../packages/contracts/src/railway-oauth.ts';
import { RailwayMock } from '../../../../packages/contracts/test/railway-mock.ts';

const callback = new URL(process.env.PLATFOLIO_RAILWAY_OAUTH_CALLBACK!);
assert.equal(callback.hostname, '127.0.0.1');
assert.equal(process.env.PLATFOLIO_RAILWAY_OAUTH_CLIENT, 'local-fixture');
const fetchLocal = globalThis.fetch;
const provider = new RailwayMock({ allowWorkspaceServiceActions: true, settleAfter: 0, simulateScheduledBackup: true });

function operationName(query: string) {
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
  const placed = [...provider.instances.values()].find(({ domains }) => domains.includes(target.hostname));
  if (placed) {
    assert.equal(target.protocol, 'https:');
    assert.equal(init?.redirect, 'error');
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
  const approved = new Headers(init?.headers).get('authorization') === 'Bearer fixture-approved-workspace';
  const { query, variables } = JSON.parse(String(init?.body));
  const operation = operationName(query);
  if (operation === 'me') {
    return Response.json({ data: { me: { workspaces: [{ id: approved ? 'local-fixture' : 'different-fixture', name: 'Local Railway fixture' }] } } });
  }
  assert.ok(approved, 'Provider mutation requires the approved fixture workspace');
  try {
    const data = await provider.graphql({ operation, query, variables, credential: await provider.workspace() });
    if (operation === 'environment.serviceInstances') await markOutage(data, String(variables.environmentId));
    if (operation === 'volumeCreate' && process.env.PLAYWRIGHT_RAILWAY_VOLUME_FILE) {
      await writeFile(process.env.PLAYWRIGHT_RAILWAY_VOLUME_FILE, JSON.stringify(provider.volumes), { mode: 0o600 });
    }
    return Response.json({ data });
  } catch (error) {
    return Response.json({ errors: [{ message: String(error) }] });
  }
};
