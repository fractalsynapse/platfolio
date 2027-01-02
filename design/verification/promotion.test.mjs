import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {contract,history,atomic,authorized,approve} from '../viewer/server/promotion.ts';
import {hash} from '../viewer/server/changes.ts';
const c=contract('.');
function isolated(t){
  const dir=mkdtempSync(join(tmpdir(),'shared-reference-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  return dir;
}
test('every changed cell requires all its own variants',()=>{
  const approved=new Set([...c.requirements.values()].flat());
  assert.equal(authorized(c.requirements,approved).length,6606);
  const first=c.data.groups[0].representatives[0];
  approved.delete(c.data.groups[0].id+'/'+first.variant);
  const cells=authorized(c.requirements,approved);
  assert.equal(cells.length,6606-first.count);
  assert(!cells.includes(first.key));
  assert.deepEqual(authorized(c.requirements,new Set()),[]);
});
test('an interrupted update keeps the last complete history',t=>{
  const file=join(isolated(t),'decisions.json');
  atomic(file,[]);
  assert.throws(()=>atomic(file,[{}],()=>{throw Error('interruption')}),/interruption/);
  assert.deepEqual(JSON.parse(readFileSync(file)),[]);
});
test('agent, stale and altered decisions fail closed in an isolated store',t=>{
  const dir=isolated(t),version=history(c,dir).version;
  const group=c.data.groups[0],selected=[group.representatives[0].variant];
  const command={reviewer:'Adrian',version,confirmed:true,group:group.id,selected,inspected:selected};
  assert.throws(()=>approve('.',command,undefined,dir),/Git reviewer/);
  assert.throws(()=>approve('.',{...command,version:hash('other')},'Adrian',dir),/Stale/);
  const excluded=group.representatives.slice(1).map(r=>r.variant);
  const affected=hash(c.inventory.members[group.id].filter(m=>selected.includes(m.variant))
    .map(m=>[m,c.inventory.matrix[m.key],c.inventory.profiles[m.key]]));
  const event={...command,time:new Date(0).toISOString(),excluded,affected,provenance:{seal:c.seal,
    signature:hash('source'),environment:hash('test'),behavior:hash('behavior'),report:hash('report'),revision:c.data.candidate}};
  const put=e=>atomic(join(dir,'decisions.json'),[e]);
  put(event);
  assert.equal(history(c,dir).approved.size,1);
  assert.equal(history(c,dir).promoted.length,0);
  for(const patch of [{affected:hash('tampered')},{excluded:[]},{reviewer:'agent'},{inspected:[]},{confirmed:false}]){
    put({...event,...patch});
    assert.throws(()=>history(c,dir));
  }
  put(event);
  assert.throws(()=>history({...c,seal:hash('different')},dir),/Stale/);
});
