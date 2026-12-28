import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { components } from '@platfolio/api-contract/product-types';
import { launchMilestones } from '@platfolio/ui/components/setup/launch-milestones.ts';

type Operation = components['schemas']['Operation'];
type Observation = components['schemas']['Observation'];
const operation: Operation = {
  id: 'launch', action: 'launch_private_workspace', state: 'applying',
  scope: { installationId: 'hub', teamId: 'team', environment: 'production' },
  blockers: [], evidence: [], createdAt: '2026-12-10T00:00:00Z',
  link: { rel: 'operation', href: 'https://example.com/dashboard/operations/launch' },
};
const report = (reference: string, result: NonNullable<Observation['result']>): Observation =>
  ({ source: 'provider', freshness: 'current', reference, result });
const statuses = (evidence: Observation[], state: Operation['state'] = 'applying') =>
  launchMilestones({ ...operation, state, evidence }, 'studio-sandbox', 'Internal Platfolio', 'Platfolio 0.10.0',
    state === 'applying').rows.map(({ status }) => status);

test('launch milestones distinguish project creation, submission, and endpoint verification', () => {
  const project = report('Verify the hosting project', 'verified');
  const accepted = report('Deploy production services', 'verified');
  assert.deepEqual(statuses([]), ['Verified', 'Applying', 'Waiting', 'Waiting']);
  assert.deepEqual(statuses([project]), ['Verified', 'Verified', 'Applying', 'Waiting']);
  assert.deepEqual(statuses([project, accepted]), ['Verified', 'Verified', 'Submitted', 'Verifying']);
  assert.deepEqual(statuses([project, accepted], 'succeeded'), ['Verified', 'Verified', 'Verified', 'Verified']);
});

test('an uncertain or interrupted launch does not treat the earlier submission as complete', () => {
  const project = report('Verify the hosting project', 'verified');
  const checking = report('Check the earlier deployment of production', 'pending');
  assert.deepEqual(statuses([project, checking]), ['Verified', 'Verified', 'Checking prior submission', 'Waiting']);
  assert.deepEqual(statuses([project, checking], 'uncertain'), ['Verified', 'Verified', 'Needs attention', 'Waiting']);
  assert.deepEqual(statuses([project, checking], 'failed'), ['Verified', 'Verified', 'Needs attention', 'Waiting']);
});
