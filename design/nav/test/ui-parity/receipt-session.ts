import assert from 'node:assert/strict';
import type {Page} from '@playwright/test';
import {identityAsset,identityPage} from '../../src/server/identity.ts';
import {handle} from './host.ts';
import {compare,inspect} from './inspect.ts';
import {catalog} from '../../../viewer/catalog/index.ts';
import {buyerSource,receiptEvents} from '../../../fixtures/operations/editions.ts';

// An owner opens a private receipt from a signed-out browser. The product
// gateway owns the challenge, while the issuer and session issuance stay local.
export async function receiptSession(web:Page,nav:Page,prefix:string,destination:()=>string|undefined) {
  const {path,label}=receiptEvents.login;
  const receipt=catalog.screens[buyerSource('login')]!.url!;
  assert.equal(path,receipt+'?authenticate=1');
  const origin=new URL(web.url()).origin;
  const design=new URL(nav.url()).origin+prefix;
  const initial=await Promise.all([inspect(web,''),inspect(nav,prefix)]);
  assert.deepEqual(compare(initial[0],initial[1]),[]);
  await web.context().clearCookies({name:'platfolio-session'});
  let challenge=0;
  await web.route(origin+'/identity-assets/**',async route=>{
    const response=await identityAsset(new URL(route.request().url()).pathname.slice(17));
    await route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())});
  });
  await web.route(url=>url.href===origin+receipt,async route=>{
    const response=await route.fetch({maxRedirects:0});
    challenge=response.status();
    const auth=response.headers().location;
    if (challenge!==303 || !auth || !new URL(auth).pathname.endsWith('/protocol/openid-connect/auth') ||
        destination()!==receipt) return route.fulfill({status:409,body:'Missing private receipt challenge'});
    const local=identityPage('/sign-in','',false,'',true,receipt);
    return route.fulfill({status:200,contentType:'text/html',body:await local.text()});
  },{times:1});
  async function open(page:Page,base:string,linkPath:string) {
    assert.equal(page.url(),base+receipt);
    const message=await page.goto(base+'/fixtures/receipt-event?event=login');
    assert.equal(message?.status(),200);
    assert.equal(message.request().redirectedFrom(),null);
    for (const text of ['Product Engineering','To adrian@studio.example','PF-1048 · Field Notes 0.2.1 · Local access required'])
      assert.ok(await page.getByText(text,{exact:true}).isVisible(),text);
    const link=page.getByRole('link',{name:label,exact:true});
    assert.equal(await link.getAttribute('href'),(base===origin?'':prefix)+linkPath);
    const [login]=await Promise.all([page.waitForNavigation({waitUntil:'load'}),link.click()]);
    assert.equal(login?.status(),200);
    assert.equal(page.url(),base+linkPath);
    assert.ok(await page.locator('#kc-login').isVisible());
    assert.equal(await page.locator('[data-region=scope]').count(),0);
    assert.equal(await page.locator('#username').inputValue(),'');
    assert.equal(await page.locator('#password').inputValue(),'');
    return [message.status(),login.status()];
  }
  const a=await open(web,origin,receipt);
  const b=await open(nav,design,path);
  assert.equal(challenge,303);
  assert.equal(destination(),receipt);
  assert.deepEqual(compare(await inspect(web,''),await inspect(nav,prefix)),[]);
  // Restore only the original synthetic owner session on explicit local login.
  await web.context().addCookies([{name:'platfolio-session',value:handle,url:origin}]);
  async function resume(page:Page,base:string,requests:number[]) {
    const [response]=await Promise.all([page.waitForNavigation({waitUntil:'load'}),page.locator('#kc-login').click()]);
    assert.equal(response?.status(),200);
    assert.equal(response.request().method(),'GET');
    assert.equal(response.request().redirectedFrom(),null);
    assert.equal(page.url(),base+receipt);
    assert.ok(await page.getByRole('link',{name:'Back to acquisitions',exact:true}).isVisible());
    return {status:'reached',path,requests:[...requests,response.status()],methods:['GET','GET','GET']};
  }
  const results=await Promise.all([resume(web,origin,a),resume(nav,design,b)]);
  const final=await Promise.all([inspect(web,''),inspect(nav,prefix)]);
  assert.deepEqual(final,initial);
  return {web:results[0],design:results[1],passed:true,differences:0,examples:[],
    visited:[buyerSource('login'),'PF-1048:private-link','gateway:303','issuer:private','session:adrian',receipt]};
}
