import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { strFromU8, unzipSync } from 'fflate';
import { samplePlan } from '@platfolio/contracts';
import type { components } from '@platfolio/api-contract/product-types';
import type { AppDraft } from '../../contracts/src/app-draft.ts';
import { assembleAppHandover, handoverSource, type AppHandoverPackageInput } from '../src/handover-package.ts';

const compose = [
  '# This exact source belongs in the export.',
  'services:',
  '  api:',
  '    build: .',
  '    profiles: [development]',
  '    depends_on:',
  '      local-only: { condition: service_healthy }',
  '      optional-local: { condition: service_started, required: false }',
  '    environment:',
  '      API_TOKEN: ${API_TOKEN:?Supply securely}',
  '  local-only:',
  '    image: redis:7',
  '    profiles: [production]',
  '  optional-local:',
  '    image: redis:7',
  'volumes:',
  '  store: {}',
  '',
].join('\n');
const hash = (text: string | Uint8Array) => createHash('sha256').update(text).digest('hex');
const appId = '3f25ec6b-504e-4845-8fd2-51e675f35e25';
const capturedAt = '2026-11-20T12:30:00Z';
const validUntil = '2026-12-20T12:30:00Z';
const commit = 'c'.repeat(40);
const blockDigest = 'sha256:' + 'b'.repeat(64);

function setup() {
  const app: AppDraft = {
    id: appId, teamId: 'fixture-team', authorId: 'fixture-owner', operationId: appId, slug: 'source-app',
    displayName: 'Source app', kind: 'hosted_application', requestDigest: blockDigest, inputDigest: blockDigest,
    createdAt: capturedAt, compose: { filename: 'compose.override.yaml', text: compose, digest: 'sha256:' + hash(compose),
      repositorySource: { repository: 'platfolio-fixtures/compose-app', commit: 'd'.repeat(40), composePath: 'compose.override.yaml' } },
  };
  const recipe = samplePlan().environments[1]!;
  recipe.databases = [];
  recipe.buckets = [];
  recipe.volumes = [{ name: 'store', service: 'api', mountPath: '/data', existingVolumeId: 'fixture-volume' }];
  const [service] = recipe.services;
  assert.ok(service);
  service.secrets = [{ name: 'API_TOKEN', source: 'customer-held' }];
  service.env.push({ name: 'DATABASE_URL', literal: 'postgresql://user:test-fixture-password@localhost/app' });
  const pin: components['schemas']['Pin'] = { kind: 'source', sourceCommit: commit, composeDigest: app.compose!.digest,
    digest: blockDigest, images: [{ service: 'api', digest: service.digest }] };
  const input: AppHandoverPackageInput = {
    app, pin, source: handoverSource(app, pin), recipe, projectId: 'fixture-project', destination: 'team-rehearsal',
    now: Date.parse(capturedAt), domains: [{ id: 'domain-1', hostname: 'app.example.test', service: 'api',
      dns: 'verified', https: 'ready', endpoint: 'verified',
      records: [{ type: 'CNAME', name: 'app', fullName: 'app.example.test', zone: 'example.test', value: 'app.up.railway.app', status: 'verified' }] }],
    checkpoint: {
      teamId: app.teamId, appId, environment: 'staging', id: 'c2ead96b-9673-4c42-98ef-436fa0484fc5', actorId: app.authorId,
      requestKey: 'fixture-checkpoint', requestDigest: 'a'.repeat(64), deploymentId: appId, scopes: ['api.store'],
      createdAt: capturedAt, updatedAt: capturedAt, nextCheckAt: capturedAt, expiresAt: validUntil, state: 'succeeded',
      revision: 1, result: { projectId: 'fixture-project', environmentId: 'fixture-staging',
        data: { schema: 'fixture-v1', recordDigest: 'f'.repeat(64) }, volumes: [{ scope: 'api.store', serviceId: 'fixture-api',
          volumeId: 'fixture-volume', volumeInstanceId: 'fixture-volume-placement', mountPath: '/data',
          backup: { id: 'fixture-backup', createdAt: capturedAt, expiresAt: validUntil } }] },
    },
  };
  return { app, input, pin, service };
}

