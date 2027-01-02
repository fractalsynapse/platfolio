import {containment} from "./containment.mjs";
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
import {isDeepStrictEqual} from 'node:util';
import assert from 'node:assert/strict';
import {catalog} from '../viewer/catalog/index.ts';
import {hash} from '../nav/test/ui-parity/layers.ts';
import {loadCell} from './layers.ts';
import {pixelDelta,nodesChanged,classify,seal,textShift} from './difference.mjs';
import {componentCell} from '../nav/test/ui-parity/components.ts';

const root='test-results/288/evidence';
const json=file=>JSON.parse(readFileSync(root+'/'+file+'.json'));
const first=process.argv.includes('--first');
const stages=first?['green','copyright','teams','workspaces','invitations','join','six']:['six','zone','width','divider','ten'];
const candidates=Object.fromEntries(['green','six','ten'].map(k=>[k,json(k+'/candidate')]));
const runs=Object.fromEntries(stages.map(k=>[k,candidates[k]?null:new Set(json(k+'.render/factor').selection)]));
const extra={};
for(const k of stages){
  if(!runs[k]||!['teams','workspaces','invitations','join','width'].includes(k))continue;
  if([...runs[k]].some(id=>catalog.screens[id].page==='global-search'))continue;
  const factor=json(k+'.additional.render/factor');
  assert.equal(factor.name,k);
  assert.deepEqual(factor.changes,json(k+'.render/factor').changes);
  extra[k]=new Set(factor.selection);
  for(const id of factor.selection)runs[k].add(id);
}
const point=first?'first':'second';
const report={cells:{},exceptions:[],counts:{},sources:{}};
mkdirSync(root+'/deltas',{recursive:true});
for(const k of stages)if(runs[k])report.sources[k]=hash(json(k+'.render/factor'));
const inputs=Object.keys(candidates.green);
assert.equal(inputs.length,6792);
const cache=new Map();
function read(stage,id,key){
  const archive=stage+(extra[stage]?.has(id)?'.additional':'')+'.render';
  const file=archive+'/screens/'+id;
  if(!cache.has(file))cache.set(file,json(file));
  const row=cache.get(file);
  assert.equal(row.id,id);
  assert.deepEqual(row.errors,[],file);
  const entry=row.results.find(r=>r.audit && id+'/'+r.width+'/'+r.theme===key);
  assert(entry,key);
  const audit=entry.audit;
  const data=loadCell(root+'/'+archive,key,candidates[stage]?.[key]??audit);
  assert.equal(hash(data.fingerprints),audit.layers,key);
  data.states=componentCell(audit);
  data.stage=archive.slice(0,-7);
  return data;
}
async function measure(key){
  const id=key.split('/')[0];
  const page=catalog.screens[id].page;
  const steps=[];
  let prior;
  for(const stage of stages){
    if(runs[stage]&&!runs[stage].has(id))continue;
    const next=read(stage,id,key);
    if(prior && (seal(next)!==seal(prior)||!isDeepStrictEqual(prior.states,next.states))){
      const change=stage==='six'?['workspace','global-search'].includes(page)?'marketplace':['spoke','team','feedback-dock','new-spoke'].includes(page)?'workspaces':'unknown':
        stage==='ten'?'breadcrumbs':stage;
      const paths=nodesChanged(prior.tree,next.tree);
      const {direct,movement,unexpected}=classify(change,paths);
      const pixels=await pixelDelta(prior.png,next.png);
      const delta={from:prior.stage,to:next.stage,change,before:seal(prior),after:seal(next),pixels,
        direct,movement,unexpected,states:[prior.states,next.states],aria:[hash(prior.tree.aria),hash(next.tree.aria)]};
      const issue=(reason)=>report.exceptions.push({key,change,reason});
      for(const problem of containment(change,prior,next,delta))issue(problem);
      if(change==='unknown')issue('unexpected consumer '+page);
      if(unexpected.length)issue(unexpected.slice(0,3).map(r=>[r.path,r.fields,r.before?.text,r.after?.text]));
      if(!isDeepStrictEqual(prior.tokens,next.tokens))issue('tokens');
      if(prior.tree.title!==next.tree.title)issue('title');
      if(!paths.length && pixels.count){
        if(change==='workspaces')delta.translation=await textShift(prior.png,next.png,pixels.bounds,next.tree);
        if(!delta.translation)issue('pixels without semantic evidence');
      }
      const file=key.replaceAll('/','-')+'-'+change;
      writeFileSync(root+'/deltas/'+file+'.gz',gzipSync(JSON.stringify(delta),{level:1}));
      steps.push({change,from:prior.stage,to:next.stage,hash:hash(delta),file});
      report.counts[change]=(report.counts[change]??0)+1;
    }
    prior=next;
  }
  report.cells[key]=steps;
  for(const k of stages)cache.delete(k+'.render/screens/'+id);
}
for(let i=0;i<inputs.length;i+=6){
  await Promise.all(inputs.slice(i,i+6).map(measure));
  if(i%600===0)console.log(i,report.counts,'exceptions',report.exceptions.length);
}
writeFileSync(root+'/'+point+'.json',JSON.stringify(report));
console.log(report.counts,'exceptions',report.exceptions.length,report.exceptions.slice(0,3));
if(report.exceptions.length)process.exitCode=1;
