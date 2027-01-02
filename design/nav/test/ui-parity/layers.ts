import {gzipSync} from 'node:zlib';
import {mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import type {Page} from '@playwright/test';
import type {inspect} from './inspect.ts';
import {digest} from '../../../viewer/server/signature.ts';

type Tree = Awaited<ReturnType<typeof inspect>>;
export const hash = (value: unknown) => digest(JSON.stringify(value));
export async function captureLayers(page:Page, tree:Tree, png:Buffer, dir:string, label:string) {
  const metadata = await page.evaluate(()=>{
    const root=getComputedStyle(document.documentElement);
    const tokens=Object.fromEntries(Array.from(root).filter(k=>k.startsWith('--') && !/url\(/.test(root.getPropertyValue(k))).sort().map(k=>[k,root.getPropertyValue(k)]));
    const components=Array.from(document.querySelectorAll<HTMLElement>('[data-review-component],[data-review-id],[data-region]'),el=>{
      const {reviewComponent,reviewId,region}=el.dataset;
      const rect=el.getBoundingClientRect();
      return {component:reviewComponent,id:reviewId,region:region??el.closest<HTMLElement>('[data-region]')?.dataset.region,
        parent:el.parentElement?.closest<HTMLElement>('[data-review-component]')?.dataset.reviewComponent,
        record:el.closest<HTMLElement>('[data-review-record]')?.dataset.reviewRecord,
        box:[rect.x,rect.y,rect.width,rect.height],states:Array.from(el.querySelectorAll('a,button,select,input:not([type=hidden]),summary'),n=>[n.localName,n.matches(':disabled'),n.getAttribute('aria-expanded'),n.getAttribute('aria-pressed')])};
    });
    return {tokens,components};
  });
  const regions:Record<string,string[]>={};
  for(const [path,node] of Object.entries(tree.nodes)){
    const region=path.split('/')[0] || 'document';
    (regions[region]??=[]).push(hash([path,node]));
  }
  const fingerprints={regions:Object.fromEntries(Object.entries(regions).map(([key,rows])=>[key,hash(rows)])),
    components:metadata.components.map(hash),tokens:hash(metadata.tokens),semantics:hash(tree),pixels:digest(png)};
  const base=join(dir,'layers');
  mkdirSync(base,{recursive:true});
  writeFileSync(join(base,label+'.json.gz'),gzipSync(JSON.stringify({tree,...metadata,fingerprints}),{level:1}));
  writeFileSync(join(base,label+'.png'),png);
  return hash(fingerprints);
}