test('the package preserves exact Compose bytes and image pins, scoped backup and DNS evidence, and only safe settings', () => {
  const { input, service } = setup();
  const result = assembleAppHandover(input);
  assert.equal(result.filename, 'source-app-staging-handover.zip');
  assert.equal(result.digest, 'sha256:' + hash(result.archive));
  assert.deepEqual(assembleAppHandover(input).archive, result.archive);
  assert.equal(result.cutoff, new Date(capturedAt).toISOString());
  const files = unzipSync(result.archive);
  const read = (name: string) => strFromU8(files[name]!);
  assert.equal(read('compose.yaml'), compose);
  assert.match(read('compose.pinned.yaml'), /build: !reset null/);
  assert.match(read('compose.pinned.yaml'), /profiles: !reset \[\]/);
  assert.match(read('compose.pinned.yaml'), /local-only:\n    profiles: !override \[platfolio-outside-handover\]/);
  assert.match(read('compose.pinned.yaml'), /depends_on: !override \{\}/);
  assert.ok(read('compose.pinned.yaml').includes(service.image + '@' + service.digest));
  assert.equal(read('.env.example'), 'API_TOKEN=\n');
  assert.ok(read('hosting.json').includes('NODE_ENV'));
  assert.deepEqual(JSON.parse(read('hosting.json')).externalDependencies, [
    { service: 'api', dependency: 'local-only', condition: 'service_healthy', required: true },
    { service: 'api', dependency: 'optional-local', condition: 'service_started', required: false },
  ]);
  assert.doesNotMatch(Object.values(files).map((bytes) => strFromU8(bytes)).join('\n'), /test-fixture-password/);
  assert.equal(JSON.parse(read('dns.json'))[0].records[0].fullName, 'app.example.test');
  assert.equal(JSON.parse(read('backup.json')).backups[0].backupId, 'fixture-backup');
  for (const row of read('SHA256SUMS').trim().split('\n')) {
    const [digest, name] = row.split('  ');
    assert.equal(hash(files[name!]!), digest);
  }
});

test('the data cutoff follows the first capture instant across provider offsets', () => {
  const { input } = setup();
  const checkpoint = input.checkpoint!;
  const [first] = checkpoint.result!.volumes;
  assert.ok(first?.backup);
  input.now = Date.parse('2026-11-20T13:15:00Z');
  input.recipe.volumes!.push({ name: 'state', service: 'api', mountPath: '/state', existingVolumeId: 'fixture-state' });
  first.backup.createdAt = '2026-11-20T08:00:00-05:00';
  checkpoint.result!.volumes.push({ ...first, scope: 'api.state', mountPath: '/state', volumeId: 'fixture-state',
    volumeInstanceId: 'fixture-state-placement', backup: { id: 'fixture-state-backup', createdAt: '2026-11-20T14:30:00+02:00' } });
  const result = assembleAppHandover(input);
  assert.equal(result.cutoff, '2026-11-20T12:30:00.000Z');
  const files = unzipSync(result.archive);
  assert.deepEqual(JSON.parse(strFromU8(files['backup.json']!)).backups.map(({ capturedAt: instant }: { capturedAt: string }) => instant),
    ['2026-11-20T13:00:00.000Z', '2026-11-20T12:30:00.000Z']);
});

test('an expired or foreign backup, changed source bytes, and image or credential mismatches block export', () => {
  const { app, input, pin } = setup();
  assert.throws(() => assembleAppHandover({ ...input, now: Date.parse(validUntil) }), /backup that still covers/);
  assert.throws(() => assembleAppHandover({ ...input, projectId: 'different-project' }), /verified backup/);
  const { checkpoint: _checkpoint, ...withoutBackup } = input;
  assert.throws(() => assembleAppHandover(withoutBackup), /verified backup/);
  assert.throws(() => handoverSource({ ...app, compose: { ...app.compose!, text: compose + '# changed' } }, pin), /differs/);
  assert.throws(() => assembleAppHandover({ ...input, pin: { ...pin, images: [{ service: 'api', digest: blockDigest }] } }), /verified workload image/);
  assert.throws(() => assembleAppHandover({ ...input, deliveryImages: { api: 'registry.example.test/api:copy@' + blockDigest } }), /verified workload image/);
  const credential = compose.replace('${API_TOKEN:?Supply securely}', 'test-credential-fixture');
  assert.throws(() => assembleAppHandover({ ...input, source: { ...input.source, compose: credential } }), /Review the saved Compose/);
});
