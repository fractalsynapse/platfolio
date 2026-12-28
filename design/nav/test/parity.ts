import { strict as assert } from 'node:assert';
import { createServer } from 'node:http';
import { listen,start as launch } from './server.ts';
import { chromium, expect, type Page } from '@playwright/test';
import { world } from '../../fixtures/entities/world.ts';
import { startApps } from '../../fixtures/operations/apps.ts';
import { dispatch } from '../../fixtures/operations/product.ts';
import { catalog } from '../../viewer/catalog/index.ts';

// Check the emitted CSS as well as the shared source. Astro can order the same
// styles differently when the two sites import different sets of routes.
const screens = [
  'docs-launch-private-platfolio-15509668',
  'field-notes-optional-vault-input', 'field-notes-optional-vault-saved',
  'field-notes-optional-vault-review', 'field-notes-optional-vault-verified', 'field-notes-optional-vault-evidence',
  'dashboard-account-notifications-a46cbb3f', 'dashboard-account-notifications-add-rule-b866175d',
  'dashboard-teams-product-engineering-apps-510aa6c7',
  'dashboard-teams-product-engineering-apps-starter-web-environments-production-domains-integration-dns-verified-7a542645',
  'dashboard-teams-product-engineering-apps-workbench-9c521e1f',
  'dashboard-teams-product-engineering-deployments-staging-needs-attention-3ca4b383',
  'dashboard-teams-product-engineering-apps-workbench-environments-staging-deployments-60580d2b',
  'dashboard-teams-product-engineering-activity-studio-web-staging-cbece8d2',
  'dashboard-teams-product-engineering-deployments-no-matching-deployments-3bd57787',
];
const handle = '4'.repeat(43);
const stops:(()=>void)[]=[];
async function start(entry:string,api:string|undefined,ready:string) {
  const server=await launch(entry,api,ready);
  stops.push(server.stop);
  return server.origin;
}

// Open every entry in the built viewer, including the identity and
// browser handoffs. A hash must never silently select the public landing.
async function checkNavigation(page: Page, origin: string) {
  const frame=page.frameLocator('#product');
  await page.goto(origin+'/viewer');
  await expect(page.locator('#review-controls')).toBeVisible();
  const workflows=Object.values(catalog.workflows).map(w=>({hash:'reviewed-workflow/'+w.anchor,id:w.entry}));
  const routes=Object.entries(catalog.pages).flatMap(([key,value])=>value.route ? [{
    hash:'reviewed-route/'+key,
    id:value.handoff ?? Object.keys(catalog.screens).find(id=>catalog.screens[id]!.page===key),
  }] : []);
  for (const {hash,id} of [...workflows,...routes]) {
    assert.ok(id,hash);
    await page.evaluate(target=>{location.hash=target;},hash);
    await expect(page.locator('#screen'),hash).toHaveValue(id);
    await expect(page.locator('#review-controls')).toBeHidden();
    await expect(page.locator('#review a[href$="/trace"]')).toHaveCount(0);
    await expect(page.locator('#reference-state')).not.toContainText('Fixture');
    if (catalog.pages[catalog.screens[id]!.page]?.identity) await expect(page.locator('#reference-details')).toBeHidden();
    await expect.poll(()=>page.frames()[1]?.url()).toContain('/'+id+'/');
    await expect(frame.locator('main, body.platfolio-auth:not(:has(main))')).toBeVisible();
    await expect(frame.locator('[data-preview-error]')).toHaveCount(0);
  }
  console.log(workflows.length,'workflow links and',routes.length,'route links passed.');
}

async function presentation(page: Page) {
  await page.evaluate(async()=>{await document.fonts.ready;});
  return page.locator('header.site-header,main,footer.site-footer').evaluateAll(regions=>regions.map(main=>({
    region:main.getAttribute('data-region'),
    text:(main as HTMLElement).innerText,
    elements:[...main.querySelectorAll<HTMLElement>('h1,h2,li,a,th,td,button,select')].map(element=>{
      const {display,color,fontSize} = getComputedStyle(element);
      return [element.tagName,element.innerText.trim(),display,color,fontSize];
    }),
  })));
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
    return json({id:'platfolio',title:'Platfolio',role:'private',allowedOrigins:[records.installation.origin],hubOrigin:records.installation.origin,intakeOrigin:records.installation.origin});
  }
  if (!request.url?.startsWith('/api/v2/') || request.method!=='GET') return json({},404);
  const result = await dispatch(records,new Request(records.installation.origin+request.url));
  response.writeHead(result.status,Object.fromEntries(result.headers)).end(await result.text());
});

const browser = await chromium.launch();
try {
  const api = await listen(service);
  const web = await start('apps/web/dist/server/entry.mjs',api,'/status');
  const design = await start('design/nav/dist/server/entry.mjs',undefined,'/viewer');
  const context = await browser.newContext({reducedMotion:'reduce'});
  await context.addCookies([{name:'platfolio-session',value:handle,domain:new URL(web).hostname,path:'/'}]);
  await context.route('**/*',route=>[web,design].includes(new URL(route.request().url()).origin)?route.continue():route.abort());
  const live = await context.newPage();
  const preview = await context.newPage();
  for (const id of screens) {
    const screen = catalog.screens[id];
    assert.ok(screen?.url && screen.scenario,id);
    records = world(screen.scenario,web);
    startApps(records);
    const pages = await Promise.all([live.goto(web+screen.url),preview.goto(design+'/preview/'+crypto.randomUUID()+'/'+id+screen.url)]);
    assert.deepEqual(pages.map(page=>page?.status()),[200,200],id);
    await expect(live.locator('main h1, #kc-page-title')).toBeVisible();
    await expect(preview.locator('[data-preview-error]')).toHaveCount(0);
    for (const width of [1440,768,360]) {
      await Promise.all([live,preview].map(page=>page.setViewportSize({width,height:950})));
      const [actual,expected] = await Promise.all([presentation(preview),presentation(live)]);
      assert.deepEqual(actual,expected,id+' at '+width+' CSS pixels');
    }
  }
  // A domain inventory can exist before deployment. Exercise the production
  // view with no applied pin or attached hostname as well as the ready page.
  records=world('domains-starter',web);
  records.domains.items.length=0;
  const environment=records.deployments.environments.get('product-engineering-starter-web')![0]!;
  delete environment.applied;
  await live.goto(web+'/dashboard/teams/product-engineering/apps/starter-web/environments/production/domains');
  await expect(live.locator('main')).toContainText('Deploy this environment before adding a custom domain.');
  console.log(screens.length * 3,'built page comparisons passed.');
  const viewer=await browser.newPage({reducedMotion:'reduce'});
  await viewer.route('**/*',route=>new URL(route.request().url()).origin===design ? route.continue() : route.abort());
  await checkNavigation(viewer,design);
} finally {
  await browser.close();
  for (const stop of stops) stop();
  service.closeAllConnections();
  service.close();
}
