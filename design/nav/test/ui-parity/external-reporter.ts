import assert from 'node:assert/strict';
import type {BrowserContext} from '@playwright/test';
import {createServer} from 'node:http';
import {listen} from '../server.ts';
import {ReporterGrant} from '../../../fixtures/operations/external-feedback.ts';
import {inspect,compare} from './inspect.ts';
import {lane,handle} from './host.ts';

const hostPath='/external/starter-web/domains';
const formPath='/feedback-connect';
const widgetPath='/embed/support/platfolio/submit';
const endpoint='/embed/support/platfolio/transport';
const external='embed-support-starter-web-submit-team-credits-draft-9bb12fc2';
const consent='feedback-connect-preview';

// Stand-in for the third party only. Both documents inside the handoff (the
// cross-origin widget and the consent popup) come from the assembled gateways.
async function exercise(ctx:BrowserContext,hub:string,intake:string,prefix:string,approve:boolean,reporterOrigin:string,invitation:boolean) {
  const address=reporterOrigin+hostPath+(prefix?'?adapter=design':'');
  const attempts:string[]=[];
  const unexpected:string[]=[];
  const responses:string[]=[];
  const invitationRequests:number[]=[];
  ctx.on('response',r=>{
    if (invitation && r.request().isNavigationRequest() && r.request().method()==='GET' &&
        [reporterOrigin+'/invitation',address,intake+prefix+widgetPath+'?origin='+encodeURIComponent(reporterOrigin)].includes(r.url()))
      invitationRequests.push(r.status());
    if (r.request().method()==='POST') responses.push(new URL(r.url()).pathname+' '+r.status());
  });
  await ctx.route('**/*',async route=>{
    const request=route.request();
    const url=new URL(request.url());
    if (invitation && url.href===reporterOrigin+'/invitation' && request.method()==='GET')
      return route.fulfill({status:200,contentType:'text/html',body:'<!doctype html><html lang="en"><title>Starter Web</title>'+
        '<main><h1>Starter Web · Domains</h1><p>To adrian@studio.example</p><p>Report a problem to Platfolio</p>'+
        '<a href="'+address+'">Open the Starter Web reporter invitation</a></main></html>'});
    if(url.href===address && request.method()==='GET')
      return route.continue();
    if (url.origin===reporterOrigin) return route.abort();
    if ([hub,intake].includes(url.origin)) {
      if (request.method()!=='GET') attempts.push(request.method()+' '+url.pathname.replace(prefix,''));
      if (prefix && url.pathname===formPath && request.method()==='GET')
        return route.fulfill({status:302,headers:{location:hub+prefix+formPath+url.search}});
      return route.continue();
    }
    unexpected.push(url.origin);
    return route.abort();
  });
  if (!prefix) await ctx.addCookies([{name:'platfolio-session',value:handle,url:hub}]);
  const page=await ctx.newPage();
  page.setDefaultTimeout(5000);
  if (invitation) {
    const mail=await page.goto(reporterOrigin+'/invitation');
    assert.equal(mail?.status(),200);
    assert.equal(mail?.request().redirectedFrom(),null);
    assert.ok(await page.getByText('To adrian@studio.example',{exact:true}).isVisible());
    const link=page.getByRole('link',{name:'Open the Starter Web reporter invitation',exact:true});
    assert.equal(await link.getAttribute('href'),address);
    const [opened]=await Promise.all([page.waitForNavigation({waitUntil:'load'}),link.click()]);
    assert.equal(opened?.request().method(),'GET');
    assert.equal(opened?.request().redirectedFrom(),null);
    assert.equal(opened?.status(),200);
    assert.equal(page.url(),address);
    assert.ok(await page.getByRole('heading',{name:'Starter Web / Domains',exact:true}).isVisible());
  } else await page.goto(address);
  const frame=page.frameLocator('iframe');
  const connect=frame.getByRole('button',{name:'Connect to Platfolio',exact:true});
  await connect.waitFor();
  const send=frame.locator('form button[type=submit]');
  assert.ok(await send.isDisabled());
  const document=await page.locator('iframe').elementHandle().then(el=>el!.contentFrame());
  assert.ok(document);
  const initial=await inspect(document,prefix);
  if (invitation) {
    assert.equal(document.url(),intake+prefix+widgetPath+'?origin='+encodeURIComponent(reporterOrigin));
    assert.deepEqual(attempts,[]);
    assert.deepEqual(responses,[]);
    assert.deepEqual(unexpected,[]);
    assert.equal(await frame.locator('textarea').inputValue(),'');
    assert.ok(await connect.isEnabled());
    assert.deepEqual(invitationRequests,[200,200,200]);
    return {requests:invitationRequests,samples:[initial]};
  }
  const [popup,entry]=await Promise.all([ctx.waitForEvent('page',{timeout:5000}),
    ctx.waitForEvent('response',{timeout:5000,predicate:r=>new URL(r.url()).pathname===prefix+formPath && r.request().isNavigationRequest()}),
    connect.click()]);
  assert.equal(entry.status(),200);
  const requests=[entry.status()];
  popup.setDefaultTimeout(5000);
  await popup.waitForLoadState('load');
  const target=new URL(popup.url());
  assert.equal(target.origin+target.pathname,hub+prefix+formPath);
  const form=popup.locator('main form');
  for (const [key,value] of [['project','platfolio'],['origin',reporterOrigin],['nonce',target.searchParams.get('nonce')],
      ['frameNonce',target.searchParams.get('frameNonce')]] as const) {
    assert.ok(value);
    assert.equal(await form.locator('[name='+key+']').inputValue(),value,'Consent field '+key);
  }
  assert.notEqual(target.searchParams.get('nonce'),target.searchParams.get('frameNonce'));
  const submit=form.getByRole('button',{name:'Connect feedback',exact:true});
  assert.ok(await submit.isEnabled());
  assert.deepEqual(attempts,[]);
  const review=await inspect(popup,prefix);
  if (approve) {
    const [response,decision]=await Promise.all([
      page.waitForResponse(r=>new URL(r.url()).pathname===prefix+endpoint),
      popup.waitForResponse(r=>r.request().method()==='POST' && r.request().isNavigationRequest()),
      popup.waitForEvent('close'),submit.click(),
    ]).catch(async error=>{
      const state=popup.isClosed()?'closed':await popup.locator('main').innerText({timeout:1000}).catch(()=>'no document');
      throw Error('Reporter handoff '+JSON.stringify({attempts,responses,state:state.slice(0,130)})+' '+String(error));
    });
    requests.push(decision.status(),response.status());
    assert.equal(decision.status(),200,"Consent POST "+decision.status());
    assert.equal(response.status(),200,"Session POST "+response.status());
    const input=response.request().postDataJSON();
    assert.deepEqual(input,{action:'session',issuer:'hub',origin:reporterOrigin,frameNonce:target.searchParams.get('frameNonce')});
    await frame.locator('form button[type=submit]:enabled').waitFor();
    assert.equal(await frame.locator('textarea').inputValue(),'',"Unexpected draft");
    assert.equal(await connect.isVisible(),false,"Connect still visible");
    assert.deepEqual(attempts,['POST '+formPath,'POST '+endpoint]);
  } else await popup.close();
  assert.equal(page.url(),address);
  assert.deepEqual(unexpected,[]);
  return {requests,samples:[initial,review,await inspect(document,prefix)]};
}

