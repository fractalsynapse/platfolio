import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deploymentSetupReturn } from '../src/server/deployment-setup-return.ts';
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

test('a prerequisite handoff returns to the exact guided deployment tab and review', () => {
  const path = environment + '/configuration';
  const review = '44a3ac0c-c846-4623-888b-1d75b05fa2b1';
  const href = path + '?setup=services&fromPlan=' + review;
  assert.deepEqual(deploymentSetupReturn(href, team), {
    href, pathname: path, step: 'services', label: 'Return to workspace services',
  });
  assert.equal(deploymentSetupReturn(path + '?setup=target', team)?.label, 'Return to app and target');
  for (const invalid of [
    href.replace('fixture-team', 'other-team'),
    href.replace('staging', 'preview'),
    path + '?setup=services&setup=target',
    href + '&next=https://example.test',
    path + '?setup=services&fromPlan=invalid',
    '/\\example.test' + href,
    href + '#unreviewed',
    'https://example.test' + href,
  ]) assert.equal(deploymentSetupReturn(invalid, team), undefined, invalid);
});
