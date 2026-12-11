import assert from 'node:assert/strict';
import { test } from 'node:test';
import { railwayAppReturn } from '../src/server/railway-app-return.ts';

const team = '/dashboard/teams/workspace';
const configuration = team + '/apps/treedx/environments/staging/configuration';

test('Railway returns to app hosting or the selected secret editor', () => {
  assert.equal(railwayAppReturn(configuration + '?hosting=edit&images=build-1', team),
    configuration + '?hosting=edit&images=build-1#hosting-settings');
  assert.equal(railwayAppReturn(configuration + '?secret=TREEDX_SECRET_KEY_BASE', team),
    configuration + '?secret=TREEDX_SECRET_KEY_BASE#secret-editor');
  assert.equal(railwayAppReturn(configuration + '?images=//other.test&next=https://other.test', team),
    configuration + '?hosting=edit#hosting-settings');
});

test('Railway continuation stays on the same team’s app configuration page', () => {
  for (const address of [null, 'https://other.test' + configuration, '//other.test' + configuration,
    configuration.replace('/workspace/', '/other-team/'), team + '/connections/railway',
    configuration.replace('treedx', 'other%2fprivate'), configuration + '/../../lifecycle']) {
    assert.equal(railwayAppReturn(address, team), undefined);
  }
});
