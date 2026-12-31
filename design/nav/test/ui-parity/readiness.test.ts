import test from 'node:test';
import assert from 'node:assert/strict';
import { removalReads, accepted, regression, reachable } from './readiness.ts';
import { classify, signatures } from './policy.ts';
import { postedHere, railwayReceipt, uniqueState, destination, type Action } from './transitions.ts';
import { catalog } from '../../../viewer/catalog/index.ts';

const action: Action = { label: 'Home', kind: 'open', destination: 'home' };
const screen = { ...catalog.screens['home-c14cecec']!, url: '/' };
test('require a unique route or an explicit expected heading for shared routes', () => {
  const shared = { home: screen, other: screen };
  assert.equal(destination(action, '/', 'Home', shared), 'ambiguous destination');
  assert.equal(destination(action, '/', 'Home', { home: screen }), 'reached');
  assert.equal(destination({ ...action, expectedHeading: 'Home' }, '/', 'Other', shared), 'wrong heading');
  assert.equal(
    destination({ ...action, expectedHeading: 'Home' }, '/wrong', 'Home', shared),
    'wrong destination',
  );
});
test('a declared success cannot conceal a browser failure or an outcome mismatch', () => {
  const result = {
    web: { status: 'reached', path: '/', requests: [200] },
    design: { status: 'reached', path: '/', requests: [200] },
    passed: true,
    differences: 0,
  };
  assert.ok(accepted({ action, errors: [], result }));
  assert.ok(!accepted({ action:{...action,inspectRelay:true},errors:[],result }));
  assert.ok(!accepted({ action, errors: ['blocked'], result }));
  assert.ok(!accepted({ action, errors: [], result: { ...result, differences: 1 } }));
  assert.ok(!accepted({ action, errors: [] }));
});
test('regression requires the exact semantic and pixel inventory', () => {
  const row = { pixels: '1', semantics: '2' };
  assert.deepEqual(regression({ x: row, y: row }, { x: { ...row, pixels: '3' }, z: row }), {
    x: ['pixels'],
    y: ['removed'],
    z: ['new'],
  });
  assert.deepEqual(regression({ x: row }, { x: { ...row, semantics: '4' } }), { x: ['semantics'] });
});
test('contract traces reject unknown operations and retain no values', () => {
  const row = { operation: 'getSession', method: 'GET', status: 200, path: '/example/private' };
  assert.ok(!JSON.stringify(signatures([row])).includes('private'));
  assert.throws(() => signatures([{ ...row, operation: 'unknown' }]));
  assert.throws(() => signatures([{ ...row, method: 'DELETE' }]));
});
test('a local page style cannot be classified as a shared dimension', () => {
  assert.equal(
    classify({
      rule: 'css.dimension',
      severity: 'review',
      file: 'apps/web/src/pages/index.astro',
      detail: 'width: 30rem',
      line: 1,
    }),
    'unclassified',
  );
});

import { chromium } from '@playwright/test';
import { quality } from './quality.ts';
import { paymentDocument, transition } from './transitions.ts';

test('the browser flags identical layout and naming defects on either side independently', async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 360, height: 640 } });
    await page.evaluate('window.__name = fn => fn');
    await page.setContent(
      '<html lang="en"><title>Test</title><main><h1>Title</h1><h3>Jump</h3><p style="color:#aaa;background:white">Low contrast</p><button></button><button disabled>Save</button><div style="width:800px">Wide content</div></main></html>',
    );
    const result = await quality(page);
    assert.equal(result.controls['document/button disabled'], 1);
    assert.ok(result.problems.includes('layout: document overflow'));
    assert.ok(result.problems.some((p) => p.startsWith('access: text contrast')));
    assert.ok(result.problems.some((p) => p.startsWith('access: skipped heading')));
    assert.deepEqual(
      result.problems.filter((p) => p.startsWith('access: unnamed')),
      ['access: unnamed button in document'],
    );
  } finally {
    await browser.close();
  }
});

