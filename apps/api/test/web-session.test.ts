import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { opaqueCredential, runnerAttachmentHeader, webSessionAuthorization } from '@platfolio/web-session/protocol';
import { webSessionGateway } from '../src/web-session.ts';

test('the internal session service refuses public callers before opening its store', async () => {
  const key = randomBytes(32).toString('hex');
  const gateway = webSessionGateway({ PLATFOLIO_DB_URL: 'postgres://127.0.0.1:1/unused', PLATFOLIO_WEB_SESSION_KEY: key }, false)!;
  const headers = { 'content-type': 'application/json', authorization: webSessionAuthorization(key) };
  const body = JSON.stringify({ action: 'active', handle: opaqueCredential() });
  try {
    for (const attempted of [{}, { authorization: 'Bearer ' + opaqueCredential() },
      { ...headers, origin: 'https://site.example.test' }, { ...headers, cookie: 'platfolio-session=' + opaqueCredential() }]) {
      const response = await gateway.app.request('/', { method: 'POST', headers: attempted, body });
      assert.equal(response.status, 404);
      assert.equal(response.headers.get('cache-control'), 'no-store');
      assert.equal(await response.text(), '');
    }
    assert.equal((await gateway.app.request('/', { method: 'POST', headers, body: '{"action":"active","handle":"invalid"}' })).status, 400);
    assert.equal((await gateway.app.request('/', { method: 'POST', headers, body: ' '.repeat(49 * 1024) })).status, 413);
    const attachmentHeaders = { ...headers, [runnerAttachmentHeader]: '1' };
    assert.equal((await gateway.app.request('/', { method: 'POST', headers: attachmentHeaders, body })).status, 400);
    assert.equal((await gateway.app.request('/', { method: 'POST', headers: { [runnerAttachmentHeader]: '1' }, body })).status, 404);
    assert.equal((await gateway.app.request('/', { method: 'POST', headers: attachmentHeaders, body: ' '.repeat(257 * 1024) })).status, 413);
  } finally {
    await gateway.close();
  }
});
