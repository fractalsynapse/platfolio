import assert from 'node:assert/strict';
import { mock } from 'node:test';
import * as outbound from '../../../../packages/deployments/src/hosting/public-https.ts';

const fixtureOrigin = new URL(process.env.PLATFOLIO_TEST_UPSTREAM_ORIGIN!);
const registryBackend = new URL(process.env.PLATFOLIO_RETAINED_REGISTRY!);
const repository = process.env.PLATFOLIO_TEST_UPSTREAM_REPOSITORY!;
assert.equal(process.env.RAILWAY_WORKSPACE_ID, 'local-fixture');
assert.equal(fixtureOrigin.href, 'https://upstream-registry.example.test/');
assert.match(registryBackend.origin, /^https:\/\/127\.0\.0\.1:\d+$/);
assert.match(repository, /^platfolio\/[a-f0-9]{64}\/projects\/compose-from-github\/web$/);

// Keep the production transport for every other origin. The fixture uses the ordinary worker,
// including real credential decryption and Vault writes, against an isolated authenticated registry.
const source = new URL('../../../../packages/deployments/src/hosting/public-https.ts', import.meta.url);
mock.module(source, { namedExports: { ...outbound, publicHttpsRequest: (...args: Parameters<typeof outbound.publicHttpsRequest>) => {
  const request = outbound.publicHttpsRequest(...args);
  const [methods] = args;
  const fixtureRequest: typeof fetch = (input, init) => {
    const url = typeof input === 'string' ? new URL(input) : undefined;
    if (url?.origin !== fixtureOrigin.origin) return request(input, init);
    assert.ok(methods.includes(init?.method ?? 'GET'));
    assert.ok(url.pathname.startsWith(`/v2/${repository}/manifests/`) || url.pathname.startsWith(`/v2/${repository}/blobs/`));
    assert.equal(url.search + url.hash + url.username + url.password, '');
    return fetch(new URL(url.pathname, registryBackend), { ...init, redirect: 'error' });
  };
  return fixtureRequest;
} } });
