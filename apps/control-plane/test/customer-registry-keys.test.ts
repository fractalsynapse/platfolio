import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { customerRegistryKeys } from '../../../packages/deployments/src/artifacts/customer-registry-keys.ts';
import type { MarketplacePlatformAcquisition } from '../../../packages/contracts/src/marketplace-release.ts';
import { marketplaceRetainedNamespace } from '../../../packages/deployments/src/artifacts/customer-marketplace-copy.ts';
import { registryTeamNamespace } from '../../../packages/contracts/src/spoke-registry-key.ts';

test('managed registry keys issue once and survive restart with their expiry, scope and revocation intact', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'platfolio-registry-keys-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const status = async () => ({ state: 'available' as const });
  const worker = () => customerRegistryKeys(directory, 'fixture', status);
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const request = (key: string, access: 'pull' | 'push_pull', repository = 'workbench/web') => ({
    requestDigest: createHash('sha256').update(key).digest('hex'),
    intent: { repository, access, expiresAt: new Date(now + 60_000).toISOString() },
  });
  const input = request('same-key', 'pull');
  const [first, replay] = await Promise.all([worker().managed.issue(input), worker().managed.issue(input)]);
  const issued = first.status === 201 ? first : replay;
  assert.equal(issued.status, 201);
  assert.equal((first.status === 201 ? replay : first).status, 409);
  assert.equal((await worker().managed.issue({ ...input, intent: { ...input.intent, access: 'push_pull' } })).status, 409);
  const { key, token, username } = issued.credential;
  const authorization = 'Basic ' + Buffer.from(username + ':' + token).toString('base64');
  const repository = registryTeamNamespace('fixture') + '/projects/workbench/web';
  assert.deepEqual(await worker().managed.list(), [key]);
  assert.deepEqual(await worker().authorize(authorization), { operation: 'ci', repository, readOnly: true });
  assert.equal(await customerRegistryKeys(directory, 'other-fixture', status).authorize(authorization), undefined);
  assert.equal(await worker().managed.revoke('3b1f15ed-4bc7-40d8-ab38-0352baae3d25'), false);
  assert.doesNotMatch(await readFile(join(directory, 'registry-keys', key.id + '.json'), 'utf8'), new RegExp(token));
  now += 61_000;
  assert.equal(await worker().authorize(authorization), undefined);
  assert.equal((await worker().managed.issue(request('foreign', 'push_pull', registryTeamNamespace('other') + '/projects/web'))).status, 422);
  assert.equal(await worker().managed.revoke(key.id), true);
  assert.ok((await worker().managed.list())[0]?.revokedAt);
  assert.equal(await worker().managed.revoke(key.id), true);
});

test('deployment keys authorize only the verified private copy of a public upstream release', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'platfolio-upstream-keys-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const digest = 'sha256:' + 'ab21'.repeat(16);
  const published = 'docker.io/platfolio-fixtures/web@' + digest;
  const receipt: MarketplacePlatformAcquisition = { id: 'fixture-acquisition', teamId: 'buyer', variant: 'shared-service',
    acquiredAt: new Date().toISOString(), release: { platformId: 'fixture', version: '1.0.0-rc.1', installer: 'public-compose@1',
      descriptorDigest: 'cd32'.repeat(16), images: [published] } };
  const origin = 'https://registry.example.test';
  const namespace = registryTeamNamespace('buyer') + '/' + marketplaceRetainedNamespace(receipt.release);
  const repo = namespace + '/upstream-image';
  const tag = 'sha-' + digest.slice(7);
  const ready = async () => ({ state: 'ready' as const, registry: origin, verifiedAt: new Date().toISOString(),
    images: [{ published, retained: new URL(origin).host + '/' + repo + ':' + tag + '@' + digest }] });
  const keys = customerRegistryKeys(directory, 'buyer', ready);
  const key = await keys.deployment(receipt);
  const authorization = 'Basic ' + Buffer.from(key.username + ':' + key.password).toString('base64');
  assert.deepEqual(await keys.authorize(authorization), { operation: 'pull', namespace, images: [{ repo, tag, digest }] });
  assert.equal(await customerRegistryKeys(directory, 'another-team', ready).authorize(authorization), undefined);
});
