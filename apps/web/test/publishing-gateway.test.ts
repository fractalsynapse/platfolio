import assert from 'node:assert/strict';
import { test } from 'node:test';
import { composeWebGateway } from '../src/server/gateway.ts';

const team = '/dashboard/teams/publisher-fixture';

test('the hub Publishing entry works independently of the integration marketplace', () => {
  for (const marketplace of ['off', 'on']) {
    const hub = composeWebGateway({ PLATFOLIO_DEPLOY_PROFILE: 'hub', PLATFOLIO_INTEGRATION_MARKETPLACE: marketplace });
    assert.equal(hub.allows(team + '/publishing'), true);
    assert.equal(hub.allows(team + '/publishing/'), true);
    assert.equal(hub.allows(team + '/publishing/listing-private'), false);
    assert.equal(hub.allows(team + '/marketplace'), marketplace === 'on');
  }
  const spoke = composeWebGateway({ PLATFOLIO_DEPLOY_PROFILE: 'spoke' });
  assert.equal(spoke.allows(team + '/publishing'), true);
  assert.equal(spoke.allows(team + '/publishing/listing-private'), true);
});