test('trusted clicks must reach both intended addresses with equivalent content', async () => {
  const browser = await chromium.launch();
  const prefix = '/preview/synthetic/test';
  try {
    const web = await browser.newPage(),
      design = await browser.newPage();
    for (const page of [web, design]) {
      await page.addInitScript('window.__name = fn => fn');
      const base = page === web ? '' : prefix;
      await page.route('**/*', (route) =>
        route.fulfill({
          contentType: 'text/html',
          body: route.request().url().endsWith('/start')
            ? '<main><h1>Start</h1><a href="' + base + '/">Home</a><button disabled>Submit</button></main>'
            : '<main><h1>Home</h1></main>',
        }),
      );
      await page.goto('http://127.0.0.1' + base + '/start');
    }
    const missing = await transition(web, design, prefix, {
      ...action,
      destination: 'home-c14cecec',
      label: 'Absent',
    });
    assert.equal(missing.design.status, 'missing control');
    assert.equal(missing.passed, false);
    const disabled = await transition(web, design, prefix, { ...action, label: 'Submit', kind: 'submit' });
    assert.equal(disabled.web.status, 'disabled control');
    const click = await transition(web, design, prefix, {
      ...action,
      destination: 'home-c14cecec',
      expectedHeading: 'Home',
    });
    assert.equal(click.passed, true, JSON.stringify(click));
    for (const page of [web, design]) {
      const base = page === web ? '' : prefix;
      await page.goto('http://127.0.0.1' + base + '/start');
      await page.locator('main').evaluate((el, url) => {
        el.innerHTML +=
          '<div data-region="header"><details><summary aria-label="Account menu">Menu</summary><a href="' +
          url +
          '">Home</a></details></div>';
      }, base + '/');
    }
    const menu = await transition(web, design, prefix, {
      ...action,
      destination: 'home-c14cecec',
      expectedHeading: 'Home',
      control: { role: 'link', name: 'Home', region: 'header', menu: 'Account menu' },
    });
    assert.equal(menu.passed, true, JSON.stringify(menu));
  } finally {
    await browser.close();
  }
});

import { inspect } from './inspect.ts';
test('hydration input shapes compare nested types without retaining values or field names', async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.addInitScript('window.__name = fn => fn');
    await page.route('**/*', (r) =>
      r.fulfill({ contentType: 'text/html', body: '<astro-island></astro-island>' }),
    );
    await page.goto('http://127.0.0.1/');
    async function sample(value: unknown) {
      await page
        .locator('astro-island')
        .evaluate(
          (node, value) => node.setAttribute('props', JSON.stringify({ privateKey: [0, value] })),
          value,
        );
      return JSON.stringify(await inspect(page, ''));
    }
    const first = await sample('synthetic-alpha');
    assert.ok(!first.includes('privateKey') && !first.includes('synthetic-alpha'));
    assert.equal(await sample('synthetic-beta'), first);
    assert.notEqual(await sample(12345), first);
  } finally {
    await browser.close();
  }
});

test('reachability excludes paths through unrelated workflows and terminates at cycles', () => {
  const graph: Record<string, string[]> = { a: ['b', 'outside'], b: ['a'], outside: ['c'], c: [] };
  assert.deepEqual(
    reachable('a', ['a', 'b', 'c'], (id) => graph[id]!),
    ['c'],
  );
});

import { changes } from './stability.ts';

test('a second observation cannot hide a changed verdict, missing edge or extra state', () => {
  assert.deepEqual(changes({ a: 'missing', b: true, c: ['same'] }, { a: 'reached', c: ['same'], d: 1 }), [
    'a',
    'b',
    'd',
  ]);
});

test('identical URL demands complete and unique destination evidence', () => {
  const evidence = { 'a/1440/light': { semantics: 'A' }, 'b/1440/light': { semantics: 'B' } };
  assert.ok(uniqueState('a', ['a', 'b'], evidence, 'A'));
  assert.ok(!uniqueState('a', ['a', 'b'], evidence, 'B'));
  assert.ok(!uniqueState('a', ['a', 'b', 'c'], evidence, 'A'));
  assert.ok(!uniqueState('a', ['a', 'b'], { ...evidence, 'b/1440/light': { semantics: 'A' } }, 'A'));
});

test('matching host pages and statuses cannot hide a difference inside the Feedback frame', async () => {
  const browser = await chromium.launch();
  try {
    const web = await browser.newPage(), design = await browser.newPage();
    const prefix = '/preview/test/report';
    const destination = 'embed-support-platfolio-feedback-4ef6cd44';
    const reports = ['One','Two','Three'].map(message => ({ message, status:'received' }));
    const cards = reports.map(r => '<article><button>' + r.message + '</button><p>received</p></article>').join('');
    for (const page of [web,design]) {
      await page.addInitScript('window.__name = fn => fn');
      await page.route('**/*', route => route.fulfill({
        contentType: 'text/html',
        body: route.request().url().endsWith('/widget')
          ? `<button onclick="this.setAttribute('aria-pressed','true');document.querySelector('section').hidden=false">My feedback</button>
             <section hidden data-feedback-list>${cards}<p>${page===web?'Original':'Different'}</p></section>`
          : '<main><h1>Domains</h1></main><iframe data-dock-app="feedback" src="/widget"></iframe>',
      }));
      await page.goto('http://127.0.0.1' + (page===web?'':prefix) + catalog.screens[destination]!.url);
    }
    const click = await transition(web,design,prefix,{
      destination, label:'My feedback', kind:'open', expectedState:'feedbackList',
      control:{name:'My feedback', role:'button', frame:'feedback'},
    },undefined,reports);
    assert.equal(click.web.status,'reached');
    assert.equal(click.design.status,'reached');
    assert.equal(click.passed,false);
    assert.ok(click.examples?.some(diff => diff.path.startsWith('feedback/')));
  } finally {
    await browser.close();
  }
});

