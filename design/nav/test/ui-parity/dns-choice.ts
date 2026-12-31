import {isDeepStrictEqual} from 'node:util';
import {catalog} from '../../../viewer/catalog/index.ts';
import {choices,type Choice} from '../../../viewer/catalog/dns.ts';

export function providerHistory(mode:Choice) {
  const [,command,event,next]=choices[mode];
  return [mode,mode==='changed'?'Secondary DNS':'Cloudflare',event,command,next].join(':');
}

// The two review paths and the two Cloudflare receipts share a presentation.
// Require every approved sibling in each pair, never an arbitrary subset.
export function dnsStates(mode:string) {
  const aliases=[['verified','managed'],['review','provider-review'],['needed','authorize']];
  const expected=aliases.find(group=>group.includes(mode))??[mode];
  const ids=Object.keys(catalog.screens).filter(id=>expected.some(key=>catalog.screens[id]?.scenario==='domains-'+key));
  if (!isDeepStrictEqual(ids.map(id=>catalog.screens[id]?.scenario),expected.map(key=>'domains-'+key)))
    throw Error('Unexpected DNS inventory '+mode);
  return ids;
}
