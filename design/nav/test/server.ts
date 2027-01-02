import { observationTime } from './ui-parity/instant.ts';
import { strict as assert } from 'node:assert';
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { type Server } from 'node:http';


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
  const args = ['--import',new URL('./gateway-port.mjs',import.meta.url).href,entry,...(reviewTest?['--isolated-review-test']:[])];
  // Align server-rendered defaults with the fixture browser. Only Date is
  // fixed in the disposable child. Network timeouts and timers remain real.
  {
    assert.ok(Number.isSafeInteger(clock));
    const module = "import {mock} from 'node:test';mock.timers.enable({apis:['Date'],now:"+clock+"});";
    args.unshift('--import','data:text/javascript,'+encodeURIComponent(module));
  }
  const child = spawn(process.execPath,args,{stdio:['ignore','inherit','inherit','ipc'],env:{
    NODE_ENV:'production',
    ...(localIssuer && profile==='spoke' && {PLATFOLIO_SERVER_OWNER_SETUP:JSON.stringify({hubSite:'https://hub.example'})}), HOST:host, PORT:'0',
    ...(api && {PLATFOLIO_DEPLOY_PROFILE:profile, PLATFOLIO_INTEGRATION_MARKETPLACE:marketplace?'on':'off',
    PLATFOLIO_WEB_SESSION_KEY:'e'.repeat(64), PLATFOLIO_INTERNAL_API_ORIGIN:api,
    PLATFOLIO_INTERNAL_IDENTITY_ORIGIN:api, ...(!localIssuer && {PLATFOLIO_IDENTITY_ISSUER:api+'/realms/platfolio'})}),
  }});
  running.add(child);
  child.once('exit', () => running.delete(child));
  try {
    const deadline=AbortSignal.timeout(15000);
    const port=await new Promise<number>((resolve,reject)=>{
      child.once('error',reject);
      child.once('exit',(code,signal)=>reject(Error('Gateway exited before listening: '+(signal??code))));
      deadline.addEventListener('abort',()=>reject(deadline.reason),{once:true});
      child.once('message',message=>{
        const bound=message as {pid?:number;port?:number};
        if (bound?.pid!==child.pid || !bound?.port || !Number.isInteger(bound.port) || bound.port<1 || bound.port>65535)
          return reject(Error('Unexpected gateway identity or port'));
        resolve(bound.port);
      });
    });
    const origin='http://'+host+':'+port;
    const response=await fetch(origin+ready,{signal:deadline,redirect:'manual'});
    await response.body?.cancel();
    assert.equal(response.status,200,entry+' readiness');
    assert.equal(child.exitCode,null);
    assert.equal(child.signalCode,null);
    return {origin,stop:()=>child.kill()};
  } catch (error) {
    child.kill();
    throw error;
  }
}