test('same-address form evidence requires the local POST, redirect and successful document', () => {
  const post = {status:'no proven change',path:'/op',methods:['POST','GET'],requests:[303,200]};
  assert.ok(postedHere(post,'/op'));
  assert.ok(!postedHere(post,'/other'));
  assert.ok(!postedHere({...post,methods:['GET','GET']},'/op'));
  assert.ok(!postedHere({...post,requests:[303,403]},'/op'));
  assert.ok(!postedHere({...post,requests:[303,303,200]},'/op'));
  assert.ok(!postedHere({...post,status:'missing control'},'/op'));
});

test('shared Railway receipts require the correct consumed review intent and both approved trees', () => {
  const first='dashboard-teams-workspace-connections-railway-token-discovery-connected-eed969d3';
  const repair='managed-app-hosting-restored';
  const screens=[first,repair];
  assert.ok(railwayReceipt(first,'connect',screens,screens));
  assert.ok(railwayReceipt(repair,'replace',screens,screens));
  assert.ok(!railwayReceipt(first,'replace',screens,screens));
  assert.ok(!railwayReceipt(repair,'connect',screens,screens));
  assert.ok(!railwayReceipt(first,'connect',screens,[first]));
  assert.ok(!railwayReceipt(first,'connect',screens,[first,first]));
  assert.ok(!railwayReceipt(first,'connect',[...screens,'other'],screens));
});

test('checkout waits for the streamed order document and submits exactly once', async () => {
  const {createServer}=await import('node:http');
  let posts=0;
  let complete: (()=>void)|undefined;
  const server=createServer((req,res)=>{
    if (req.url==='/confirm' && req.method==='POST') {
      posts++;
      res.writeHead(303,{location:'/order'}).end();
    } else if (req.url==='/order') {
      res.writeHead(200,{'content-type':'text/html'});
      res.write('<main>Order pending<!--'+' '.repeat(4096)+'-->');
      complete=()=>res.end('<p>Verifying payment</p></main>');
    } else if (req.url==='/') {
      res.writeHead(200,{'content-type':'text/html'}).end('<form method="post" action="/confirm"><button>Confirm payment</button></form>');
    } else res.writeHead(404).end();
  });
  const browser=await chromium.launch();
  try {
    await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
    const address=server.address();
    assert.ok(address && typeof address==='object');
    const page=await browser.newPage();
    await page.goto('http://127.0.0.1:'+address.port+'/');
    let finished=false;
    const submit=paymentDocument(page,page.getByRole('button')).then(()=>{finished=true});
    await page.getByText('Order pending').waitFor({timeout:3000});
    assert.equal(finished,false);
    assert.ok(complete);
    complete();
    await submit;
    assert.equal(posts,1);
    assert.ok(await page.getByText('Verifying payment',{exact:true}).isVisible());
  } finally {
    server.closeAllConnections();
    server.close();
    await browser.close();
  }
});

test('a filtered deployment return requires both list reads and the intervening approval',()=>{
  const target='dashboard-teams-product-engineering-deployments-studio-web-staging-verified-aaa9e7c6';
  const list=catalog.screens[target]!.url!;
  const read='GET listDeployments 200  appId,environment,limit';
  const web=[read,'POST approvePlan 200 digest ','POST applyPlan 202 approvalId,digest ',read];
  const edge={
    action:{label:'Redeploy',destination:target,kind:'submit',returnAfterRedeploy:true},
    errors:[],contracts:{web,design:web.slice()},
    result:{passed:true,differences:0,web:{status:'reached'},design:{status:'reached'},
      visited:['/dashboard/changes/redeploy-studio-web-staging?'+new URLSearchParams({from:list}),list],
      destinationAudit:{beforeHashes:['before','before'],matches:[target],theme:['light','light'],width:[1440,1440],hashes:['after','after']}},
  } as Parameters<typeof accepted>[0];
  assert.equal(accepted(edge),true);
  for(const design of [web.slice(1),web.slice(0,-1),[read,web[2]!,read],[...web,read]])
    assert.equal(accepted({...edge,contracts:{web,design}}),false);
});

test('authenticated public visits require approved content on both pages and a real denial for revocation',async()=>{
  const {publicBodies}=await import('./public-body.ts');
  const action=catalog.screens['dashboard-ee4d911e']!.actions!.find(a=>a.revokeMembership)!;
  const pin=publicBodies[action.destination]!;
  const trace=['GET resolveTeam 404  '];
  const contracts={web:trace,design:trace};
  const outcome={status:'reached',methods:['GET'],requests:[404],path:'/dashboard/teams/design-studio'};
  const publicEvidence={entry:pin.entry,bodies:[pin.body,pin.body],hashes:['a'.repeat(64),'a'.repeat(64)]};
  const result={web:outcome,design:outcome,passed:true,differences:0,publicEvidence};
  const edge={action,errors:[],contracts,result};
  assert.ok(accepted(edge));
  assert.ok(!accepted({...edge,contracts:{web:trace,design:['GET resolveTeam 200  ']}}));
  for (const change of [{entry:'other'},{bodies:[pin.body,'other']},{hashes:['a','b']}])
    assert.ok(!accepted({...edge,result:{...result,publicEvidence:{...publicEvidence,...change}}}));
});

