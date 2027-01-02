// Reconstruct from Git, without touching the working tree, index or branches.
import {execFileSync} from 'node:child_process';
import {cpSync,mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import assert from 'node:assert/strict';
import {tmpdir} from 'node:os';
import {inputs} from '../viewer/server/signature.ts';

const records=JSON.parse(readFileSync('design/verification/original.json','utf8'));
const root=resolve(process.argv[2]??'test-results/288/evidence');
const scratch=mkdtempSync(join(tmpdir(),'ui-reconstruction-'));
console.log('Temporary source archives',scratch);
for(const [name,{revision,signature}] of Object.entries(records)){
  const cwd=join(scratch,name);
  mkdirSync(cwd);
  const run=(...args)=>execFileSync('pnpm',args,{cwd,stdio:'inherit'});
  const tar=join(scratch,name+'.tar');
  execFileSync('git',['archive','-o',tar,revision]);
  execFileSync('tar',['xf',tar,'-C',cwd]);
  assert.equal(inputs(cwd),signature);
  run('install','--offline','--frozen-lockfile','--ignore-scripts');
  run('--filter','@platfolio/web','exec','astro','build','--config','../../design/nav/test/ui-parity/state.config.mjs');
  for(const app of ['web','design'])run('--filter','@platfolio/'+app,'run','build');
  const browser='design/nav/test/ui-parity/browser.ts';
  const original=readFileSync(join(cwd,browser),'utf8');
  const needle='          web: await quality(web),';
  assert.equal(original.split(needle).length,2);
  writeFileSync(join(cwd,browser),"import {captureLayers} from './layers.ts';\n"+original.replace(needle,
    '          layers: await captureLayers(nav,b,right!,output,label),\n'+needle));
  for(const path of ['design/verification/reconstruct.mjs','design/nav/test/ui-parity/layers.ts'])
    cpSync(path,join(cwd,path));
  run('exec','tsx','design/verification/reconstruct.mjs',join(root,name+'.render'),join(root,name));
}
