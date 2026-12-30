import assert from 'node:assert/strict';
import { test } from 'node:test';
import { composeWebGateway } from '../src/server/gateway.ts';

const publishing = '/dashboard/teams/publisher/publishing';
const listing = publishing + '/listing-example';

test('the hub serves normal Platforms publishing with or without the integration store', () => {
  for (const marketplace of ['on', 'off']) {
    const gateway = composeWebGateway({ PLATFOLIO_DEPLOY_PROFILE: 'hub', PLATFOLIO_INTEGRATION_MARKETPLACE: marketplace });
    assert.ok(gateway.allows(publishing));
    assert.ok(gateway.allows(publishing + '/'));
    assert.equal(gateway.allows('/dashboard/teams/publisher/marketplace'), marketplace === 'on');
    assert.ok(gateway.allows(listing));
    assert.ok(gateway.allows(listing + '/'));
    assert.equal(gateway.allows(publishing + '/other/private'), false);
    assert.equal(gateway.allows('/dashboard/teams/publisher/apps/private'), false);
  }
});

test('the spoke retains its existing publishing entry and detail routes', () => {
  const gateway = composeWebGateway({ PLATFOLIO_DEPLOY_PROFILE: 'spoke' });
  assert.ok(gateway.allows(publishing));
  assert.ok(gateway.allows(listing));
});
