import { dev } from 'astro';
import { fileURLToPath } from 'node:url';

export async function startReviewServer() {
  const server = await dev({ root:fileURLToPath(new URL('../',import.meta.url)), server:{host:'127.0.0.1',port:0} });
  const origin = 'http://127.0.0.1:'+server.address.port;
  return { origin, stop:()=>server.stop(), diagnostics:()=>origin,
    path: (screen:string) => origin+'/preview/'+crypto.randomUUID()+'/'+screen+'/dashboard/mockup-managed-app/'+screen };
}
