import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { get } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { test } from 'node:test';
import { captureSpokeRecovery } from '../../../packages/workspaces/src/recovery-bundle.ts';
import { openRecoveryRunner } from '../src/recovery-runner/index.ts';

test('the independently bound browser approval authorizes exactly one reviewed restore', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'platfolio-recovery-browser-gateway-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const ownerKey = randomBytes(32);
  const workspace = 'recovery-workspace';
  const image = 'sha256:' + 'a'.repeat(64);
  const place = { project: 'original-fixture', uncovered: [],
    images: { database: image, identity: image, vault: image, registry: image } };
  const capture = (scope: string) => captureSpokeRecovery(directory, { ...place, workspace: scope },
    ownerKey, () => ({ stream: Readable.from(['private fixture data']), done: Promise.resolve() }), async () => {});
  const point = await capture(workspace);
  const outsider = await capture('another-workspace');
  const reviewed = 'sha256:' + 'b'.repeat(64);
  let currentDigest = reviewed;
  let applies = 0;
  let complete: () => void = () => undefined;
  const transfer = new Promise<void>((resolve) => { complete = resolve; });
  const runner = await openRecoveryRunner({ directory, workspace, project: 'restored-fixture', ownerKey,
    handoff: { pointId: point.id, digest: reviewed }, selection: {
    async review(path, key) {
      assert.equal(path, join(directory, point.id));
      assert.deepEqual(key, ownerKey);
      return { point, digest: currentDigest };
    },
    async apply(path, key, approval) {
      assert.equal(path, join(directory, point.id));
      assert.deepEqual(key, ownerKey);
      assert.equal(approval, reviewed);
      applies++;
      await transfer;
      return point;
    },
  } });
  t.after(async () => { complete(); await runner.close(); });
  const url = (path: string) => runner.origin + path;
  const fetchWithoutRedirect = (path: string, init?: RequestInit) => fetch(url(path), { ...init, redirect: 'manual' });
  let cookie = '';
  const post = (path: string, body: Record<string, string>, origin = runner.origin) => fetchWithoutRedirect(path, {
    method: 'POST', headers: { Origin: origin, Cookie: cookie }, body: new URLSearchParams(body),
  });
  const access = { code: runner.accessCode };
  assert.equal((await fetchWithoutRedirect('/points/' + point.id)).status, 303);
  assert.equal((await fetchWithoutRedirect('/')).headers.get('referrer-policy'), 'same-origin');
  const unexpectedHost = await new Promise<number | undefined>((resolve, reject) => {
    get(url('/'), { headers: { Host: 'unapproved.example.test' } }, (response) => {
      response.resume(); resolve(response.statusCode);
    }).once('error', reject);
  });
  assert.equal(unexpectedHost, 421);
  assert.equal((await post('/owner', access, 'http://localhost:1281')).status, 403);
  const login = await post('/owner', access);
  assert.equal(login.status, 303);
  assert.equal(login.headers.get('location'), '/points/' + point.id);
  const setCookie = login.headers.get('set-cookie')!;
  assert.match(setCookie, /HttpOnly/i);
  assert.match(setCookie, /SameSite=Strict/i);
  cookie = setCookie.split(';')[0]!;
  assert.equal((await post('/owner', access)).status, 403);
  const listing = await fetchWithoutRedirect('/points', { headers: { Cookie: cookie } });
  const html = await listing.text();
  assert.match(html, new RegExp(point.id));
  assert.ok(!html.includes(outsider.id) && !html.includes('private fixture data') && !html.includes(runner.accessCode));
  assert.equal((await post('/review', { point: outsider.id })).status, 404);
  const request = { point: point.id, digest: reviewed, confirm: 'yes' };
  assert.equal((await post('/apply', request)).status, 409);
  currentDigest = 'sha256:' + 'c'.repeat(64);
  assert.equal((await post('/review', { point: point.id })).status, 409);
  assert.equal(applies, 0);
  currentDigest = reviewed;
  assert.equal((await post('/review', { point: point.id })).status, 200);
  assert.equal((await post('/apply', { ...request, confirm: 'no' })).status, 409);
  assert.equal((await post('/apply', { ...request, digest: 'changed' })).status, 409);
  assert.equal(applies, 0);
  assert.equal((await post('/apply', request)).status, 303);
  const progress = await fetchWithoutRedirect('/result', { headers: { Cookie: cookie } });
  assert.equal(progress.status, 202);
  assert.match(await progress.text(), /Restore in progress/);
  assert.equal((await post('/apply', request)).status, 303);
  assert.equal(applies, 1);
  complete();
  assert.match(await (await fetchWithoutRedirect('/result', { headers: { Cookie: cookie } })).text(), /Workspace storage restored/);
});
