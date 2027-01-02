import assert from 'node:assert/strict';
import test from 'node:test';
import {accepted} from './readiness.ts';
import {catalog,uploadTargets} from '../../../viewer/catalog/index.ts';

test('Compose upload aliases require the right file contents on both gateways',()=>{
  const source='dashboard-teams-product-engineering-apps-new-compose-bc64150e';
  for(const choice of ['defaults','empty'] as const){
    const action=catalog.screens[source]!.actions!.find(a=>a.uploadChoice===choice)!;
    const files=[['hosting.yaml','application/yaml','services: {}\n']];
    const side={status:'reached',path:catalog.screens[action.destination]!.url!,requests:[200],methods:['GET'],files:choice==='defaults'?files:[]};
    const destinationAudit={matches:Object.values(uploadTargets),hashes:['after','after'],beforeHashes:['before','before'],theme:['light','light'],width:[1440,1440]};
    const result={web:side,design:side,passed:true,differences:0,visited:[source,choice],destinationAudit};
    const edge={action,errors:[],contracts:{web:[],design:[]},result};
    assert.ok(accepted(edge));
    assert.ok(!accepted({...edge,result:{...result,destinationAudit:{...destinationAudit,matches:[]}}}));
    for(const lane of ['web','design']){
      for(const wrong of [undefined,choice==='defaults'?[]:files,[['hosting.yaml','application/yaml','']]]){
        assert.ok(!accepted({...edge,result:{...result,[lane]:{...side,files:wrong}}}));
      }
    }
  }
});
