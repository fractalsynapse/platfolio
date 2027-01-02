import {readFileSync,writeFileSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {gzipSync} from 'node:zlib';
import assert from 'node:assert/strict';
import {hash} from '../nav/test/ui-parity/layers.ts';
import {catalog} from '../viewer/catalog/index.ts';
import {ledger,detail,root,read} from './ledger.mjs';

import {digest} from '../viewer/server/signature.ts';
const specs={
  copyright:['42f6','Footer copyright','Public.footer','Add © 2027 without changing existing destinations'],
  teams:['ee3d','Team logos','DirectoryLogo','Replace initials with a team image or stable mark'],
  workspaces:['8293','Workspace logos and management','WorkspaceLogoEditor','Default mark and owner controls, including dependent installer label placement'],
  invitations:['c2ec','Invitation presentation','DashboardInvitation','Role, timestamps and review link with unchanged destination'],
  join:['6bdc','Joining instructions','JoinTeam','Identify the address in a dedicated panel'],
  marketplace:['2d00','Marketplace button','Dashboard','Keep the destination and use a secondary button'],
  zone:['16f2','Time zone and localized timestamps','Public.footer','Show local times and a preference without changing submission values'],
  width:['6fa4','Invitation width','DashboardInvitation','Align the list with the team section'],
  divider:['84be','Team menu divider','LinkDisclosure','Separate Create team in both menus'],
  breadcrumbs:['593c','Breadcrumb spacing','Breadcrumb','Add space before the heading and check subsequent content movement']
};
const textShape=s=>s?.length>80?'long':s?'label':'empty';
function profile(node){
  if(!node)return null;
  const [, ,w,h]=node.box.split(',').map(Number);
  const tag=node.structure.split(' ')[0];
  return [tag,node.structure.endsWith('visible'),textShape(node.text),
    node.controls.match(/(?:disabled|required|readonly|aria-expanded|aria-pressed|aria-selected|checked|open)\S*/g),
    hash(node.style),['nav','label','select','button','section','small'].includes(tag)?w:null,h];
}
// Exactly one witness for each equivalence class. Pick a painted instance first,
// then the most affected instance, with a stable cell key as tie-breaker.
export function variant(key,step,delta,layout){
  const [,width,theme]=key.split('/');
  const fields=delta.direct.map(({path,before,after})=>JSON.stringify([path.split('/')[0],profile(before),profile(after)]));
  const movement=delta.movement.map(({before,after})=>{
    const a=before.box.split(',').map(Number),b=after.box.split(',').map(Number);
    return b.map((n,i)=>Math.sign(n-a[i])).join(',');
  });
  return hash([width,theme,layout,[...new Set(fields)].sort(),[...new Set(movement)].sort(),
    delta.translation?.dx,delta.direct.length>10,delta.states.map(list=>[list.some(x=>x.includes('dock/')),list.some(x=>x.includes('expanded=true')),list.some(x=>x.includes(' disabled')&&delta.direct.some(r=>r.path.startsWith('@'+x.split(' ')[1].split('/')[0]+'/')))])]);
}
export function representatives(members){
  const classes=new Map();
  for(const item of [...members].sort((a,b)=>b.pixels-a.pixels||a.key.localeCompare(b.key,'en'))){
    const group=classes.get(item.variant)??[];
    group.push(item);
    classes.set(item.variant,group);
  }
  return [...classes.values()].map(group=>({key:group[0].key,variant:group[0].variant,count:group.length})).sort((a,b)=>a.key.localeCompare(b.key,'en'));
}
export async function generate(){
  const data=ledger();
  const original=JSON.parse(readFileSync('design/verification/original.json'));
  const progress=JSON.parse(readFileSync('design/verification/progress.json'));
  assert.equal(hash(data),progress.phases.find(x=>x.phase===3).ledger);
  const dir='design/reviews/changes';
  const result={version:1,original:original.green.revision,candidate:original.ten.revision,ledger:hash(data),groups:[],references:Object.keys(data.cells).length};
  const files=readdirSync('design/reviews/feedback/1.4');
  const members={};
  for(const [id,[prefix,title,component,intent]] of Object.entries(specs)){
    const feedback=files.filter(f=>f.startsWith('fb-'+prefix));
    assert.equal(feedback.length,1);
    const source=readFileSync(join('design/reviews/feedback/1.4',feedback[0]),'utf8');
    const rows=[];
    for(const [key,{steps}] of Object.entries(data.cells)){
      const step=steps.find(x=>x.change===id);
      if(!step)continue;
      const delta=detail(step);
      const screen=key.split('/')[0];
      const layout=catalog.pages[catalog.screens[screen].page].layout;
      rows.push({key,variant:variant(key,step,delta,layout),pixels:delta.pixels.count,delta:step.hash,from:step.from,to:step.to,
        box:delta.pixels.bounds,translation:delta.translation,dependent:delta.movement.length});
    }
    const reps=representatives(rows);
    assert(rows.length && rows.length===reps.reduce((n,r)=>n+r.count,0));
    const screens=[...new Set(rows.map(r=>r.key.split('/')[0]))];
    const workflows=Object.keys(catalog.workflows).filter(w=>catalog.workflows[w].screens.some(s=>screens.includes(s)));
    const group={id,title,component,intent,feedback:feedback[0].slice(0,-5),files:[...source.matchAll(/\bpackages\/ui\/src\/[\w./-]+/g)].map(m=>m[0]),
      revision:(['zone','width','divider','breadcrumbs'].includes(id)?original.ten:original.six).revision,
      screens:screens.length,workflows,combinations:rows.length,representatives:reps,proof:hash(rows),exceptions:[]};
    members[id]=rows;
    result.groups.push(group);
    console.log(id,rows.length,'cells',reps.length,'representatives');
  }
  const matrix=read('ten/candidate'),profiles={};
  for(const id of Object.keys(catalog.screens)){
    const rows=read('ten/screens/'+id).results;
    for(const {width,theme,audit} of rows.filter(r=>r.audit)){
      const cell=id+'/'+width+'/'+theme;
      profiles[cell]=hash([audit.web.controls,audit.web.regions,audit.design.controls,audit.design.regions]);
    }
  }
  const payload=gzipSync(JSON.stringify({members,matrix,profiles}),{level:9});
  result.inventory=digest(payload);
  result.id=hash(result);
  writeFileSync(dir+'/inventory.json.gz',payload);
  writeFileSync(dir+'/proposal.json',JSON.stringify(result,null,2)+'\n');
}
if(process.argv[1]?.endsWith('/groups.mjs'))await generate();
