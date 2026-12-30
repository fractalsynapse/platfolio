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

export const publicBodies: Record<string,{entry:string;body:string}> = {};
publicBodies['404-0ae11177']={
  entry:'c332df87e7c58749614e096a00e6c9967c92adb12430aba4ec860fd196a64e9e',
  body:'a02390f8f22b96821614346eeff822576b36c18bc28ea4d43e69fc26c9b06481',
};
publicBodies['marketplace-214020aa']={
  entry:'1007e8865a0a50c8a4120e990c4893ec76b73312a945fe8b0b5df8c33e1ee085',
  body:'2bfd9ea0bbfcc5e259ed3020aae547ee84449e57c7c7eaf65fc8176e6e63b164',
};
publicBodies['proposals-guided-custom-domains-4fb34af6']={
  entry:'f8d4e5d9d7a0cfcd3345b0ef70c11feeacb65cffdde93502101b2d9d4d2a6dd6',
  body:'ef400612f75717d7cb9bec45604e3ddc1a19524dc9c38cba1cb592142616d7d7',
};
