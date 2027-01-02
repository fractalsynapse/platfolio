import type { Page } from '@playwright/test';
import type { World } from '../../../fixtures/entities/world.ts';
import { settledInputs } from './ready.ts';

type Scope = 'installation' | 'team' | 'marketplace';
const dialog = (p:Page) => p.getByRole('dialog',{name:'Search or go to',exact:true});

async function validateResults(page:Page, prefix:string, world:World, scope:Scope, query:string) {
  const modal = dialog(page);
  if (!await modal.isVisible() || await modal.getByRole('textbox').inputValue()!==query ||
      await modal.getByRole('combobox').inputValue()!==scope) return 'scope or query';
  const team = scope==='team' ? 'fractalsynapse' : undefined;
  // The fixture SearchHit omits optional teamId. The caption names the
  // installation. Independently require the canonical team in every URL.
  const installation = world.installation.role==='hub'?'Platfolio Hub':'Private Platfolio';
  const records = scope==='marketplace'
    ? world.listings.filter(v=>v.status==='published' && v.title.includes(query))
      .map(v=>[v.title,'Platform · Hub marketplace','/marketplace/'+v.id] as const)
    : world.apps.filter(v=>v.displayName.includes(query) && world.teams.some(t=>t.id===v.teamId && (!team || team===t.id)))
      .map(v=>[v.displayName,'App · '+installation,
        '/dashboard/teams/'+v.teamId+'/apps/'+v.slug] as const);
  const results = modal.locator('[data-search-result]');
  if (!records.length || await results.count()!==records.length || await modal.getByRole('status').count())
    return 'result count';
  for (const [i,[title,context,path]] of records.entries()) {
    const hit = results.nth(i);
    const url = new URL(await hit.getAttribute('href') ?? '',page.url());
    if (!(await hit.isVisible()) || await hit.locator('strong').innerText()!==title ||
        await hit.locator('small').innerText()!==context || url.origin!==new URL(page.url()).origin ||
        url.pathname!==path || url.search || url.hash) return 'result '+i+' '+JSON.stringify({title:await hit.locator('strong').innerText(),context:await hit.locator('small').innerText(),local:url.origin===new URL(page.url()).origin,path:prefix?url.pathname.replace(prefix,'@session'):url.pathname});
  }
}

export async function leaveSearch(page:Page,prefix:string,world:World) {
  const modal = dialog(page);
  await settledInputs(page,world.scenario);
  if (!await modal.isVisible()) return 'missing dialog';
  if (world.scenario==='search-no-results') {
    if (!await modal.getByText('No results in this scope',{exact:true}).isVisible() ||
        await modal.getByRole('textbox').inputValue()!=='No such service') return 'missing empty state';
  } else if (world.scenario==='search') {
    if (await modal.getByRole('textbox').inputValue()!=='') return 'expected empty search';
  } else {
    const scope = world.scenario==='search-current-team'?'team':world.scenario==='search-marketplace'?'marketplace':'installation';
    const invalid = await validateResults(page,prefix,world,scope,scope==='marketplace'?'Field Notes':'Workbench');
    if (invalid) return invalid;
  }
  await modal.getByRole('button',{name:'Close search',exact:true}).click({timeout:3000});
  await page.locator('.search-trigger:focus').waitFor({timeout:3000});
  if (await modal.isVisible()) return 'dialog still open';
}

export async function searchResults(page:Page,prefix:string,world:World,scope:Scope) {
  const modal = dialog(page);
  if (!await modal.isVisible()) await page.locator('.search-trigger').click({timeout:3000});
  const query = scope==='marketplace'?'Field Notes':'Workbench';
  const field = modal.getByRole('textbox');
  if (await field.inputValue()) await field.fill('');
  await modal.getByRole('combobox').selectOption(scope);
  const reply = page.waitForResponse(response=>{
    const url=new URL(response.url());
    return url.origin===new URL(page.url()).origin && url.pathname===prefix+'/dashboard/search.json' &&
      url.searchParams.get('scope')===scope && url.searchParams.get('q')===query &&
      url.searchParams.get('teamId')===(scope==='team'?'fractalsynapse':null);
  },{timeout:5000});
  const [response]=await Promise.all([reply,field.fill(query)]);
  if (response.status()!==200) return 'search response '+response.status();
  await modal.locator('[data-search-result]').first().waitFor({timeout:3000});
  return validateResults(page,prefix,world,scope,query);
}

export async function searchStep(page:Page, prefix:string, world:World, step:'open'|'empty'|'unavailable'|'recover') {
  const modal=dialog(page);
  const field=modal.getByRole('textbox');
  const before=page.url();
  if (before!==new URL(prefix+'/dashboard',before).href) return 'dashboard address';
  if (step==='open') {
    if (await modal.isVisible()) return 'already open';
    await page.locator('.search-trigger').click({timeout:3000});
  } else {
    const recovery=step==='recover';
    if (!await modal.isVisible() || await field.inputValue()!==(recovery?'Workbench':'') ||
        await modal.getByRole('combobox').inputValue()!=='installation' ||
        !(await modal.getByText(recovery?'Search is unavailable':'Go to',{exact:true}).isVisible()))
      return 'wrong initial search';
    const query=step==='empty'?'No such service':'Workbench';
    const capture=page.waitForResponse(response=>{
      const u=new URL(response.url());
      return u.origin===new URL(before).origin && u.pathname===prefix+'/dashboard/search.json' &&
        u.searchParams.get('scope')==='installation' && u.searchParams.get('q')===query && !u.searchParams.has('teamId');
    },{timeout:5000});
    const [response]=await Promise.all([capture,recovery
      ? modal.getByRole('button',{name:'Retry search',exact:true}).click({timeout:3000})
      : field.fill(query)]);
    if (response.status()!==(step==='unavailable'?503:200) || await field.inputValue()!==query || page.url()!==before)
      return 'search request';
    if (!recovery) {
      const status=modal.getByRole('status');
      await status.getByText(step==='empty'?'No results in this scope':'Search is unavailable',{exact:true}).waitFor({timeout:3000});
      if (await modal.locator('[data-search-result]').count() ||
          await status.getByRole('button',{name:'Retry search'}).count()!==Number(step==='unavailable'))
        return 'incorrect search blocker';
      return;
    }
    await modal.locator('[data-search-result]').first().waitFor({timeout:3000});
    const invalid=await validateResults(page,prefix,world,'installation',query);
    if (invalid) return invalid;
    await modal.getByRole('button',{name:'Clear search',exact:true}).click({timeout:3000});
  }
  await field.and(page.locator(':focus')).waitFor({timeout:3000});
  const link=modal.getByRole('region',{name:'Go to'}).locator('[data-search-result]');
  if (await field.inputValue() || page.url()!==before || !await link.isVisible() ||
      await link.locator('strong').innerText()!=='Your workspaces' || await link.getAttribute('href')!=='/dashboard')
    return 'empty search destinations';
}
