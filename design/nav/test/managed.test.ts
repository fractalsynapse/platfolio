import { world } from '../../fixtures/entities/world.ts';
import { startManaged } from '../../fixtures/managed/install.ts';
import { appOperation } from '../../fixtures/operations/apps.ts';
import { transition } from '../../fixtures/operations/lifecycle.ts';
import { test } from 'node:test';
import { strict as assert } from 'node:assert';

function managed(screen: string) {
  const w = world('managed', 'http://127.0.0.1:4328');
  startManaged(w, 'managed-app-' + screen);
  return w;
}
const path = {
  teamId: 'product-engineering',
  appId: 'product-engineering-research-library',
  environment: 'production',
};
const key = path.appId + '/' + path.environment;

test('the optional first administrator is invited once and only on verified deployment', () => {
  for (const firstAdministrator of ['', 'reviewer@example.test']) {
    const w = managed('install');
    const grants = w.appRecords.settings.get(key)!.grants;
    const body: Record<string, string> = { action: 'deploy' };
    if (firstAdministrator) body.firstAdministrator = firstAdministrator;
    appOperation(
      w,
      'planEnvironmentChange',
      path,
      body,
      new URLSearchParams(),
      new Request('http://localhost', { method: 'POST' }),
    );
    const change = w.change!;
    assert.equal(!!change.plan.firstAdministratorRequested, !!firstAdministrator);
    assert.equal(w.appRecords.reviewRecipient, firstAdministrator || undefined);
    assert.doesNotMatch(JSON.stringify(change.plan), /reviewer@example/);
    assert.equal(
      transition(change, 'applying').firstAdministrator,
      firstAdministrator ? 'pending' : undefined,
    );
    assert.equal(grants.length, 0);
    assert.equal(transition(change, 'succeeded').firstAdministrator, firstAdministrator ? 'sent' : undefined);
    transition(change, 'succeeded');
    assert.deepEqual(
      grants.map((row) => [row.address, row.role]),
      firstAdministrator ? [[firstAdministrator, 'admin']] : [],
    );
  }
});

test('the managed app, binding, deployment and grant share the reviewed environment', () => {
  const w = managed('remove-review');
  const record = w.appRecords.settings.get(key)!;
  assert.equal(w.apps.filter((a) => a.id === path.appId).length, 1);
  assert.deepEqual(w.services.bindings[0]!.consumer, record.access.scope);
  assert.equal(w.change!.plan.scope.appId, path.appId);
  assert.equal(w.deployments.environments.get(path.appId)![0], w.change!.environment);
  assert.equal(record.grants[0]!.status, 'active');
  transition(w.change!, 'succeeded');
  assert.equal(record.grants[0]!.status, 'revoked');
  assert.equal(record.grants[1]!.status, 'active');
  assert.equal(managed('access').appRecords.settings.get(key)!.grants[0]!.status, 'active');
});