test('workspace approval evidence only joins the exact reviewed launch pair',async()=>{
  const {workspacePair,workspaceProof}=await import('./workspace-plan.ts');
  const {world}=await import('../../../fixtures/entities/world.ts');
  const {startLaunch}=await import('../../../fixtures/operations/launch.ts');
  const pair=['dashboard-teams-fractalsynapse-spokes-new-integration-launch-verified-9223346d',
    'dashboard-teams-fractalsynapse-spokes-product-engineering-integration-launch-verified-37ef99c3'];
  assert.ok(workspacePair('apply',pair[0]!,pair));
  assert.ok(!workspacePair('create',pair[0]!,pair));
  assert.ok(!workspacePair('apply',pair[1]!,pair));
  assert.ok(!workspacePair('apply',pair[0]!,pair.slice(1)));
  assert.ok(!workspacePair('apply',pair[0]!,[...pair,'other']));
  const review=world('launch-review','http://127.0.0.1');
  startLaunch(review);
  assert.ok(workspaceProof(review,'create'));
  assert.ok(!workspaceProof(review,'apply'));
  assert.ok(!workspaceProof(review,'update'));
  review.change!.plan.proposed!.digest='sha256:'+'0'.repeat(64);
  assert.ok(!workspaceProof(review,'create'));
  const update=world('launch-update','http://127.0.0.1');
  startLaunch(update);
  assert.ok(workspaceProof(update,'update'));
  update.change!.plan.scope.spokeId='other';
  assert.ok(!workspaceProof(update,'update'));
});

test('setup submissions require independent writes and readback on both sides',()=>{
  for (const [id,step,trace] of [
    ['dashboard-setup-secret-storage-ebe17d61','initialize',[
      'POST runVaultRecovery 202 action,encryptedHandoff ','GET getOperation 202  ','GET getSetup 200  ','GET getVault 200  ']],
    ['dashboard-setup-recovery-file-c0de875b','unlock',[
      'GET downloadVaultRecovery 200  ','POST runVaultRecovery 202 action,encryptedHandoff ','GET getOperation 202  ',
      'GET getSetup 200  ','GET getRegistry 200  ']],
    ['dashboard-setup-7a5facda','relay',[
      'PUT verifyMail 202 from,host,password,port,transport,username ','GET getOperation 202  ','GET getVault 200  ']],
    ['dashboard-setup-marketplace-blocked-55eaf581','retry',[
      'PUT setSetupChoice 200 marketplace,registry ','POST enrollMarketplace 202 enable,hubTeamId ',
      'GET getOperation 202  ','GET getSetup 200  ','GET getMarketplaceConnection 200  ','GET getRegistry 200  ']],
    ['dashboard-setup-workspace-services-505b9c0a','defer',[
      'PUT setSetupChoice 200 marketplace,registry ','GET getSetup 200  ','GET getMarketplaceConnection 200  ','GET getRegistry 200  ']],
  ] as const) {
    const web=trace.slice();
    const action=catalog.screens[id]!.actions!.find(a=>step==='relay'?a.verifyRelay:(a.vaultStep??a.setupChoice)===step)!;
    const edge={action,errors:[],contracts:{web,design:web.slice()},result:{
      passed:true,differences:0,web:{status:'reached'},design:{status:'reached'},
      visited:[...(step==='defer'?[]:['/dashboard/setup']),'setup:'+step],
      destinationAudit:{matches:[action.destination],theme:['light','light'],width:[1440,1440],hashes:['after','after']},
    }} as Parameters<typeof accepted>[0];
    assert.ok(accepted(edge));
    for(const i of web.keys()){
      const reduced=web.filter((_,j)=>i!==j);
      assert.ok(!accepted({...edge,contracts:{web,design:reduced}}));
      assert.ok(!accepted({...edge,contracts:{web:reduced,design:web}}));
    }
    assert.ok(!accepted({...edge,contracts:{web,design:[...web,web[0]!]}}));
  }
});

test('inspection requires hydrated theme choices and preserves ordinary disabled states',async()=>{
  const browser=await chromium.launch();
  try {
    const page=await browser.newPage();
    await page.addInitScript('window.__name = fn => fn');
    await page.route('**/*',route=>route.fulfill({contentType:'text/html',body:`
      <details class="theme-control"><summary>Theme</summary><button>System</button></details>
      <details class="theme-control"><summary>Theme</summary><button disabled>Light</button></details>
      <button disabled>Submit</button>`}));
    await page.goto('http://127.0.0.1/');
    await assert.rejects(inspect(page,''),/Timeout.*exceeded/);
    await page.locator('.theme-control button:disabled').evaluate(node=>node.removeAttribute('disabled'));
    const result=await inspect(page,'');
    assert.equal(Object.values(result.nodes).filter(n=>n.controls.includes('disabled=')).length,1);
  } finally {
    await browser.close();
  }
});

