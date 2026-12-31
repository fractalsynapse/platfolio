import type {Page} from '@playwright/test';
import type {World} from '../../../fixtures/entities/world.ts';
import {registryObservation,receiptPath,copyId,type Transfer} from '../../../fixtures/operations/registry-observation.ts';

export async function copyReceipt(page:Page,prefix:string,event:Transfer,world?:World) {
  const path=receiptPath(event);
  const origin=new URL(page.url()).origin;
  const start=origin+prefix+path;
  const job=origin+prefix+'/dashboard/operations/retain-'+copyId(event);
  const button=event==='recovered'?'Retry registry copy':'Sync to spoke registry';
  const submit=page.getByRole('button',{name:button,exact:true});
  const record=page.getByRole('complementary',{name:'Acquisition record'});
  const digest=await record.locator('code').allTextContents();
  if (page.url()!==start || !digest.includes(copyId(event)) || !digest.some(s=>/^sha256:[a-f0-9]{64}$/.test(s)) ||
      !await submit.isEnabled() || await page.locator('.receipt-readiness[data-ready="false"]').count()!==1)
    throw Error('Invalid registry receipt');
  const [response]=await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),submit.click({timeout:3000})]);
  const post=response?.request().redirectedFrom();
  if (response?.status()!==200 || response.request().method()!=='GET' || page.url()!==job ||
      post?.method()!=='POST' || post.url()!==start || post.redirectedFrom() || (await post.response())?.status()!==303 ||
      !await page.getByText('Applying',{exact:true}).isVisible()) throw Error('Missing registry transfer');
  const observed=prefix ? (await page.request.post(origin+prefix+'/events/receipt-copy',{
    headers:{origin},data:event,maxRedirects:0,timeout:5000})).status()===204 : world && registryObservation(world,event);
  if (!observed) throw Error('Unexpected registry observation');
  const failed=event==='private-denied' || event==='origin-down';
  const read=await page.reload({waitUntil:'load',timeout:5000});
  if (read?.status()!==200 || read.request().redirectedFrom() || page.url()!==job ||
      !await page.getByText(failed?'Blocked':'Verified',{exact:true}).first().isVisible())
    throw Error('Wrong registry outcome');
  const back=page.getByRole('navigation',{name:'Breadcrumb'}).getByRole('link',{name:'Acquisition receipt',exact:true});
  const [arrival]=await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),back.click({timeout:3000})]);
  if (arrival?.status()!==200 || arrival.request().redirectedFrom() || page.url()!==start ||
      JSON.stringify(await record.locator('code').allTextContents())!==JSON.stringify(digest) ||
      !await page.getByRole('button',{name:failed?'Retry registry copy':'Verify retained copy',exact:true}).isEnabled() ||
      await page.locator('.receipt-readiness[data-ready="'+(!failed)+'"]').count()!==1) throw Error('Lost original receipt');
  return {status:'ambiguous destination',path,registry:event,
    methods:[post.method(),response.request().method(),read.request().method(),arrival.request().method()],
    requests:[303,response.status(),read.status(),arrival.status()]};
}
