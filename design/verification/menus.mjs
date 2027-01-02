import {readFileSync,writeFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
const root='test-results/288/evidence';
const keys=Object.keys(JSON.parse(readFileSync(root+'/ten/candidate.json')));
const ids=new Set();
for(const k of keys){
  const {tree}=JSON.parse(gunzipSync(readFileSync(root+'/ten.render/layers/'+k.replaceAll('/','-')+'-entry.json.gz')));
  if(Object.entries(tree.nodes).some(([p,n])=>p.startsWith('@header/')&&n.text==='Create team'&&n.box))ids.add(k.split('/')[0]);
}
console.log('Visible team creation menus',ids.size);
writeFileSync(root+'/menus.json',JSON.stringify([...ids].sort()));
