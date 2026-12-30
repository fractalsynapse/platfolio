import { observationTime } from './ui-parity/instant.ts';
import { strict as assert } from 'node:assert';
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { createServer, type Server } from 'node:http';
import { expect } from '@playwright/test';

const host = '127.0.0.1';
// A stopped comparison must not leave isolated gateways listening on loopback.
const running = new Set<ChildProcess>();
process.once('exit', () => { for (const child of running) child.kill(); });
export async function listen(server: Server) {
  server.listen(0,host);
  await once(server,'listening');
  const address = server.address();
  assert.ok(address && typeof address==='object');
  return 'http://' + host + ':' + address.port;
}

export async function start(entry: string, api: string | undefined, ready: string, profile: 'spoke'|'hub' = 'spoke', marketplace = false, localIssuer = false, clock = observationTime, reviewTest = false) {
  const probe = createServer();
  const origin = await listen(probe);
  await new Promise<void>(resolve=>probe.close(()=>resolve()));
  const args = [entry,...(reviewTest?['--isolated-review-test']:[])];
  // Align server-rendered defaults with the fixture browser. Only Date is
  // fixed in the disposable child. Network timeouts and timers remain real.
  {
    assert.ok(Number.isSafeInteger(clock));
    const module = "import {mock} from 'node:test';mock.timers.enable({apis:['Date'],now:"+clock+"});";
    args.unshift('--import','data:text/javascript,'+encodeURIComponent(module));
  }
  const child = spawn(process.execPath,args,{stdio:'inherit',env:{
    NODE_ENV:'production',
    ...(localIssuer && profile==='spoke' && {PLATFOLIO_SERVER_OWNER_SETUP:JSON.stringify({hubSite:'https://hub.example'})}), HOST:host, PORT:new URL(origin).port,
    ...(api && {PLATFOLIO_DEPLOY_PROFILE:profile, PLATFOLIO_INTEGRATION_MARKETPLACE:marketplace?'on':'off', PLATFOLIO_SITE_ORIGIN:origin,
    PLATFOLIO_WEB_SESSION_KEY:'e'.repeat(64), PLATFOLIO_INTERNAL_API_ORIGIN:api,
    PLATFOLIO_INTERNAL_IDENTITY_ORIGIN:api, PLATFOLIO_IDENTITY_ISSUER:(localIssuer?origin:api)+'/realms/platfolio'}),
  }});
  running.add(child);
  child.once('exit', () => running.delete(child));
  try {
    await expect.poll(async()=> (await fetch(origin+ready).catch(()=>null))?.status,{timeout:15000}).toBe(200);
    return {origin,stop:()=>child.kill()};
  } catch (error) {
    child.kill();
    throw error;
  }
}