test('a release picker requires guest handoffs and authorized workspace reads on both sides',()=>{
  const path='/marketplace/starter-web/releases/0.1.0/deploy';
  const login='/sign-in?'+new URLSearchParams({next:path});
  const result={status:'reached',path,requests:[200]};
  const trace=['GET getPlatformRelease 200  ','GET listTeams 200  limit','GET listSpokes 200  limit'];
  const edge={
    action:{...action,hubRelease:'starter-web/0.1.0' as const,label:'Deploy',destination:'marketplace-starter-web-releases-0-1-0-deploy-f6c59171'},
    errors:[],contracts:{web:trace,design:trace},
    result:{web:result,design:result,passed:true,differences:0,visited:['web:guest:303:'+login,'design:guest:303:'+login]},
  };
  assert.ok(accepted(edge));
  assert.ok(!accepted({...edge,result:{...edge.result,visited:[]}}));
  assert.ok(!accepted({...edge,contracts:{web:trace,design:trace.slice(0,2)}}));
  assert.ok(!accepted({...edge,result:{...edge.result,web:{...result,requests:[303,200]}}}));
});

test('managed deployments must cross the hub, private dashboard and team review before reopening the acquired app',()=>{
  const path='/dashboard/teams/product-engineering/apps/research-library';
  const env=path+'/environments/production';
  const picker='/marketplace/treeseed/releases/treeseed-0.1.0/deploy';
  const login='/sign-in?'+new URLSearchParams({next:picker});
  const visits=['web:guest:303:'+login,'design:guest:303:'+login,picker,
    '/dashboard?listing=treeseed&release=treeseed-0.1.0',
    '/dashboard/teams/product-engineering/marketplace?listing=treeseed&release=treeseed-0.1.0',
    'dashboard-teams-product-engineering-apps-510aa6c7',path,env,env+'/configuration'];
  const result={status:'reached',path:env+'/configuration',requests:[200]};
  const trace=['GET getPlatformRelease 200  ','GET listTeams 200  limit','GET listSpokes 200  limit',
    'GET getPlatformRelease 200  ','GET resolveApp 200  ','GET getAppReleaseRecipe 200  definitionDigest'];
  const edge={
    action:{...action,hubRelease:'treeseed/0.1.0' as const,label:'Deploy',destination:'managed-app-install'},
    errors:[],contracts:{web:trace,design:trace},
    result:{web:result,design:result,passed:true,differences:0,visited:visits},
  };
  assert.ok(accepted(edge));
  for (const index of visits.keys())
    assert.ok(!accepted({...edge,result:{...edge.result,visited:visits.filter((_,i)=>index!==i)}}));
  assert.ok(!accepted({...edge,contracts:{web:trace,design:trace.slice(0,-1)}}));
  assert.ok(!accepted({...edge,contracts:{web:trace.filter((_,i)=>i!==3),design:trace}}));
  assert.ok(!accepted({...edge,action:{...edge.action,destination:'managed-app-provider-configure'}}));
});

test('integration destinations recheck ownership and installation on both gateways without writes',()=>{
  const action=catalog.screens['marketplace-integrations-cloudflare-store-listing-518dd2ba']!.actions![0]!;
  assert.ok(action.integrationOwner);
  const side={status:'reached',path:'/integrations/cloudflare',requests:[200]};
  const result={web:side,design:side,passed:true,differences:0};
  const reads=['GET getIntegration 200  ','GET listIntegrationPackageReleases 200  limit',
    'GET listTeams 200  limit','GET getInstallation 200  '];
  const trace=[...reads,...reads];
  const check=(web:string[],design:string[])=>accepted({action,errors:[],result,contracts:{web,design}});
  assert.ok(check(trace,trace));
  assert.ok(!check(trace,reads));
  assert.ok(!check(trace.slice(0,-1),trace));
  assert.ok(!check(trace,[...trace,'POST activateIntegration 200  ']));
});

test('worker verification requires one approval, application and all three poll and document pairs',()=>{
  const action=catalog.screens['dashboard-teams-workspace-apps-starter-worker-environments-staging-lifecycle-integration-backup-review-9afb2d48']!.actions![0]!;
  const side={status:'reached',heading:'Checkpoint verified',path:'/dashboard/operations/worker-backed-up',requests:[303,200,200,200,200]};
  const result={web:side,design:side,passed:true,differences:0};
  const trace=['GET getPlan 200  ','POST approvePlan 200 digest ','POST applyPlan 202 approvalId,digest ',
    ...Array<string>(7).fill('GET getOperation 202  ')];
  const check=(web:string[],design:string[])=>accepted({action,errors:[],result,contracts:{web,design}});
  assert.ok(check(trace,trace));
  assert.ok(!check(trace.slice(0,-1),trace));
  assert.ok(!check(trace,trace.filter(line=>!line.includes('approvePlan'))));
  assert.ok(!check(trace,[...trace,trace[2]!]));
});

