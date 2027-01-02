import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {pixelDelta} from './difference.mjs';
import {root,detail} from './ledger.mjs';
import {digest} from '../viewer/server/signature.ts';
import {hash} from '../nav/test/ui-parity/layers.ts';
const proposal=JSON.parse(readFileSync('design/reviews/changes/proposal.json'));
const {members}=JSON.parse(gunzipSync(readFileSync('design/reviews/changes/inventory.json.gz')));
const index={};
for(const group of proposal.groups){
  const out=join(root,'review',group.id);
  mkdirSync(out,{recursive:true});
  for(const rep of group.representatives){
    const m=members[group.id].find(row=>row.key===rep.key);
    const file=m.key.replaceAll('/','-');
    const delta=detail({file:file+'-'+group.id,hash:m.delta,change:group.id});
    const image=stage=>readFileSync(join(root,stage+'.render','layers',file+'-entry.png'));
    const left=image(m.from),right=image(m.to);
    const base=join(out,rep.variant);
    const mask=await pixelDelta(left,right,base+'.diff.png');
    assert.deepEqual(mask,delta.pixels);
    const changed=[...delta.direct,...delta.movement].map(r=>({path:r.path,fields:r.fields,
      before:r.before?.text,after:r.after?.text,bounds:[r.before?.box,r.after?.box]}));
    const evidence={key:m.key,change:group.id,pixels:mask,translation:delta.translation,changed,
      before:digest(left),after:digest(right),diff:digest(readFileSync(base+'.diff.png'))};
    index[group.id+'/'+rep.variant]=hash(evidence);
    writeFileSync(base+'.json',JSON.stringify(evidence));
  }
}
console.log('Verified representative image pairs and difference overlays',Object.keys(index).length);
writeFileSync(join(root,'review','index.json'),JSON.stringify({proposal:proposal.id,index}));
