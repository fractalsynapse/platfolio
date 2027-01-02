import {existsSync,readFileSync,writeFileSync,renameSync,unlinkSync,realpathSync,lstatSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {z} from 'zod';
import {hash,proposal,witness} from './changes.ts';
import {digest,inputs} from './signature.ts';

const read=(file:string)=>JSON.parse(readFileSync(file,'utf8'));
const sha=z.string().regex(/^[0-9a-f]{64}$/);
const selection=z.strictObject({group:z.string(),version:sha,reviewer:z.string().trim().min(1),
  confirmed:z.literal(true),selected:z.array(sha).min(1),inspected:z.array(sha).min(1)});
const provenance=z.strictObject({signature:sha,revision:z.string().regex(/^[0-9a-f]{40}$/),
  seal:sha,environment:sha,behavior:sha,report:sha});
const decision=selection.extend({provenance,time:z.iso.datetime(),excluded:z.array(sha),affected:sha});
export function contract(base:string){
  const p=proposal(base),{dir,index,data,inventory}=p;
  const seal=read(join(dir,'seal.json'));
  const bytes=readFileSync(join(dir,'proof.json.gz'));
  const visual=read(join(base,'design/ui-approved.json')),components=read(join(base,'design/ui-components.json'));
  if(hash(index)!==seal.artwork||data.id!==seal.proposal||digest(bytes)!==seal.proof||
    hash(visual)!==seal.visual||hash(components)!==seal.components)throw Error('Protected change inputs altered');
  const proof=JSON.parse(gunzipSync(bytes).toString());
  const requirements=new Map<string,string[]>();
  for(const group of data.groups){
    const rows=inventory.members[group.id]!;
    if(hash(rows)!==group.proof||group.exceptions.length||new Set(rows.map(r=>r.key)).size!==group.combinations||
      rows.length!==group.combinations)throw Error('Unproven change '+group.id);
    const counts=new Map<string,number>();
    for(const r of rows){
      counts.set(r.variant,(counts.get(r.variant)??0)+1);
      const scopes=requirements.get(r.key)??[];
      scopes.push(group.id+'/'+r.variant);
      requirements.set(r.key,scopes);
    }
    for(const r of group.representatives){
      if(!index.index[group.id+'/'+r.variant]||counts.get(r.variant)!==r.count||
        !rows.some(m=>m.key===r.key&&m.variant===r.variant))throw Error('Incomplete variant '+r.key);
      counts.delete(r.variant);
    }
    if(counts.size)throw Error('Unrepresented changes');
  }
  const keys=Object.keys(visual.cells).sort();
  for(const table of [components.cells,inventory.matrix,inventory.profiles,proof.components])
    if(hash(Object.keys(table).sort())!==hash(keys))throw Error('Incomplete display matrix');
  for(const k of keys){
    const changed=hash(visual.cells[k])!==hash(inventory.matrix[k])||
      hash(components.profiles[components.cells[k]])!==hash(proof.components[k]);
    if(changed!==requirements.has(k))throw Error('Unexplained reference '+k);
  }
  if(requirements.size!==data.references)throw Error('Reference inventory mismatch');
  return {...p,seal:hash(seal),requirements,proof,visual,components};
}
type Contract=ReturnType<typeof contract>;
export function authorized(requirements:Map<string,string[]>,approved:Set<string>){
  return [...requirements].filter(([,scopes])=>scopes.length&&scopes.every(s=>approved.has(s))).map(([key])=>key);
}
function scope(c:Contract,event:z.infer<typeof selection>,approved:Set<string>){
  const group=c.data.groups.find(g=>g.id===event.group);
  const allowed=group?.representatives.map(r=>r.variant);
  if(!allowed||event.reviewer.toLowerCase()==='agent')throw Error('Human review required');
  for(const list of [event.inspected,event.selected]){
    if(new Set(list).size!==list.length||list.some(v=>!allowed.includes(v)))throw Error('Invalid scope');
  }
  const prefix=event.group+'/';
  if(event.selected.some(v=>!event.inspected.includes(v)||approved.has(prefix+v)))throw Error('Inspect each pending representative first');
  const excluded=allowed.filter(v=>!event.selected.includes(v)&&!approved.has(prefix+v));
  const affected=hash(c.inventory.members[event.group]!.filter(m=>event.selected.includes(m.variant))
    .map(m=>[m,c.inventory.matrix[m.key],c.inventory.profiles[m.key]]));
  return {excluded,affected};
}
export function history(c:Contract,dir=c.dir){
  const file=join(dir,'decisions.json');
  if(realpathSync(dir)!==resolve(dir)||existsSync(file)&&lstatSync(file).isSymbolicLink())throw Error('Unsafe decision path');
  const events=z.array(decision).parse(existsSync(file)?read(file):[]);
  const approved=new Set<string>();
  let version=hash([c.data.id,c.seal]);
  for(const event of events){
    if(event.version!==version||event.provenance.seal!==c.seal)throw Error('Stale decision');
    const expected=scope(c,event,approved);
    if(hash(expected.excluded)!==hash(event.excluded)||expected.affected!==event.affected)throw Error('Invalid decision scope');
    for(const v of event.selected)approved.add(event.group+'/'+v);
    version=hash(event);
  }
  return {events,version,approved,promoted:authorized(c.requirements,approved)};
}
export function referenceOverlay(base:string){
  const c=contract(base),state=history(c);
  const cells:Record<string,{pixels:string;semantics:string;components:string[]}>={};
  for(const k of state.promoted)cells[k]={...c.inventory.matrix[k]!,components:c.proof.components[k]};
  return {cells,state,c};
}
function fresh(base:string,c:Contract){
  const dir=join(base,'test-results/ui-parity');
  const input=provenance.parse(read(join(dir,'shared-proof.json')));
  if(input.seal!==c.seal||input.signature!==inputs(base)||
    digest(readFileSync(join(dir,'report.json')))!==input.report||
    digest(readFileSync(join(dir,'behavior.json')))!==input.behavior)throw Error('Verification has changed');
  return input;
}
export function overview(base:string,dir?:string){
  const c=contract(base),state=history(c,dir);
  let ready=false;
  try{fresh(base,c);ready=true}catch{/* Inspection is still available. */}
  return {...c.data,version:state.version,approved:[...state.approved],ready,
    verification:ready?'Paired behavior and presentation verified · '+state.promoted.length+' combinations promoted':'Fresh matching UI verification required before approval'};
}
export function atomic(file:string,data:unknown,replace=renameSync){
  const temp=file+'.'+randomUUID();
  writeFileSync(temp,JSON.stringify(data,null,2)+'\n',{flag:'wx',mode:0o600});
  try{replace(temp,file)}finally{if(existsSync(temp))unlinkSync(temp)}
}
// Only the local viewer calls this, after same-origin and nonce checks.
// A single append-only history defines both effective reference matrices.
export function approve(base:string,body:unknown,human:string|undefined,dir?:string){
  const input=selection.parse(body);
  if(!human||input.reviewer!==human)throw Error('Explicit Git reviewer confirmation required');
  const c=contract(base);
  const target=dir??c.dir;
  if(realpathSync(target)!==resolve(target))throw Error('Unsafe change path');
  const file=join(target,'decisions.json');
  writeFileSync(file+'.lock',String(process.pid),{flag:'wx'});
  try{
    const state=history(c,target);
    if(input.version!==state.version)throw Error('Stale decision');
    const proof=fresh(base,c);
    const coverage=scope(c,input,state.approved);
    for(const variant of input.selected)witness(base,new URLSearchParams({change:input.group,variant}),c);
    const event=decision.parse({...input,provenance:proof,time:new Date().toISOString(),...coverage});
    if(hash(fresh(base,contract(base)))!==hash(proof))throw Error('Candidate changed');
    atomic(file,[...state.events,event]);
  }finally{unlinkSync(file+'.lock')}
}