test('a connected setup return requires a fresh local setup read without an enrollment mutation',()=>{
  const action=catalog.screens['dashboard-setup-marketplace-connected-779343f2']!.actions![0]!;
  const side={status:'reached',heading:'Your workspaces',path:'/dashboard',requests:[200]};
  const result={web:side,design:side,passed:true,differences:0,visited:['/dashboard/setup']};
  const trace=['GET getSetup 200  ','GET getMarketplaceConnection 200  ','GET getRegistry 200  ',
    'GET getSetup 200  ','GET listTeams 200  limit','GET getInstallation 200  '];
  const check=(web:string[],design:string[])=>accepted({action,errors:[],result,contracts:{web,design}});
  assert.ok(check(trace,trace));
  assert.ok(!check(trace,trace.filter((_,i)=>i!==3)));
  assert.ok(!check([...trace,'POST enrollMarketplace 202 enable,hubTeamId '],trace));
  result.visited=[];
  assert.ok(!check(trace,trace));
});

test('both dock documents must prove the exact upload and submission on the indexed host',()=>{
  const source='report-files';
  const action=Object.values(catalog.screens).flatMap(s=>s.actions??[]).find(a=>a.dockStep===source)!;
  const path='/dashboard/teams/product-engineering/apps/studio-workbench/environments/staging/domains';
  const dock={source,target:'report-sent',name:'Send feedback',requests:[200,200],files:[],screenshot:false} as const;
  const proof=(requests:number[],host=path)=>({status:'reached',path:host,dock:{...dock,requests,files:[]}});
  const correct=proof([200,200]);
  const check=(web:typeof correct,design:typeof correct)=>accepted({action,errors:[],result:{web,design,passed:true,differences:0}});
  assert.ok(check(correct,correct));
  for (const invalid of [proof([200]),proof([503,200]),proof([200,200,200]),proof([200,200],'/other/domains')]) {
    assert.ok(!check(invalid,correct));
    assert.ok(!check(correct,invalid));
    assert.ok(!check(invalid,invalid));
  }
});

test('a new proposal owner needs one creation, the correct proposal read and its approved public content',async()=>{
  const {publicBodies}=await import('./public-body.ts');
  const action=catalog.screens['dashboard-create-team-team-credits-draft-06a700bf']!.actions![0]!;
  const pin=publicBodies[action.destination]!;
  const web=['POST createTeam 201 displayName,slug ','GET getProposal 200  ','GET listProposalRevisions 200  '];
  const outcome={status:'reached',methods:['POST','GET'],requests:[303,200],path:'/proposals/guided-custom-domains'};
  const publicEvidence={entry:pin.entry,bodies:[pin.body,pin.body],hashes:['a'.repeat(64),'a'.repeat(64)]};
  const result={web:outcome,design:outcome,passed:true,differences:0,publicEvidence};
  const edge={action,errors:[],contracts:{web,design:web},result};
  assert.ok(accepted(edge));
  for(const design of [web.slice(1),web.slice(0,-1),[web[0]!,...web],[...web,'POST saveTeamPriorities 200  ']])
    assert.ok(!accepted({...edge,contracts:{web,design}}));
  assert.ok(!accepted({...edge,result:{...result,publicEvidence:{...publicEvidence,bodies:['other','other']}}}));
});

test('workspace removal permits concurrent reads only within the same document',()=>{
  const job='GET getOperation 202  ', plan='GET getPlan 200  ', spoke='GET getSpoke 200  ';
  const trace=[job,spoke,plan,job,job,plan,spoke,job,job,spoke,plan];
  assert.ok(removalReads(trace));
  assert.ok(!removalReads(trace.slice(1)));
  assert.ok(!removalReads([...trace,job]));
  assert.ok(!removalReads([...trace,'POST applyPlan 202 approvalId,digest ']));
  assert.ok(!removalReads([job,spoke,job,plan,...trace.slice(4)]));
  assert.ok(!removalReads([job,plan,plan,...trace.slice(3)]));
});

test('identical package receipts require the exact entry path, version and single validation write',()=>{
  const source='dashboard-teams-workspace-marketplace-integrations-storefront-spoke-2c5b0e5e';
  const action=catalog.screens[source]!.actions!.find(a=>a.label==='Add from npm')!;
  const twin='dashboard-teams-workspace-marketplace-integrations-storefront-import-validated-6b371c5a';
  const visit={status:'reached',entry:'integrations' as const,path:catalog.screens[action.destination]!.url!,
    requests:[200,200],methods:['GET','POST']};
  const trace=['POST validateIntegrationPackage 201 package,version '];
  const result={web:visit,design:visit,passed:true,differences:0,visited:[source,action.validatePackage!],
    destinationAudit:{matches:[action.destination,twin],hashes:['abc','abc'],width:[1440,1440],theme:['light','light']}};
  const edge={action,errors:[],result,contracts:{web:trace,design:trace}};
  assert.ok(accepted(edge));
  assert.ok(!accepted({...edge,action:{...action,destination:twin}}));
  assert.ok(!accepted({...edge,result:{...result,visited:[source,'@northline/dns@0.8.0']}}));
  assert.ok(!accepted({...edge,contracts:{web:trace,design:[...trace,...trace]}}));
  assert.ok(!accepted({...edge,result:{...result,destinationAudit:{...result.destinationAudit,matches:[action.destination]}}}));
});

