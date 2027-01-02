import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {join} from 'node:path';
import {digest} from './signature.ts';

export type Representative={key:string;variant:string;count:number};
export type Group={id:string;title:string;component:string;intent:string;feedback:string;files:string[];
  screens:number;workflows:string[];combinations:number;representatives:Representative[];exceptions:string[];proof:string};
type Proposal={id:string;inventory:string;candidate:string;groups:Group[];references:number};
type Member={variant:string;key:string;from:string;to:string};
type Inventory={members:Record<string,Member[]>;matrix:Record<string,{pixels:string;semantics:string}>;profiles:Record<string,string>};
export const hash=(item:unknown)=>digest(JSON.stringify(item));
export function proposal(base:string){
  const dir=join(base,'design/reviews/changes');
  const data=JSON.parse(readFileSync(join(dir,'proposal.json'),'utf8')) as Proposal;
  const {id,...payload}=data;
  const index=JSON.parse(readFileSync(join(dir,'artwork.json'),'utf8')) as {proposal:string;index:Record<string,string>};
  const bytes=readFileSync(join(dir,'inventory.json.gz'));
  if(hash(payload)!==id || digest(bytes)!==data.inventory || index.proposal!==id)throw Error('Stale change inventory');
  const inventory=JSON.parse(gunzipSync(bytes).toString()) as Inventory;
  return {data,inventory,index,dir};
}

export function witness(base:string,query:URLSearchParams,source=proposal(base)){
  const {data,inventory,index}=source;
  const group=data.groups.find(g=>g.id===query.get('change'));
  const rep=group?.representatives.find(r=>r.variant===query.get('variant'));
  if(!group||!rep||!/^\w+$/.test(group.id)||!/^[a-f0-9]{64}$/.test(rep.variant))throw Error('Unknown representative');
  const rows=inventory.members[group.id]!.filter(r=>r.variant===rep.variant);
  const m=rows.find(r=>r.key===rep.key);
  if(!m||!/^[-\w]+\/(360|768|1440)\/(dark|light)$/.test(m.key)||![m.from,m.to].every(s=>/^[\w.-]+$/.test(s)))throw Error('Missing representative');
  const folder=join(base,'test-results/288/evidence');
  const file=join(folder,'review',group.id,rep.variant);
  const detail=JSON.parse(readFileSync(file+'.json','utf8'));
  if(hash(detail)!==index.index[group.id+'/'+rep.variant]||detail.key!==rep.key||detail.change!==group.id)throw Error('Stale representative evidence');
  const images:Record<string,string>={};
  for(const kind of ['before','after','diff']){
    const png=readFileSync(kind==='diff'?file+'.diff.png':join(folder,(kind==='before'?m.from:m.to)+'.render','layers',m.key.replaceAll('/','-')+'-entry.png'));
    if(digest(png)!==detail[kind])throw Error('Changed '+kind+' image');
    images[kind]='data:image/png;base64,'+png.toString('base64');
  }
  return {detail,images,keys:rows.map(r=>r.key)};
}
