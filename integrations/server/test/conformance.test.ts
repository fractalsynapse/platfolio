import assert from 'node:assert/strict';
import test from 'node:test';
import integration from '../src/index.ts';

test('protects all deployment operations with the reviewed host key and deployment digest', async () => {
  const hostKeyFingerprint = 'SHA256:' + 'A'.repeat(43);
  const target = { host: 'server.example.com', port: 22, user: 'platfolio', hostKeyFingerprint, credentialRef: 'server-deploy' };
  const plan = { project: 'starter-web', planDigest: 'sha256:' + 'b'.repeat(64),
    images: ['registry.example.com/starter-web@sha256:' + 'a'.repeat(64)] };
  let trusted = false;
  const calls: string[] = [];
  const server = integration().hosting.connect(target, {
    async hostKey() { return trusted ? hostKeyFingerprint : 'SHA256:' + 'B'.repeat(43); },
    async invoke(connection, action, request) {
      assert.deepEqual(connection, target);
      assert.deepEqual(request, plan);
      calls.push(action);
      return { ...request, state: 'healthy' };
    },
  });
  await assert.rejects(server.deploy(plan), /host key verification failed/);
  trusted = true;
  await assert.rejects(server.deploy({ ...plan, images: ['registry.example.com/starter-web:latest'] }));
  assert.equal((await server.deploy(plan)).state, 'healthy');
  assert.equal((await server.status(plan)).planDigest, plan.planDigest);
  assert.equal((await server.rollback(plan)).state, 'healthy');
  assert.deepEqual(calls, ['deploy', 'status', 'rollback']);
});
