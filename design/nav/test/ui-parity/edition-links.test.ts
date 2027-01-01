import assert from 'node:assert/strict';
import test from 'node:test';
import {accepted} from './readiness.ts';
import {catalog,editionLinks} from '../../../viewer/catalog/index.ts';

test('a shared Field Notes fingerprint cannot substitute for the correct listing and coverage visits',()=>{
  for (const step of ['manage','coverage','pins','published'] as const) {
    const entry=editionLinks[step];
    const action=catalog.screens[entry.source]!.actions!.find(a=>a.editionLink===step)!;
    const side={status:'reached',path:catalog.screens[entry.target]!.url!,requests:[200],methods:['GET'],link:entry.name};
    const destinationAudit={matches:[...entry.matches],hashes:['after','after'],beforeHashes:['before','before'],
      theme:['light','light'],width:[1440,1440]};
    const result={web:side,design:side,passed:true,differences:0,visited:[entry.source,entry.name],destinationAudit};
    const listing=['GET getPublishingListing 200  ','GET listPublishingReleases 200  limit'];
    const reads=step==='manage'?['GET listPublishingListings 200  limit',...listing]:[...listing,...listing];
    const edge={action,errors:[],contracts:{web:reads,design:reads},result};
    assert.ok(accepted(edge));
    assert.ok(!accepted({...edge,result:{...result,visited:[entry.target,entry.name]}}));
    assert.ok(!accepted({...edge,result:{...result,destinationAudit:{...destinationAudit,matches:[entry.target]}}}));
    for(const lane of ['web','design']){
      assert.ok(!accepted({...edge,result:{...result,[lane]:{...side,link:'Publishing'}}}));
      assert.ok(!accepted({...edge,contracts:{...edge.contracts,[lane]:reads.slice(1)}}));
    }
  }
});
