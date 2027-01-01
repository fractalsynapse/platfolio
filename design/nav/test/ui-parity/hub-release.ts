import type {Page} from '@playwright/test';
import type {World} from '../../../fixtures/entities/world.ts';
import {compare,inspect} from './inspect.ts';

export function releasePaths(pin:string) {
  const [listing,version]=pin.split('/');
  const release=listing+'-'+version;
  const query=new URLSearchParams({listing:listing!,release});
  const picker='/marketplace/'+listing+'/releases/'+release+'/deploy';
  const dashboard='/dashboard?'+query;
  const review='/dashboard/teams/product-engineering/marketplace?'+query;
  return {picker,dashboard,review,listing,version,release};
}

// Follow the hub's actual picker redirect into an independently served spoke.
// A saved acquisition can be resumed only after reviewing the exact team release.
export async function reviewOnSpoke(web:Page,nav:Page,prefix:string,pin:string,spoke:World) {
  const {picker,dashboard,review,listing,version,release}=releasePaths(pin);
  const app=listing==='treeseed'?'research-library':'treedx';
  const source=spoke.appRecords.sources.get('product-engineering-'+app);
  if (spoke.installation.role!=='spoke' || source?.kind!=='acquisition' || source.releaseId!==release ||
      !spoke.editions.receipts.some(r=>r.teamId==='product-engineering' && r.id===source.receiptId && r.releaseId===release) ||
      !spoke.teams.some(t=>t.id==='product-engineering' && t.role==='owner'))
    throw Error('Wrong saved acquisition for '+release);
  const pages=[web,nav];
  const origins=pages.map(p=>new URL(p.url()).origin);
  const bases=[spoke.installation.origin,origins[1]+prefix];
  async function step(name:string,activate:(p:Page,i:number)=>Promise<void>) {
    const trees=await Promise.all(pages.map(async(page,i)=>{
      await activate(page,i);
      await page.locator('astro-island[client="load"][ssr]').first().waitFor({state:'detached',timeout:5000});
      await page.mouse.move(0,0);
      await page.evaluate(async()=>{await document.fonts.ready});
      if (await page.locator('[data-preview-error]').count()) throw Error('Unavailable '+name);
      return inspect(page,i?prefix:'');
    }));
    const differences=compare(trees[0]!,trees[1]!);
    if (differences.length) throw Error(name+' differs '+JSON.stringify(differences[0]));
  }
  await step('Hub picker',async(page,i)=>{
    const link=page.getByRole('link',{name:'Deploy',exact:true}).filter({visible:true});
    if (await link.count()!==1 || await link.getAttribute('href')!==picker) throw Error('Wrong Deploy link for '+release);
    const [response]=await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),link.click({timeout:3000})]);
    if (response?.status()!==200 || response.request().redirectedFrom() ||
        page.url()!==origins[i]+(i?prefix:'')+picker ||
        !await page.getByRole('heading',{name:'Choose a private workspace',exact:true}).isVisible() ||
        !(await page.locator('.selected-release').innerText({timeout:3000})).includes(version!))
      throw Error('Wrong hub picker '+page.url());
  });
  await step('Workspace handoff',async(page,i)=>{
    const form=page.locator('main form:has(#deployment-workspace)');
    const workspace='fractalsynapse/fractal-studio';
    const select=form.getByLabel('Private workspace',{exact:true});
    if (await form.getAttribute('action')!==picker || await select.locator('option').count()!==1 ||
        await select.inputValue()!==workspace) throw Error('Unexpected workspace selection');
    const [response]=await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),
      form.getByRole('button',{name:'Continue to workspace',exact:true}).click({timeout:3000})]);
    const from=response?.request().redirectedFrom();
    if (response?.status()!==200 || page.url()!==bases[i]+dashboard ||
        !from || from.method()!=='GET' || from.redirectedFrom() || (await from.response())?.status()!==303 ||
        from.url()!==origins[i]+(i?prefix:'')+picker+'?'+new URLSearchParams({workspace}) ||
        !await page.getByRole('heading',{name:'Choose the team that will deploy this release',exact:true}).isVisible())
      throw Error('Wrong workspace return '+JSON.stringify([i,page.url(),from?.url(),response?.status()]));
  });
  await step('Team release',async(page,i)=>{
    const team=page.locator('[aria-labelledby=release-handoff] li').filter({has:page.getByText('Product Engineering',{exact:true})});
    const link=team.getByRole('link',{name:'Review release',exact:true});
    if (await link.count()!==1 || await link.getAttribute('href')!==review) throw Error('Wrong team handoff');
    const [response]=await Promise.all([page.waitForNavigation({waitUntil:'load',timeout:5000}),link.click({timeout:3000})]);
    const select=page.getByRole('link',{name:'Select release '+version,exact:true});
    if (response?.status()!==200 || response.request().redirectedFrom() || page.url()!==bases[i]+review ||
        !await select.isVisible() || await select.getAttribute('href')!=='/dashboard/teams/product-engineering/apps/new?release='+release)
      throw Error('Incorrect team release '+page.url());
  });
  return [picker,dashboard,review];
}