test('exact links require a single read-only arrival at the indexed state on both sides', () => {
  const source=catalog.screens['proposals-team-credits-draft-8eec0ae3']!;
  const action=source.actions!.find(a=>a.exactLink)!;
  const path=catalog.screens[action.destination]!.url!;
  const side={status:'reached',path,requests:[200],methods:['GET'],link:action.control!.name};
  const destinationAudit={matches:[action.destination],beforeHashes:['a','a'],hashes:['b','b'],width:[1440,1440],theme:['light dark','light dark']};
  const result={web:side,design:side,destinationAudit,passed:true,differences:0};
  const edge={action,result,contracts:{web:['GET getProposal 200'],design:['GET getProposal 200']},errors:[]};
  assert.ok(accepted(edge));
  assert.ok(!accepted({...edge,contracts:{...edge.contracts,web:['POST updateProposal 200']}}));
  for (const change of [{path:'/'},{methods:['POST']},{requests:[302,200]},{link:'Other'}])
    assert.ok(!accepted({...edge,result:{...result,design:{...side,...change}}}));
  for (const change of [{matches:[action.destination,'other']},{beforeHashes:['a','c']},{hashes:['b','c']}])
    assert.ok(!accepted({...edge,result:{...result,destinationAudit:{...destinationAudit,...change}}}));
});

test('app-only registration requires a member role review, approval, application and final policy read in each lane',()=>{
  const action=catalog.screens['dashboard-teams-product-engineering-apps-workbench-environments-staging-configuration-app-access-acd48ad1']!
    .actions!.find(a=>a.settingReview==='registration')!;
  const path=catalog.screens[action.destination]!.url!;
  const side={status:'reached',path,review:'app-1-change_enrollment',requests:[303,200,303,200,200],methods:['POST','GET','POST','GET','GET']};
  const destinationAudit={matches:[action.destination],beforeHashes:['a','a'],hashes:['b','b'],width:[1440,1440],theme:['light dark','light dark']};
  const config='GET getConfiguration 200  ',access='GET getAppAccess 200  ',plan='GET getPlan 200  ';
  const trace=[config,access,config,access,'POST planAppAccessChange 201 action,defaultRole,mode ',plan,'GET getOperation 404  ',plan,
    'POST approvePlan 200 digest ','POST applyPlan 202 approvalId,digest ','GET getOperation 202  ',plan,config,access];
  const result={web:side,design:side,destinationAudit,passed:true,differences:0};
  const edge={action,result,contracts:{web:trace,design:trace},errors:[]};
  assert.ok(accepted(edge));
  for (const lane of ['web','design']) for (const index of trace.keys())
    assert.ok(!accepted({...edge,contracts:{...edge.contracts,[lane]:trace.toSpliced(index,1)}}));
});

test('credit draft evidence binds both reporter IDs and rejects early reservation or mismatched amounts',()=>{
  const action=Object.values(catalog.screens).flatMap(s=>s.actions??[]).find(a=>a.creditDraft==='choose')!;
  const path='/dashboard/teams/product-engineering/apps/studio-workbench/environments/staging/domains';
  const proof=(record:string)=>({status:'reached',path,draft:{
    source:'report-after-send' as const,target:'report-choose' as const,before:1 as 1|2,amount:2,record,
    requests:[] as string[],state:'received',pending:false,
  }});
  const web=proof('00000000-0000-4000-8000-000000001047');
  const design=proof('pf-1047');
  const check=(left=web,right=design)=>accepted({action,errors:[],contracts:{web:[],design:[]},
    result:{web:left,design:right,passed:true,differences:0}});
  assert.ok(check());
  assert.ok(!check(design,web));
  for (const change of [{amount:3},{before:2 as const},{state:'proposed'},{requests:['priority']},{pending:true},{record:'pf-1040'}]) {
    assert.ok(!check({...web,draft:{...web.draft,...change}}));
    assert.ok(!check(web,{...design,draft:{...design.draft,...change}}));
  }
});

