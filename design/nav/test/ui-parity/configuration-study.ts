// The new arrivals have no historical entry. Check product immutability and
// compare both gateways before and after wiring the new transitions.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {realpathSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {configurationScreens,configurationInventories} from '../../../viewer/catalog/local-migrations.ts';
import {appendNewReferences} from './new-references.ts';
import {inputs} from './evidence.ts';

const [prior,apps,out]=process.argv.slice(2);
assert.ok(prior && apps && out && new Set([prior,apps,out].map(p=>realpathSync(p))).size===3);
const read=(file:string)=>JSON.parse(readFileSync(file,'utf8'));
const git=(...args:string[])=>execFileSync('git',args,{encoding:'utf8'}).trim();
const paths=['apps','packages','integrations','design/nav/src','design/fixtures','design/nav/astro.config.mjs',
  'pnpm-lock.yaml','design/ui-approved.json','design/ui-components.json'];
assert.equal(git('diff','--name-only','a46974db5','--',...paths),'');
assert.equal(git('ls-files','--others','--exclude-standard','--',...paths),'');
const screens=[...configurationInventories,...configurationScreens];
assert.equal(screens.length,9);
const target=read(join(out,'selection.json'));
assert.deepEqual(target.ids,screens);
assert.equal(target.kind,'matrix');
assert.equal(target.signature,inputs());
for (const [dir,ids] of [[apps,configurationInventories],[prior,configurationScreens]] as const) {
  const selection=read(join(dir,'selection.json'));
  assert.deepEqual(selection.ids,[...ids]);
  assert.equal(selection.kind,'matrix');
  assert.notEqual(selection.signature,target.signature);
}
appendNewReferences(id=>configurationInventories.has(id)?apps:prior,out,screens,'Preserve application, environment, secret status and saved values across configuration navigation. Product and fixture sources unchanged from a46974db5.');
