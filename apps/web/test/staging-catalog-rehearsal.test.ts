import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runStagingCatalogRehearsal, stagingCatalogRehearsalTarget } from '../src/server/staging-catalog-rehearsal.ts';

const submission = {
  id: 'review', package: '@platfolio/example', version: '1.0.0', status: 'admitted' as const,
  bundleDigest: 'sha256:' + 'a'.repeat(64), submittedAt: '2026-12-24T00:00:00Z', proofStatus: 'verified' as const,
  candidate: {
    receiptId: 'catalog-example-1000-1', channel: 'staging_candidate' as const, installationId: 'installation',
    teamId: 'reviewed-team', commit: 'a'.repeat(40), buildRunId: '1000', buildAttempt: 1,
    validationRunId: '1000', validationAttempt: 1, manifestDigest: 'sha256:' + 'a'.repeat(64), tarballDigest: 'sha256:' + 'a'.repeat(64),
  },
};
const base = '/api/v2/staging/marketplace/catalogs/example/teams/reviewed-team/';
const signal = new AbortController().signal;

function form(operation: string, method = 'POST', body = '{"source":"test"}') {
  const input = new FormData();
  input.set('operation', operation);
  input.set('method', method);
  input.set('payload', body);
  input.set('requestKey', 'test-request');
  input.set('teamId', 'unreviewed-team');
  return input;
}

test('rehearsal targets only an admitted staging catalog and its reviewed team', () => {
  assert.equal(stagingCatalogRehearsalTarget(true, submission), base);
  assert.equal(stagingCatalogRehearsalTarget(false, submission), undefined);
  assert.equal(stagingCatalogRehearsalTarget(true, { ...submission, status: 'withdrawn' }), undefined);
  assert.equal(stagingCatalogRehearsalTarget(true, { ...submission, candidate: { ...submission.candidate, receiptId: 'server-1000' } }), undefined);
  assert.equal(stagingCatalogRehearsalTarget(true, { ...submission, package: '@platfolio/other' }), undefined);
  assert.equal(stagingCatalogRehearsalTarget(true, { ...submission, candidate: { ...submission.candidate, teamId: '..' } }), undefined);
});

test('rehearsal forwards the operator session to the staged team and downloads JSON without caching', async t => {
  const previous = process.env.PLATFOLIO_INTERNAL_API_ORIGIN;
  process.env.PLATFOLIO_INTERNAL_API_ORIGIN = 'https://staging-api.example.invalid';
  t.after(() => {
    if (previous === undefined) delete process.env.PLATFOLIO_INTERNAL_API_ORIGIN;
    else process.env.PLATFOLIO_INTERNAL_API_ORIGIN = previous;
  });
  const request: typeof fetch = async (input, options) => {
    assert.equal(String(input), 'https://staging-api.example.invalid' + base + 'grants');
    assert.deepEqual(options?.headers, { Authorization: 'Bearer operator-access', 'Idempotency-Key': 'test-request',
      'Content-Type': 'application/json' });
    assert.equal(options?.redirect, 'error');
    assert.equal(options?.body, '{"source":"test"}');
    return Response.json({ id: 'grant' }, { status: 201 });
  };
  const result = await runStagingCatalogRehearsal(base, form('grants'), 'operator-access', signal, request);
  assert.equal(result?.status, 201);
  assert.equal(result?.headers.get('Cache-Control'), 'private, no-store');
  assert.match(result?.headers.get('Content-Disposition') ?? '', /^attachment;/);
  assert.deepEqual(await result?.json(), { id: 'grant' });
});

test('rehearsal rejects escaping the approved team path and unexpected content before calling the API', async () => {
  const request: typeof fetch = async () => assert.fail('The API must not be called');
  for (const operation of ['../grants', 'grants/../outside', 'grants/%2e%2e', 'grants?a=b', '/grants',
    'https://staging-api.example.invalid/grants', 'grants/..\\outside']) {
    assert.equal(await runStagingCatalogRehearsal(base, form(operation), 'access', signal, request), undefined);
  }
  assert.equal(await runStagingCatalogRehearsal(base, form('grants', 'GET'), 'access', signal, request), undefined);
  assert.equal(await runStagingCatalogRehearsal(base, form('grants/42', 'DELETE'), 'access', signal, request), undefined);
  assert.equal(await runStagingCatalogRehearsal(base, form('grants', 'POST', '[]'), 'access', signal, request), undefined);
});
