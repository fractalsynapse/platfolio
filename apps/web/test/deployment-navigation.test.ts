import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deploymentReturn, withDeploymentReturn } from '../src/server/deployment-navigation.ts';

const team = '/dashboard/teams/fixture-team';
const environment = team + '/apps/starter-web/environments/staging';
const operation = '/dashboard/operations/fixture-operation';

test('deployment returns preserve the history cursor and nested activity context', () => {
  const history = environment + '/deployments?cursor=page-two';
  const activity = team + '/activity?' + new URLSearchParams({ type: 'deployment', from: team + '/deployments?environment=staging' });
  for (const [origin, label] of [[history, 'Return to deployments'], [activity, 'Return to activity']] as const) {
    const selected = deploymentReturn(origin, team, environment);
    assert.equal(selected?.label, label);
    const query = new URL(withDeploymentReturn(operation, selected?.href), 'https://workspace.example').searchParams;
    assert.equal(query.get('from'), origin);
  }
});

test('deployment returns stay in the authorized team and exact environment', () => {
  for (const invalid of [
    'https://other.example' + team + '/deployments',
    '/dashboard/teams/another-team/deployments',
    environment.replace('staging', 'production') + '/deployments',
    team + '/connections',
    'setup',
  ]) {
    assert.equal(deploymentReturn(invalid, team, environment), undefined);
  }
  assert.equal(withDeploymentReturn(operation), operation);
});

test('an authorized promotion can return to the same app’s staging history', () => {
  const production = environment.replace('staging', 'production');
  const history = environment + '/deployments?cursor=page-two';
  assert.equal(deploymentReturn(history, team, production), undefined);
  assert.equal(deploymentReturn(history, team, production, environment)?.href, history);
  assert.equal(deploymentReturn(history.replace('starter-web', 'other-app'), team, production, environment), undefined);
});
