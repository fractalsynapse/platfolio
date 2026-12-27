import { designRoot } from '../../../../viewer/catalog/index.ts';
import { readFile, realpath } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { APIRoute } from 'astro';


const types: Record<string,string> = { '.js':'text/javascript', '.css':'text/css', '.html':'text/html',
  '.webp':'image/webp', '.png':'image/png', '.avif':'image/avif', '.svg':'image/svg+xml', '.json':'application/json' };
export const GET: APIRoute = async ({params,redirect}) => {
  // Browsers retain the old fragment across this redirect.
  if (params.file==='viewer.html') return redirect('/viewer',302);
  const namespace = params.file?.match(/^(composed|standalone)\//)?.[0];
  const root=fileURLToPath(new URL(namespace ? 'reference/'+namespace : 'mockups/', designRoot));
  const path = await realpath(resolve(root, params.file?.slice(namespace?.length ?? 0) ?? '')).catch(() => '');
  const mime = types[extname(path)];
  if (!mime || !path.startsWith(resolve(root) + sep)) return new Response(null,{status:404});
  return new Response(await readFile(path),{headers:{'Content-Type':mime, 'Cache-Control':'no-cache'}});
};
