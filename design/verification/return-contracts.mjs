import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {loadCell} from './layers.ts';
import {read,root} from './ledger.mjs';
import {behavior,fingerprint} from '../nav/test/ui-parity/behavior.ts';
import {publicBody} from '../nav/test/ui-parity/public-body.ts';
import {activeAdministration} from '../nav/test/ui-parity/administration.ts';
import {compare} from '../nav/test/ui-parity/inspect.ts';

const file='design/verification/returns.json';
const old=JSON.parse(readFileSync('design/verification/return-history.json'));
const result={mail:{},public:{}};
for(const name of ['green','ten']){
 const refs=read(name+'/candidate');
 const tree=id=>loadCell(root+'/'+name+'.render',id+'/1440/light',refs[id+'/1440/light']).tree;
 for(const [id,pin] of Object.entries(old.public)){
   const doc=tree(id);
   if(name==='green')assert.deepEqual({entry:fingerprint(doc),body:publicBody(doc)},pin,id);
   else result.public[id]={entry:behavior(doc),body:publicBody(doc)};
 }
 for(const [id,pin] of Object.entries(old.mail)){
   const doc=tree(id), returned=structuredClone(doc);
   const link=returned.nodes['@header/div:1/div:2/details:1/div:1/div:2/a:1'];
   const values=link.style.split('|');
   for(const field of ['color','border','outline']){
     const i=doc.css.indexOf(field);
     values[i]=values[i].replace('rgb(24, 36, 58)','rgb(27, 74, 145)');
   }
   values[doc.css.indexOf('background-color')]='rgb(230, 238, 252)';
   link.style=values.join('|');
   link.controls='aria-current=page '+link.controls;
   assert(activeAdministration(compare(doc,returned)));
   if(name==='green')assert.equal(fingerprint(returned),pin,id);
   else result.mail[id]=behavior(returned);
 }
}
writeFileSync(file,JSON.stringify(result,null,2)+'\n',{flag:'wx'});
