// Run inside a disposable git archive with the locked dependencies, never the checkout.
import {readFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {catalog} from '../viewer/catalog/index.ts';
import {identityTarget} from '../viewer/catalog/targets.ts';
import {isolatedCapture,supportsIsolation,execute} from '../nav/test/ui-parity/network.ts';
const [out,original,...only]=process.argv.slice(2);
assert(!existsSync('.git') && !existsSync(out) && out && original);
const read=file=>JSON.parse(readFileSync(file,'utf8'));
const cells=read(join(original,'candidate.json'));
const ids=only.length ? only : [...new Set(Object.keys(cells).map(k=>k.split('/')[0]))];
const issuer=new Set(ids.filter(id=>catalog.pages[catalog.screens[id].page].identity||identityTarget(catalog.screens[id])));
const args=['exec','tsx','design/nav/test/ui-parity/browser.ts',out];
if(supportsIsolation()) isolatedCapture(args,ids,issuer);
else execute([...args,...ids]);
for(const id of ids){
  const measured=read(join(out,'screens',id+'.json'));
  const entries=measured.results.filter(r=>r.audit);
  assert.equal(entries.length,6);
  for(const {width,theme,audit} of entries){
    const key=id+'/'+width+'/'+theme;
    assert(audit.layers,key);
    assert.deepEqual({pixels:audit.pixels,semantics:audit.semantics},cells[key],key);
  }
}
console.log('Exact reconstruction',ids.length*6);
