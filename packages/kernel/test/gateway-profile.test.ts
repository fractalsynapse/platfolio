import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createKernel, disposeKernel } from '../src/app.ts';
import { composeGatewayProfile } from '../src/gateway-profile.ts';
import { gatewayProfile } from '../src/gateway-profile-node.ts';

test('the shipped bundles give the gateway different capabilities and preserve its operation scope', async () => {
  const hub = gatewayProfile('hub');
  const spoke = gatewayProfile('private');
  for (const profile of [hub, spoke]) {
    assert.equal(profile.has('accounts'), true);
    assert.equal(profile.has('notifications'), true);
    assert.equal(profile.permits('both'), true);
  }
  assert.equal(hub.has('workspace-launch'), true);
  assert.equal(hub.has('app-hosting'), false);
  assert.equal(spoke.has('workspace-launch'), false);
  assert.equal(spoke.has('app-hosting'), true);
  assert.equal(spoke.permits('hub'), false);
  assert.equal(hub.permits('spoke'), false);

  const kernel = await createKernel({ gatewayProfile: spoke, server: { host: '127.0.0.1', port: 0 },
    requiredServices: ['gatewayProfile'],
    extensions: [{ id: 'test-gateway', requires: ['gatewayProfile'], routes: [
      { method: 'GET', path: '/local', operationId: 'profileTest', handle: async (_request, _params, context) => ({
        status: 200, body: { apps: context.gatewayProfile.profile.has('app-hosting') },
      }) },
    ] }],
  });
  try {
    assert.equal(kernel.gatewayProfile.profile, spoke);
    const response = await fetch('http://127.0.0.1:' + kernel.server.address.port + '/local');
    assert.deepEqual(await response.json(), { apps: true });
  } finally { await disposeKernel(kernel); }
});

test('a profile patch replaces or disables registered plugins by ID', () => {
  const base = '- { id: notifications, name: notifications }';
  const profile = composeGatewayProfile('private', base, '- insert: [{ id: work, name: workspace-launch }]',
    '- { id: work, name: app-hosting }\n- { id: notifications, disabled: true }');
  assert.equal(profile.bind('workspace-launch', () => assert.fail('displaced plugin was started')), undefined);
  assert.equal(profile.bind('app-hosting', () => 'mounted'), 'mounted');
  assert.equal(profile.has('notifications'), false);
  assert.throws(() => composeGatewayProfile('hub', base, '- { id: missing, disabled: true }'), /Unknown gateway plugin/);
  assert.throws(() => composeGatewayProfile('hub', base, '- insert: [{ id: notifications, name: accounts }]'), /Duplicate gateway plugin/);
  assert.throws(() => composeGatewayProfile('hub', base, '- { id: notifications, name: ./module }'));
});
