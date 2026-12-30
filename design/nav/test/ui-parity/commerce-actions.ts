import type {Locator, Page} from '@playwright/test';
import type {World} from '../../../fixtures/entities/world.ts';
import {isDeepStrictEqual} from 'node:util';

export async function saveSellerDraft(page:Page,control:Locator,prefix:string,service:boolean,
    methods:string[],requests:number[],world?:World) {
  const listing=service?'workbench':'field-notes';
  const terms=service?'Workbench · One service delivery':'Field Notes 0.2.1 · Exact release access';
  const delivery='https://service.example.test/workbench/private';
  const amount=service?'25.00':'1.00';
  const base='/dashboard/teams/fractalsynapse/seller';
  const url=new URL(page.url());
  const target=url.origin+prefix+base;
  const form=page.locator('form:has(button[value=draft])');
  const active=page.locator('li:has(button[value=deactivate])');
  const before=await active.allTextContents();
  const offers=prefix?undefined:structuredClone(world?.commerce.offers);
  if (url.href!==target+'?listingId='+listing || !await form.isVisible() || before.length!==2 ||
      await form.locator('#listingId').inputValue()!==listing || await form.locator('#price').inputValue() ||
      await form.locator('#terms').inputValue() || await page.locator('li:has(button[value=activate])').count() ||
      !prefix && (!offers || offers.length!==2 || offers.some(row=>row.state!=='active')))
    throw Error('Wrong initial offer list or draft');
  await form.locator('#benefit').selectOption(service?'service_delivery':'release_access');
  await form.locator('#price').fill(amount);
  await form.locator('#terms').fill(terms);
  if (service) await form.locator('[name=deliveryUrl]').fill(delivery);
  else await form.locator('#releaseId').fill('0.2.1');
  await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),control.click({timeout:3000})]);
  const draft=page.locator('#offer-draft-2');
  const text=await draft.textContent({timeout:3000});
  if (methods.join()!=='POST,GET' || requests.join()!=='303,200' || page.url()!==target+'#offer-draft-2' ||
      !isDeepStrictEqual(before,await active.allTextContents()) || !text?.includes(terms) ||
      !text.includes('$'+amount+' · draft · Revision 1') || await page.locator('li:has(button[value=activate])').count()!==1 ||
      !await draft.getByRole('button',{name:'Review activation',exact:true}).isVisible() ||
      (await page.content()).includes(delivery)) throw Error('Unexpected saved offer '+JSON.stringify([text,page.url(),requests]));
  if (!prefix) {
    const [saved,...kept]=world!.commerce.offers;
    if (!isDeepStrictEqual(kept,offers) || saved?.listingId!==listing || saved.id!=='draft-2' ||
        saved.state!=='draft' || saved.revision!==1 || saved.terms!==terms || saved.interval!=='once' ||
        saved.price.amountMinor!==(service?2500:100) || saved.price.currency!=='usd' ||
        saved.benefit!==(service?'service_delivery':'release_access') || saved.kind!==(service?'service':'release') ||
        'serviceDelivery' in saved || !service && saved.releaseId!=='0.2.1') throw Error('Offer ledger drift');
  }
  return {status:'ambiguous destination',path:base,requests,methods,arrivalAnchor:'#offer-draft-2',draftListing:listing};
}

export async function returnToBilling(page:Page,control:Locator,prefix:string,january:boolean,
    methods:string[],requests:number[],world?:World) {
  const path='/dashboard/teams/fractalsynapse/development';
  const base=new URL(page.url()).origin+prefix+path;
  const cycle=january?'january-2027':'november-2026';
  const end=january?'2027-02-01T00:00:00Z':'2026-12-01T00:00:00Z';
  const book=world?.commerce;
  const snapshot=()=>[book?.budget,book?.subscriptions,book?.invoices];
  const before=structuredClone(snapshot());
  if (page.url()!==base+'?invoice='+(january?'all':'INV-1101') ||
      !(january?await page.getByRole('link',{name:'Invoice INV-1301',exact:true}).isVisible():
        await page.getByText('Withdrawn for this period',{exact:true}).isVisible()))
    throw Error('Wrong invoice before return');
  await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),control.click({timeout:3000})]);
  const values=await page.locator('main dl dd').allTextContents();
  if (page.url()!==base || methods.join()!=='GET' || requests.join()!=='200' ||
      !await page.getByRole('heading',{name:'Development subscriptions',exact:true}).isVisible() ||
      !isDeepStrictEqual(values.slice(0,5),['100','0','100','0','50']) ||
      await page.locator('input[name=effectiveAt]').inputValue({timeout:3000})!==end ||
      await page.getByRole('link',{name:'Pay invoice on Stripe',exact:true}).count()!==Number(january) ||
      !isDeepStrictEqual(before,snapshot()) || book?.budget.periodId!==cycle || book.budget.usable!==100 ||
      book.budget.paidCredits!==0 || book.subscriptions[0]?.status!==(january?'past_due':'active') ||
      book.invoices.get('development')?.[0]?.state!==(january?'open':'refunded'))
    throw Error('Wrong billing period or balance '+JSON.stringify([page.url(),values,cycle,book?.budget,requests]));
  return {status:'ambiguous destination',path,methods,requests,billingCycle:cycle};
}
