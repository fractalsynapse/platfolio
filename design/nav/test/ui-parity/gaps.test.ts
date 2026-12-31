import test from 'node:test';
import assert from 'node:assert/strict';
import { referenceSiblings, matchActions, missingChanges, gaps, bridges, entryQueue, leads } from './gaps.ts';

test('identify required incoming transitions even for cycles with no isolated screens', () => {
  const edges:Record<string,string[]> = {
    entry:['outside','ready'], outside:['a'], ready:['entry'],
    a:['b','done'], b:['a'], blocked:['done'], done:['done','ready'],
  };
  const members = ['entry','ready','done','a','b','blocked'];
  const report = () => gaps('entry',members,id => edges[id]!);
  assert.deepEqual(report(), {missing:['done','a','b','blocked'], roots:[['a','b'],['blocked']]});
  edges.ready!.push('b');
  assert.deepEqual(report(), {missing:['blocked'], roots:[['blocked']]});
  edges.b!.push('blocked');
  assert.deepEqual(report(), {missing:[], roots:[]});
});

test('propose shortest external bridges without accepting them as workflow paths',()=>{
  const links:Record<string,string[]>={start:['long','next'],long:['relay'],relay:['b'],
    next:['short'],short:['a'],a:['b'],b:['a'],broken:[]};
  const edges=(id:string)=>links[id]!;
  const members=['start','next','a','b','broken'];
  assert.deepEqual(bridges('start',members,edges),[['next','short','a']]);
  assert.deepEqual(gaps('start',members,edges).missing,['a','b','broken']);
});

test('branch suggestions require one enabled link in the same region of both gateways',async()=>{
  const {pairedLinks}=await import('./gaps.ts');
  const link={name:'Invitations',region:'header',role:'link',menu:'Account',disabled:false,targets:['pending','empty']};
  assert.deepEqual(pairedLinks([link],[link],'empty'),[link]);
  for(const other of [[link,link],[{...link,disabled:true}],[{...link,menu:'Team'}],
      [{...link,targets:['pending']}],[{...link,region:'sidebar'}],[]]) {
    assert.deepEqual(pairedLinks([link],other,'pending'),[]);
    assert.deepEqual(pairedLinks(other,[link],'pending'),[]);
  }
});

test('diagnostic paths prefer proven detours and never turn a shared URL into an accepted edge',()=>{
  const candidate={name:'Marketplace',region:'sidebar',states:3};
  const paths=leads(['start'],id=>id==='start'?[{target:'other'},{target:'possible',candidate}]:
    id==='other'?[{target:'possible'},{target:'start'}]:id==='possible'?[{target:'end',candidate}]:[]);
  assert.deepEqual(paths.get('end'),{start:'start',pending:1,steps:[
    {target:'other'},{target:'possible'},{target:'end',candidate},
  ]});
  assert.equal(paths.get('start')?.steps.length,0);
  assert.equal(paths.has('blocked'),false);
});

test('separate regressions from new disconnected members without losing either gap',()=>{
  assert.deepEqual(missingChanges(['root','old','blocked'],['blocked'],['old','blocked','new']),{
    lost:['old'],addedUnreachable:['new'],
  });
});

test('focused graph evidence is consumed once and cannot cover a changed action',()=>{
  const a={label:'Open',destination:'form'};
  const b={label:'Save',destination:'receipt'};
  const old={label:'Save',destination:'form'};
  const read={action:a};
  assert.deepEqual(matchActions([b,a,a],[read,{action:old}]),{
    rows:[undefined,read,undefined],stale:1,
  });
});

test('group only identical missing cycles and intersect their proven workflow sources',()=>{
  assert.deepEqual(entryQueue([
    {workflow:'1',reachable:['hub','team'],roots:[['a','b'],['c']]},
    {workflow:'2',reachable:['team','profile'],roots:[['b','a'],['c','d']]},
    {workflow:'3',reachable:['anonymous'],roots:[['c']]},
  ]),[
    {targets:['a','b'],workflows:['1','2'],sources:['team']},
    {targets:['c'],workflows:['1','3'],sources:[]},
    {targets:['c','d'],workflows:['2'],sources:['team','profile']},
  ]);
});

test('entry diagnostics distinguish missing references and exact same-address matches',()=>{
  const screens={a:{scenario:'one',url:'/x'},b:{scenario:'two',url:'/x'},c:{scenario:'three',url:'/y'},d:{scenario:'four'}};
  const cells=Object.fromEntries(['a','b','c'].map(key=>[key+'/1440/light',{semantics:'same'}]));
  const rows=referenceSiblings(screens,cells,['a','a','c','d']);
  assert.deepEqual(rows.map(r=>r.status),['ambiguous','distinct','no-address']);
  assert.deepEqual(rows[0]!.matches,['a','b']);
  delete cells['b/1440/light'];
  assert.equal(referenceSiblings(screens,cells,['a'])[0]!.status,'incomplete');
  assert.throws(()=>referenceSiblings(screens,cells,['old']));
});
