import {isDeepStrictEqual} from 'node:util';
import type {Page} from '@playwright/test';
import {catalog} from '../../../viewer/catalog/index.ts';
import {teamEvents} from '../../../fixtures/operations/team-events.ts';

type ProviderEvent='sandbox-railway'|'sandbox-runner';
const base='/dashboard/teams/fractalsynapse';
const connections=base+'/connections';
const fleet=connections+'/server-runners';
const record=(event:ProviderEvent)=>event==='sandbox-runner'?fleet:connections+'/railway';

export function sandboxMatches(event:ProviderEvent,target:string,matches:string[]) {
  const pair=[teamEvents['sandbox-runner'][0],teamEvents['sandbox-railway'][0]];
  return teamEvents[event][0]===target && isDeepStrictEqual(matches,pair) &&
    catalog.comparisons.some(group=>group.states.some(row=>isDeepStrictEqual(row,pair)));
}

export function sandboxVisits(event:ProviderEvent) {
  return ['web:'+record(event),'design:'+record(event),'team:'+event];
}

export async function inspectProvider(page:Page,side:string,event:ProviderEvent,grant:'Internal Platfolio'|'internal-platfolio'='Internal Platfolio') {
  const start=page.url();
  const history:string[]=[];
  async function open(name:string,path:string) {
    const link=page.locator('main').getByRole('link',{name,exact:true});
    history.push(page.url());
    const [response]=await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),link.click({timeout:3000})]);
    const url=new URL(page.url());
    if (response?.status()!==200 || !url.pathname.endsWith(path) || url.search || url.hash)
      throw Error('Wrong provider record '+url.pathname);
  }
  await open('Fractal Synapse',base);
  await open('Connections',connections);
  if (event==='sandbox-runner') {
    await open('Manage server runners',fleet);
    const row=page.locator('main .fleet-servers > li').filter({has:page.getByText('studio-node-01',{exact:true})});
    if (await row.count()!==1 || !await row.getByText('Ready',{exact:true}).isVisible() ||
        await row.getByRole('status').count()) throw Error('Missing verified server');
  } else {
    await open('Review Railway access',record(event));
    const body=await page.locator('main').innerText();
    if (!body.includes('Verified connection for Fractal Synapse') || !body.includes(grant))
      throw Error('Missing Railway grant '+body.replace(/\s+/g,' ').slice(0,500));
  }
  for (const url of history.reverse()) {
    await page.goBack({waitUntil:'load',timeout:5000});
    if (page.url()!==url) throw Error('Unexpected return from provider');
  }
  if (page.url()!==start) throw Error('Lost original dashboard');
  return side+':'+record(event);
}

const credentialIds=[
  'dashboard-teams-fractalsynapse-spokes-studio-sandbox-access-disclosure-3f92f6eb',
  'dashboard-teams-fractalsynapse-spokes-studio-sandbox-first-sign-in-d21f5256',
];
export function disclosureMatches(event:ProviderEvent,target:string,matches:string[]) {
  return target===credentialIds[event==='sandbox-runner'?0:1] && isDeepStrictEqual(matches,credentialIds) &&
    catalog.comparisons.some(group=>group.states.some(row=>isDeepStrictEqual(row,credentialIds)));
}

// The web gateway deliberately opens an isolated tab. The preview bridge
// keeps the POST in the iframe. Neither path adds the viewer entry query.
export async function revealOwner(page:Page,prefix:string,opened?:(document:Page)=>void,pending=false) {
  const path=base+'/spokes/studio-sandbox';
  const url=page.url();
  const button=page.getByRole('button',{name:'Show temporary password',exact:true});
  const form=button.locator('xpath=ancestor::form');
  if (url!==new URL(url).origin+prefix+path || await button.getAttribute('value')!=='first-sign-in' ||
      await form.getAttribute('method')!=='post' || await form.getAttribute('target')!=='_blank' ||
      await page.locator('#workspace-temporary-password').count()) throw Error('Unexpected initial owner handoff');
  const [response,document]=await Promise.all([
    page.context().waitForEvent('response',{predicate:r=>r.url()===url && r.request().isNavigationRequest(),timeout:5000}),
    prefix?Promise.resolve(page):page.context().waitForEvent('page',{timeout:5000}),
    button.click({timeout:3000}),
  ]);
  await document.waitForLoadState('load',{timeout:5000});
  const request=response.request();
  if (response.status()!==200 || request.method()!=='POST' || request.redirectedFrom() ||
      request.postData()!=='action=first-sign-in' || request.frame()!==document.mainFrame() ||
      document.url()!==url || (!prefix && (page.url()!==url || !await button.isVisible() || !opened)) ||
      !await document.getByRole('heading',{name:'Private workspace first sign-in',exact:true}).isVisible() ||
      (pending ? !await document.getByText('Open a new handoff from the workspace record.',{exact:true}).isVisible() ||
        await document.locator('#workspace-temporary-password').count()!==0 ||
        await document.getByText('owner@studio.example',{exact:true}).count()!==0 :
      !await document.locator('input#workspace-temporary-password[type=password][readonly][autocomplete=off]').isVisible() ||
      !await document.getByText('owner@studio.example',{exact:true}).isVisible() ||
      await document.getByRole('link',{name:'Sign in to private Platfolio',exact:true}).getAttribute('href')!=='https://sandbox.studio.example/sign-in'))
    throw Error('Invalid first sign-in disclosure');
  opened?.(document);
  return {path,methods:[request.method()],requests:[response.status()]};
}
