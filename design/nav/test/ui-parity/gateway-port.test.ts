import assert from 'node:assert/strict';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {start} from '../server.ts';

test('parallel gateways bind once and advertise only their own origin and fixture API', async t=>{
  const dir=await mkdtemp(join(tmpdir(),'platfolio-gateways-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const entry=join(dir,'gateway.mjs');
  await writeFile(entry,`
    import {createServer} from 'node:http';
    import assert from 'node:assert/strict';
    const env=process.env;
    // A nonzero port would reintroduce the probe/close/bind race.
    assert.equal(env.PORT,'0');
    let probes=0;
    createServer((req,res)=>{
      if (req.url==='/ready') probes++;
      res.end(JSON.stringify({pid:process.pid,probes,origin:env.PLATFOLIO_SITE_ORIGIN,
        issuer:env.PLATFOLIO_IDENTITY_ISSUER,api:env.PLATFOLIO_INTERNAL_API_ORIGIN}));
    }).listen(Number(env.PORT),env.HOST);
  `);
  const gateways=await Promise.all(Array.from({length:6},async(_,i)=>{
    const api='http://127.0.0.1:'+(20000+i);
    const server=await start(entry,api,'/ready','spoke',false,i%2===0);
    t.after(()=>{server.stop()});
    const {origin}=server;
    const response=await fetch(origin+'/identity');
    const result=await response.json();
    assert.deepEqual(result,{pid:result.pid,probes:1,origin,api,issuer:(i%2===0?origin:api)+'/realms/platfolio'});
    return {origin,pid:result.pid};
  }));
  assert.equal(new Set(gateways.map(g=>g.origin)).size,6);
  assert.equal(new Set(gateways.map(g=>g.pid)).size,6);
});

test('a child exiting before bind cannot pass a readiness check',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'platfolio-gateway-exit-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const entry=join(dir,'failed.mjs');
  await writeFile(entry,'process.exit(17);');
  await assert.rejects(start(entry,undefined,'/ready'),/Gateway exited before listening: 17/);
});
