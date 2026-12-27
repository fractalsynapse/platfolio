import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { catalog, readDesign } from './index.ts';

const archive = JSON.parse(readDesign('reference/archive.json'));
const baselines = JSON.parse(readDesign('mockups/assets/mockup-viewer/reviewed-baselines.json'));
const root = fileURLToPath(new URL('../../',import.meta.url));
const verify = (dir:string, files:Record<string,string>, count:number) => {
  const base = resolve(root,dir);
  assert.equal(Object.keys(files).length,count,dir);
  for (const [name,hash] of Object.entries(files)) {
    const path = resolve(base,name);
    assert.ok(path.startsWith(base+sep));
    assert.equal(createHash('sha256').update(readFileSync(path)).digest('hex'),hash,name);
  }
  return count;
};
const originals = verify('mockups',Object.fromEntries(Object.keys(baselines).map(k=>[k,baselines[k].sha256])),3983);
const composed = verify('reference/composed',archive.composed,188);
const standalone = verify('reference/standalone',archive.standalone,62);
assert.equal(Object.keys(archive.links).length,92);
for (const [url,file] of Object.entries<string>(archive.links)) {
  const [path,key=''] = url.split('#');
  assert.ok(catalog.previews.some(entry=>entry.file===path),url);
  const html = readDesign('mockups/'+path);
  const links = JSON.parse(html.match(/const originals = (\{[^;]+\});/)![1]!);
  assert.equal(links[key],file,url);
  assert.ok(Object.hasOwn(archive.standalone,file),file);
}
const variants = Object.values<Record<string,string>>(archive.screens).flatMap(s=>Object.values(s));
assert.equal(new Set(variants).size,4158);
for (const file of variants) assert.ok(file.startsWith('composed/')
  ? Object.hasOwn(archive.composed,file.slice(9)) : Object.hasOwn(baselines,file),file);
for (const path of ['regions','assets/mockup-viewer/library.js','assets/managed-app-install/preview-server.ts']) {
  assert.ok(!existsSync(resolve(root,'mockups',path)),path);
}
const reviews=archive.reviewed.map((id:string)=>{
  const screen=catalog.screens[id]!;
  assert.equal(screen.review,'reviewed',id);
  assert.ok(screen.visualReview?.finding,id);
  return {id,title:screen.title,...screen.visualReview,references:screen.references};
});
const output = resolve(root,'../test-results/design');
mkdirSync(output,{recursive:true});
const report={originals,composed,standalone,variants:variants.length,reviews};
writeFileSync(output+'/archive.json',JSON.stringify(report,null,2));
console.log(originals,'originals,',composed,'composed captures,',standalone,'standalone captures,',reviews.length,'review records');
