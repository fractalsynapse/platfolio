import { strict as assert } from 'node:assert';
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { createServer, type Server } from 'node:http';
import { chromium, expect, type Page } from '@playwright/test';
import { world } from '../../fixtures/entities/world.ts';
import { dispatch } from '../../fixtures/operations/product.ts';
import { catalog } from '../../viewer/catalog/index.ts';

// Check the emitted CSS as well as the shared source. Astro can order the same
// styles differently when the two sites import different sets of routes.
const screens = [
  'dashboard-account-notifications-a46cbb3f', 'dashboard-account-notifications-add-rule-b866175d',
  'dashboard-teams-product-engineering-apps-510aa6c7',
  'dashboard-teams-product-engineering-apps-workbench-9c521e1f',
  'dashboard-teams-product-engineering-deployments-staging-needs-attention-3ca4b383',
  'dashboard-teams-product-engineering-apps-workbench-environments-staging-deployments-60580d2b',
  'dashboard-teams-product-engineering-activity-studio-web-staging-cbece8d2',
  'dashboard-teams-product-engineering-deployments-no-matching-deployments-3bd57787',
];
const host = '127.0.0.1';
const handle = '4'.repeat(43);
const children: ChildProcess[] = [];

async function listen(server: Server) {
  server.listen(0,host);
  await once(server,'listening');
  const address = server.address();
  assert.ok(address && typeof address==='object');
  return 'http://' + host + ':' + address.port;
}

async function start(entry: string, api: string, ready: string) {
  const probe = createServer();
  const origin = await listen(probe);
  await new Promise<void>(resolve=>probe.close(()=>resolve()));
  const child = spawn(process.execPath,[entry],{stdio:'inherit',env:{
    NODE_ENV:'production', HOST:host, PORT:new URL(origin).port,
    PLATFOLIO_DEPLOY_PROFILE:'spoke', PLATFOLIO_SITE_ORIGIN:origin,
    PLATFOLIO_WEB_SESSION_KEY:'e'.repeat(64), PLATFOLIO_INTERNAL_API_ORIGIN:api,
    PLATFOLIO_INTERNAL_IDENTITY_ORIGIN:api, PLATFOLIO_IDENTITY_ISSUER:api+'/realms/platfolio',
  }});
  children.push(child);
  await expect.poll(async()=> (await fetch(origin+ready).catch(()=>null))?.status,{timeout:15000}).toBe(200);
  return origin;
}

async function presentation(page: Page) {
  await page.evaluate(async()=>{await document.fonts.ready;});
  return page.locator('main').evaluate(main=>({
    text:(main as HTMLElement).innerText,
    elements:[...main.querySelectorAll<HTMLElement>('h1,h2,li,a,th,td,button,select')].map(element=>{
      const {display,color,fontSize} = getComputedStyle(element);
      return [element.tagName,element.innerText.trim(),display,color,fontSize];
    }),
  }));
}

// Exercise the production middleware and SDK over loopback. Only the local
// test process knows about the in-memory records used to answer web requests.
let records: ReturnType<typeof world>;
const service = createServer(async (request,response)=>{
  const json = (data:unknown,status=200)=>response.writeHead(status,{'content-type':'application/json'}).end(JSON.stringify(data));
  if (request.url==='/internal/web-session') {
    let body = '';
    for await (const chunk of request) body+=chunk;
    const command = JSON.parse(body);
    if (command.handle!==handle) return json(null);
    return json(command.action==='active'?{access:'fixture'}:command.action==='touch');
  }
  if (request.url==='/api/v1/support/project') {
    return json({id:'platfolio',title:'Platfolio',role:'private',allowedOrigins:[records.installation.origin],hubOrigin:records.installation.origin});
  }
  if (!request.url?.startsWith('/api/v2/') || request.method!=='GET') return json({},404);
  const result = await dispatch(records,new Request(records.installation.origin+request.url));
  response.writeHead(result.status,Object.fromEntries(result.headers)).end(await result.text());
});

const browser = await chromium.launch();
try {
  const api = await listen(service);
  const web = await start('apps/web/dist/server/entry.mjs',api,'/status');
  const design = await start('design/nav/dist/server/entry.mjs',api,'/viewer');
  const context = await browser.newContext({reducedMotion:'reduce'});
  await context.addCookies([{name:'platfolio-session',value:handle,domain:host,path:'/'}]);
  await context.route('**/*',route=>[web,design].includes(new URL(route.request().url()).origin)?route.continue():route.abort());
  const live = await context.newPage();
  const preview = await context.newPage();
  for (const id of screens) {
    const screen = catalog.screens[id];
    assert.ok(screen?.url && screen.scenario,id);
    records = world(screen.scenario,web);
    const pages = await Promise.all([live.goto(web+screen.url),preview.goto(design+'/preview/'+crypto.randomUUID()+'/'+id+screen.url)]);
    assert.deepEqual(pages.map(page=>page?.status()),[200,200],id);
    await expect(live.locator('main h1')).toBeVisible();
    await expect(preview.locator('[data-preview-error]')).toHaveCount(0);
    for (const width of [1440,768,360]) {
      await Promise.all([live,preview].map(page=>page.setViewportSize({width,height:950})));
      const [actual,expected] = await Promise.all([presentation(preview),presentation(live)]);
      assert.deepEqual(actual,expected,id+' at '+width+' CSS pixels');
    }
  }
  console.log(screens.length * 3,'built page comparisons passed.');
} finally {
  await browser.close();
  for (const child of children) child.kill();
  service.closeAllConnections();
  service.close();
}
