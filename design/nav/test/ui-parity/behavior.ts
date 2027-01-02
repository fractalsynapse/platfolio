import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import type {inspect} from './inspect.ts';

export type Sample=Awaited<ReturnType<typeof inspect>>;
export const fingerprint=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');

// The visual gate still compares every node, all computed styles, bounds,
// accessible text, assets and pixels. Workflow evidence independently binds
// visible records and all actionable controls, including footer destinations.
export function behavior(tree:Sample) {
  const content=[],footer=[];
  for(const [path,node] of Object.entries(tree.nodes)){
    const {structure,text,controls,assets}=node;
    if(path==='@footer'||path.startsWith('@footer/')){
      if(controls || /^(a|button|input|select|option|label|summary) /.test(structure))
        footer.push([structure,text,controls,assets]);
    }else {
      const outline=node.style.split('|')[tree.css.indexOf('outline')];
      const focus=outline&&!outline.includes(' none ')?outline:null;
      content.push([path,structure,text,controls,assets,focus]);
    }
  }
  const aria=tree.aria.replace(/^(- contentinfo:)\n  - text: .*$/m,'$1');
  const scroll=tree.nodes['@header']?.box.split(',')[1];
  return fingerprint({title:tree.title,content,footer,aria,scroll});
}

type Identity={url:string;page:string;scenario:string;semantics:string;original:string};
export function behavioralReference(screens:Record<string,{url?:string;page:string;scenario?:string}>) {
  const file=JSON.parse(readFileSync('design/verification/behavior.json','utf8'));
  const cells:Record<string,Identity>=file.cells;
  if(file.version!==1 || Object.keys(cells).length!==Object.keys(screens).length)throw Error('Incomplete behavioral contracts');
  for(const [id,s] of Object.entries(screens)){
    const pin=cells[id+'/1440/light'];
    if(!pin||pin.url!==(s.url??'')||pin.page!==s.page||pin.scenario!==(s.scenario??'')||!/^[a-f0-9]{64}$/.test(pin.semantics))
      throw Error('Stale behavioral contract '+id);
  }
  return cells;
}
