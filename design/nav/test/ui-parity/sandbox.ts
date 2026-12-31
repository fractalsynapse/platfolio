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
