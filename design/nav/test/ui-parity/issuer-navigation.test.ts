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
      ['restart', '/sign-in', 'login'],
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

test('issuer form simulations are bound to the rendered step and never accept a submission', async () => {
  const requests:string[]=[];
  const renderer=createServer((req,res)=>{
    requests.push(req.url!);
    res.writeHead(200,{'content-type':'text/html'}).end('<body></body>');
  });
  const broker=await issuerNavigation(await listen(renderer),async()=>{throw Error('Unexpected application request')});
  try {
    for (const [step,form,continuation] of [
      ['register','kc-register-form','/identity/verify-email?step=verify'],
      ['update','kc-passwd-update-form','/identity/action-result?step=updated'],
      ['recovery','kc-reset-password-form','/identity/action-result?step=sent'],
      ['first','kc-form-login','/identity/update-password?step=required'],
      ['resume','kc-form-login','/marketplace/starter-web/releases/0.1.0'],
      ['invalid','kc-form-login','/marketplace/starter-web/releases/0.1.0'],
    ] as const) {
      const html=await (await fetch(broker.origin+'/realms/platfolio/design/'+step)).text();
      assert.ok(html.includes('form.id === "'+form+'"'));
      assert.ok(html.includes('location.assign("'+continuation+'")'));
    }
    assert.equal(await (await fetch(broker.origin+'/sign-in')).text(),'<body></body>');
    assert.equal((await fetch(broker.origin+'/identity/continue',{method:'POST',body:'synthetic'})).status,405);
    assert.equal(requests.length,7);
  } finally {
    broker.stop();
    renderer.closeAllConnections();
    renderer.close();
  }
});
