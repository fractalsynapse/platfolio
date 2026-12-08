import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Ready, Version } from '@platfolio/api-contract/generated/types';
import { CONTRACT_VERSION } from '@platfolio/contracts';
import { workerReportGrants, workerReportPath } from '../../../../packages/contracts/src/worker-report-grant.ts';

// Runs inside the built API container. All endpoints stay on the test network.
const api = process.env.PLATFOLIO_API_ORIGIN;
const worker = process.env.PLATFOLIO_LAUNCH_WORKER_URL;
const secret = process.env.PLATFOLIO_LAUNCH_WORKER_KEY;
const team = process.env.PLATFOLIO_LAUNCH_TEAM;
const spoke = process.env.PLATFOLIO_INSTALLATION_ID;
assert.ok(api && worker && secret && team && spoke);

async function request(url: string, status: number, init?: RequestInit) {
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(5000) });
  assert.equal(response.status, status, url);
  return response;
}

const version = await (await request(`${api}/version`, 200)).json() as Version;
assert.equal(version.commit, process.argv[2]);
assert.equal(version.installationRole, 'private');
assert.equal(version.providerContract?.version, CONTRACT_VERSION);
const readiness = await (await request(`${api}/readyz`, 200)).json() as Ready;
assert.equal(readiness.status, 'ready');
for (const name of ['identity', 'database']) {
  assert.equal(readiness.checks.find((check) => check.name === name)?.status, 'ok');
}

const discovery = await (await request(`${api}/.well-known/oauth-protected-resource/mcp`, 200)).json() as { resource?: string };
assert.equal(discovery.resource, `${api}/mcp`);
const mcp = await request(`${api}/mcp`, 401, {
  method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
  body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
});
assert.match(mcp.headers.get('www-authenticate') ?? '', /^Bearer\b/);

const rpc = (credential?: string) => ({ method: 'POST',
  headers: { 'content-type': 'application/json', ...(credential ? { authorization: `Bearer ${credential}` } : {}) },
  body: JSON.stringify({ action: 'setup', body: { vaultOnly: true } }) });
assert.deepEqual(await (await request(`${worker}/status`, 200)).json(), { status: 'ok' });
await request(`${worker}/launch`, 404, rpc());
const setup = await (await request(`${worker}/launch`, 200, rpc(secret))).json() as { openBao?: string; workerKey?: string };
assert.equal(setup.openBao, 'uninitialized');
assert.equal(typeof setup.workerKey, 'string');

const grant = (installation: string) => workerReportGrants(installation, team, secret).issue(randomUUID(), 'queue');
const report = (status: number, credential?: string) => request(api + workerReportPath, status, {
  method: 'PUT', headers: { 'content-type': 'application/json', ...(credential ? { authorization: `Bearer ${credential}` } : {}) },
  body: JSON.stringify({ observedAt: new Date().toISOString(), ready: true, completedJobs: 1 }),
});
await report(401);
await report(401, grant('different-spoke'));
await report(404, grant(spoke));
console.log(`Private image ${version.commit} passed API readiness, MCP authentication, worker setup, and report scope checks.`);
