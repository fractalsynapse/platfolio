import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { listen } from '../server.ts';
import { issuerNavigation } from './issuer-navigation.ts';

test('issuer links resolve by the requested action and never forward credentials', async () => {
  const received: string[] = [];
  const mock = createServer((req, res) => {
    received.push(req.url!);
    res.end(req.url);
  });
  const origin = await listen(mock);
  const broker = await issuerNavigation(origin, async () => {
    throw Error('Unexpected application request');
  });
  try {
    for (const [action, path, form] of [
      ['registration', '/identity/register?step=register', 'register'],
      ['reset-credentials', '/identity/forgot-password?step=recovery', 'recovery'],
      ['restart', '/sign-in?step=resume', 'resume'],
    ] as const) {
      const response = await fetch(
        broker.origin + '/realms/platfolio/login-actions/' + action + '?tab_id=example',
      );
      assert.equal(response.url, broker.origin + path);
      assert.equal(await response.text(), '/realms/platfolio/design/' + form);
    }
    assert.equal(
      (await fetch(broker.origin + '/sign-in', { method: 'POST', body: 'synthetic' })).status,
      405,
    );
    assert.equal((await fetch(broker.origin + '/identity/register?step=recovery')).status, 404);
    assert.equal(received.length, 3);
  } finally {
    broker.stop();
    mock.closeAllConnections();
    mock.close();
  }
});
