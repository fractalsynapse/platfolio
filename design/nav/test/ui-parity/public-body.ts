import {readFileSync} from 'node:fs';
// Only the header and dock are authentication dependent. Pin the complete
// main and footer (including geometry, CSS, assets and accessibility tree)
// from the anonymous entries, after checking their full approved signatures.
import { createHash } from 'node:crypto';
import type { inspect } from './inspect.ts';

export function publicBody(tree: Awaited<ReturnType<typeof inspect>>) {
  const {nodes,aria,...document}=tree;
  if (!nodes['@page'] || !nodes['@footer'] || !aria.includes('\n- main:') || !aria.includes('\n- contentinfo:'))
    throw Error('Incomplete public document');
  const body=Object.entries(nodes).filter(([key])=>/^@(page|footer)(?:$|\/)/.test(key));
  return createHash('sha256').update(JSON.stringify([document,body,aria.slice(aria.indexOf('\n- main:'))])).digest('hex');
}

export const publicBodies: Record<string,{entry:string;body:string}> = JSON.parse(readFileSync('design/verification/returns.json','utf8')).public;
