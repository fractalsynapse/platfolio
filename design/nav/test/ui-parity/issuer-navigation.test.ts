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
      ['required','kc-passwd-update-form','/dashboard/setup'],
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
    assert.equal(requests.length,8);
  } finally {
    broker.stop();
    renderer.closeAllConnections();
    renderer.close();
  }
});

test('consent uses local assets and accepts only the exact anonymous allow or cancel decision',async()=>{
  const received:string[]=[];
  const preview=createServer((req,res)=>{
    received.push(req.method+' '+req.url);
    res.end('local');
  });
  const origin=await listen(preview);
  const broker=await issuerNavigation(origin,async()=>{throw Error('Unexpected platform request')},origin+'/preview/session');
  const url=broker.origin+'/identity/provider';
  const post=(body:string,from=broker.origin)=>fetch(url,{method:'POST',headers:{
    origin:from,'content-type':'application/x-www-form-urlencoded',
  },body,redirect:'manual'});
  try {
    assert.equal(await (await fetch(url)).text(),'local');
    assert.equal(await (await fetch(broker.origin+'/_astro/consent.js')).text(),'local');
    assert.equal((await post('allow=yes',origin)).status,403);
    assert.equal((await post('allow=bad')).status,400);
    assert.equal((await post('allow=yes&more=test')).status,403);
    for(const [body,path] of [['allow=yes','/identity/action-result?step=linked'],['','/sign-in?step=retry']] as const){
      const response=await post(body);
      assert.equal(response.status,303);
      assert.equal(response.headers.get('location'),path);
    }
    assert.deepEqual(received,['GET /preview/session/identity/provider','GET /_astro/consent.js']);
  } finally {
    broker.stop();
    preview.closeAllConnections();
    preview.close();
  }
});

test('the synthetic owner session is restricted to the local setup document',async()=>{
  const requests:string[]=[];
  const site=createServer((req,res)=>{
    requests.push(req.url+' '+(req.headers.cookie??''));
    res.end('fixture');
  });
  const origin=await listen(site);
  const broker=await issuerNavigation(origin,async()=>{throw Error('unexpected public page')},undefined,
    {origin,handle:'sample'});
  try{
    for(const path of ['/dashboard/setup','/_astro/local.js','/resources/example']){
      assert.equal((await fetch(broker.origin+path)).status,200);
    }
    assert.equal((await fetch(broker.origin+'/dashboard/setup?next=foo')).status,404);
    assert.equal((await fetch(broker.origin+'/dashboard')).status,404);
    assert.deepEqual(requests,['/dashboard/setup platfolio-session=sample','/_astro/local.js ','/resources/example ']);
  }finally{
    broker.stop();
    site.closeAllConnections();
    site.close();
  }
});

test('private issuer return uses only the signed-in local dashboard and keeps recovery private',async()=>{
  const requests:string[]=[];
  const site=createServer((req,res)=>{
    requests.push(req.url+' '+(req.headers.cookie??''));
    res.end('fixture');
  });
  const origin=await listen(site);
  const broker=await issuerNavigation(origin,async()=>{throw Error('unexpected public page')},undefined,
    {origin,handle:'local'},true);
  try {
    const login=await fetch(broker.origin+'/sign-in',{redirect:'manual'});
    assert.equal(login.status,303);
    assert.equal(login.headers.get('location'),'/sign-in?step=private');
    for(const path of ['/dashboard/setup','/dashboard/account']) assert.equal((await fetch(broker.origin+path)).status,404);
    for(const path of ['/dashboard','/_astro/app.js']) assert.equal((await fetch(broker.origin+path)).status,200);
    assert.deepEqual(requests,['/dashboard platfolio-session=local','/_astro/app.js ']);
  } finally {
    broker.stop();
    site.closeAllConnections();
    site.close();
  }
});

test('installation notices require the matching issuer challenge and stay local', async () => {
  const mock = createServer((_req, res) => {
    res.setHeader('content-type', 'text/html');
    res.end('<body>Login</body>');
  });
  const origin = await listen(mock);
  const broker = await issuerNavigation(origin, async () => { throw Error('unexpected gateway'); });
  const mail = broker.origin + '/fixtures/issuer-mail/';
  try {
    assert.equal((await fetch(mail + 'linked-hub')).status, 409);
    await fetch(broker.origin + '/realms/platfolio/design/login');
    assert.equal((await fetch(mail + 'linked-hub')).status, 409);
    assert.equal((await fetch(mail + 'unknown')).status, 404);
    assert.match(await (await fetch(mail + 'hub-github')).text(), /href="\/sign-in\?step=github"/);
    await fetch(broker.origin + '/realms/platfolio/design/private');
    assert.equal((await fetch(mail + 'owner-bootstrap')).status, 409);
    const hub = await (await fetch(mail + 'linked-hub')).text();
    const query = new URLSearchParams({step:'hub',platfolio_hub_sign_in:'1',state:'x'.repeat(43),redirect_uri:broker.origin+'/callback'});
    assert.ok(hub.includes('href="/sign-in?'+query+'"'));
  } finally {
    broker.stop();
    mock.close();
  }
});