export async function externalReporter(live:BrowserContext,preview:BrowserContext,design:string,approve:boolean,invitation=false) {
  const sources=new Map<string,string>();
  const host=createServer((request,response)=>{
    const src=sources.get(request.url!);
    if (!src || request.method!=='GET') return response.writeHead(404).end();
    response.writeHead(200,{'content-type':'text/html','cache-control':'no-store'}).end(
      '<main><h1>Starter Web / Domains</h1><iframe title="Feedback" width="420" height="620" src="'+src+'"></iframe></main>');
  });
  const address=await listen(host);
  const grant=new ReporterGrant(address);
  const project:{grant:ReporterGrant;intake?:string}={grant};
  const hub=await lane(project);
  let intake:Awaited<ReturnType<typeof lane>>|undefined;
  try {
    const owner=await hub.prepare(consent,'connect-feedback',formPath);
    intake=await lane({grant,hub:owner.origin});
    const app=await intake.prepare(external,'report-external',widgetPath);
    assert.notEqual(app.origin,owner.origin);
    project.intake=app.origin;
    const prefix='/preview/'+owner.run.id+'/'+consent;
    const widget=widgetPath+'?origin='+encodeURIComponent(address);
    sources.set(hostPath,app.origin+widget);
    sources.set(hostPath+'?adapter=design',design+prefix+widget);
    const registered=await fetch(design+prefix+'/fixtures/reporter-origin',{
      method:'POST',headers:{origin:design},body:address,
    });
    assert.equal(registered.status,204);
    const pair=await Promise.allSettled([
      exercise(live,owner.origin,app.origin,'',approve,address,invitation),
      exercise(preview,design,design,prefix,approve,address,invitation),
    ]);
    const [web,nav]=pair;
    const failure=pair.flatMap((sample,i)=>sample.status==='rejected'?[(i?'design':'web')+' '+String(sample.reason).split('\n')[0]]:[]);
    if (web.status==='rejected'||nav.status==='rejected') throw Error(failure.join(' / '));
    assert.deepEqual(web.value.requests,nav.value.requests);
    const differences=web.value.samples.flatMap((sample,i)=>compare(sample,nav.value.samples[i]!));
    if (invitation) {
      assert.equal(approve,false);
      assert.equal(web.value.samples.length,1);
      assert.equal(nav.value.samples.length,1);
      const proof={status:'reached',path:hostPath,requests:web.value.requests,methods:['GET','GET','GET']};
      return {web:proof,design:{...proof,requests:nav.value.requests},visited:['studio-workbench:staging','starter-web:invitation',external,'consent-required'],
        differences:differences.length,examples:differences.slice(0,3),passed:differences.length===0};
    }
    const path=approve?hostPath:formPath;
    const proof={status:'reached',path,requests:web.value.requests,methods:approve?['GET','POST','POST']:['GET']};
    return {web:proof,design:{...proof},visited:[external,consent,...(approve?['hub-grant','empty-form']:[])],
      differences:differences.length,examples:differences.slice(0,3),passed:differences.length===0};
  } finally {
    host.close();
    intake?.stop();
    hub.stop();
  }
}