test('combined attachment proof requires the approved screenshot and original file in both documents',()=>{
  const action=Object.values(catalog.screens).flatMap(s=>s.actions??[]).find(a=>a.dockEntry==='together')!;
  const path='/dashboard/teams/product-engineering/apps/studio-workbench/environments/staging/domains';
  const entry={source:'report-files' as const,target:'report-dock-attachment' as const,name:'Capture page' as const,
    requests:[] as number[],reports:[] as string[],attached:true,file:true,preview:false};
  const side={status:'reached',path,entry};
  const check=(web=side,design=side)=>accepted({action,errors:[],contracts:{web:[],design:[]},
    result:{web,design,passed:true,differences:0}});
  assert.ok(check());
  for (const change of [{attached:false},{file:false},{preview:true},{requests:[200]}]) {
    const invalid={...side,entry:{...entry,...change}};
    assert.ok(!check(invalid,side));
    assert.ok(!check(side,invalid));
    assert.ok(!check(invalid,invalid));
  }
});

test('failed feedback upload requires one interruption and an intact DNS attachment on both sides',()=>{
  const action=Object.values(catalog.screens).flatMap(s=>s.actions??[]).find(a=>a.dockCondition==='upload-retry')!;
  const path='/dashboard/teams/product-engineering/apps/studio-workbench/environments/staging/domains';
  const proof={status:'reached',path,condition:{target:'report-upload-retry',requests:['session:200','upload:503'],
    draft:true,attachment:true,screenshot:false}};
  const check=(web=proof,design=proof)=>accepted({action,errors:[],contracts:{web:[],design:[]},
    result:{web,design,passed:true,differences:0}});
  assert.ok(check());
  for (const delta of [{draft:false},{attachment:false},{requests:['session:200','upload:503','upload:200']},
    {requests:['session:200','submit:503']},{target:'report-failed'}]) {
    const invalid={...proof,condition:{...proof.condition,...delta}};
    assert.ok(!check(invalid));
    assert.ok(!check(proof,invalid));
  }
});

test('review link comparison binds exactly one credit review to its own hub',async()=>{
  const {bindReviewLink,creditPath}=await import('./funding.ts');
  const hub='http://127.0.0.1:4131';
  const tree=(base:string)=>({aria:'- link "Open credit review":\n  - /url: '+base+creditPath,
    nodes:{link:{controls:'href='+base+creditPath},other:{controls:'href='+hub+'/other'}}});
  const web=tree(hub),design=tree('');
  assert.throws(()=>bindReviewLink(tree(hub),hub+'1'));
  assert.throws(()=>bindReviewLink({...web,aria:design.aria},hub));
  assert.throws(()=>bindReviewLink({...web,nodes:{...web.nodes,copy:web.nodes.link}},hub));
  bindReviewLink(web,hub);
  bindReviewLink(design,'');
  assert.deepEqual(web,design);
  assert.equal(web.nodes.other.controls,'href='+hub+'/other');
});

test('proposal consolidation conserves Harbor allocations and distinguishes the receipt from a bookmark',async()=>{
  const {world}=await import('../../../fixtures/entities/world.ts');
  const {ballotMessage,mergeReceipt}=await import('../../../fixtures/runtime/ballot-mail.ts');
  const before=world('priorities-before-merge','http://localhost');
  const after=world('priorities-merge-result','http://localhost');
  const bookmark=world('priorities-merged','http://localhost');
  const message=()=>ballotMessage(before,after,'merge-result','');
  assert.equal(message().status,200);
  assert.equal(ballotMessage(before,bookmark,'merge-result','').status,409);
  const saved=await ballotMessage(before,bookmark,'merged','').text();
  assert.ok(saved.includes(mergeReceipt('merged')) && !saved.includes(mergeReceipt('merge-result')));
  after.priorities.allocations.set('guided-custom-domains',8);
  assert.equal(message().status,409);
  after.priorities.allocations.set('guided-custom-domains',9);
  before.priorities.allocations.delete('keep-dns-verification-status');
  assert.equal(message().status,409);
  before.priorities.allocations.set('keep-dns-verification-status',4);
  assert.equal(message().status,200);
  after.commerce.budget.usable++;
  assert.equal(message().status,409);
});

test('billing notifications preserve the owner, period, funding and renewal decision',async()=>{
  const {world}=await import('../../../fixtures/entities/world.ts');
  const {billingMessage,billingMail}=await import('../../../fixtures/runtime/billing-mail.ts');
  const hub=world('hub','http://localhost');
  for (const key of Object.keys(billingMail) as (keyof typeof billingMail)[]) {
    const statement=world(billingMail[key].scenario,'http://localhost');
    const read=()=>billingMessage(hub,statement,key,'');
    assert.equal(read().status,200,key);
    const {budget,subscriptions,teamId}=statement.commerce;
    budget.usable++;
    assert.equal(read().status,409,key);
    budget.usable--;
    const subscription=subscriptions[0];
    if (subscription) {
      subscription.nextCapacity++;
      assert.equal(read().status,409,key);
      subscription.nextCapacity--;
    }
    assert.equal(read().status,200,key);
    statement.teams=statement.teams.filter(t=>t.id!==teamId);
    assert.equal(read().status,409,key);
  }
});
