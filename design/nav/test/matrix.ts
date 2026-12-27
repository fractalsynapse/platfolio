import { comparisons } from './comparisons.ts';
import { expect, type Browser, type Page } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { catalog } from '../../viewer/catalog/index.ts';

export async function selectScreen(page:Page,id:string) {
  const product=page.frameLocator('#product');
  await page.evaluate(id => {location.hash='reviewed/'+id;},id);
  await expect(page.locator('#product')).toHaveAttribute('src',new RegExp('/'+id+'/'));
  await expect.poll(()=>page.locator('#product').evaluate(el=>(el as HTMLIFrameElement).contentWindow?.location.pathname ?? ''),
    {message:'The selected preview must load '+id,timeout:15000}).toContain('/'+id+'/');
  await expect(product.locator('main')).toBeVisible();
  // Wait for interactive controls before navigating away from the server-rendered page.
  await expect(product.locator('astro-island[client="load"][ssr]')).toHaveCount(0);
  const scenario=catalog.screens[id]?.scenario??'';
  if (scenario==='access-confirm') await expect(product.getByRole('button',{name:'Connect Internal Platfolio'})).toBeVisible();
  if (scenario==='access-mismatch') await expect(product.locator('main')).toContainText('different Railway workspace');
  if (scenario==='access-replacement') await expect(product.locator('#oci-key-token')).toBeVisible();
  // The preview submits these forms after the first document loads. A heading
  // is already visible on the form. Compare only the resulting document.
  if (['app-taken','app-invalid','edition-unavailable','edition-ineligible','edition-package-rejected',
    'store-spoke-npm-blocked-package','store-spoke-npm-sdk'].includes(scenario)) {
    await expect(product.locator('main [role=alert]'),id).toBeVisible();
  }
  if (['store-spoke-npm-validated','store-spoke-npm-imported'].includes(scenario)) {
    await expect(product.getByText('Package verified',{exact:true}),id).toBeVisible();
  }
}

// Use an isolated cookie jar and session storage for each responsive layout.
// Keep browser failures and network attempts visible even when other widths pass.
export async function matrix(browser:Browser,origin:string,output:string,errors:Set<string>,runs:object[]) {
  const shots=process.argv.includes('--capture');
  const selected=shots && process.argv.find(v=>v.startsWith('--screen='));
  if (selected && !catalog.screens[selected.slice(9)]) throw new Error('Unknown capture '+selected);
  const widths=[['desktop',1440],['tablet',768],['compact',360]] as const;
  await Promise.all(widths.map(async ([mode,width])=>{
    const context=await browser.newContext({viewport:{width:1600,height:1100},reducedMotion:'reduce'});
    try {
      await context.route('**/*', route=>{
        const url=new URL(route.request().url());
        if (url.origin===origin || ['data:','blob:'].includes(url.protocol)) return route.continue();
        errors.add('External connection: '+url.origin);
        return route.abort();
      });
      const page=await context.newPage();
      page.on('pageerror',e=>errors.add(e.message+' on '+page.url()));
      page.on('console',msg=>{
        if (msg.type()==='error' && !msg.text().startsWith('Failed to load resource')) errors.add(msg.text()+' on '+page.url()+' at '+msg.location().url);
      });
      page.setDefaultTimeout(10000);
      const product=page.frameLocator('#product');
      const comparison=comparisons();
      for (const theme of ['light','dark']) {
        let count=0;
        await page.goto(origin+'/viewer?matrix='+theme+'#public-home');
        await expect(product.locator('h1')).toContainText('Bring your apps');
        await page.getByRole('button',{name:'Expand'}).click();
        await page.locator('#viewport').selectOption(mode);
        await page.locator('#theme').selectOption(theme);
        for (const [id,screen] of Object.entries(catalog.screens)) {
          if (selected && selected!=='--screen='+id) continue;
          // Bound the number of consecutive hash changes in a single document.
          // Retain the review session, cookies, theme and viewport across reloads.
          if (count && count%40===0) {
            await page.goto(origin+'/viewer?matrix='+theme+'-'+count+'#reviewed/'+id);
          }
          await selectScreen(page,id);
          await expect(product.locator('main h1').first(),id).toBeVisible();
          // A progress update can replace the preview between assertions. Take a
          // single snapshot from the stable viewer, including the screen identity.
          await expect.poll(()=>page.locator('#product').evaluate((frame,id)=>{
            const doc=(frame as HTMLIFrameElement).contentDocument;
            if (!doc || doc.readyState==='loading' || !doc.location.pathname.includes('/'+id+'/') ||
              !doc.querySelector('main h1')) return null;
            const root=doc.documentElement;
            return {theme:root.dataset.theme,width:root.clientWidth,
              overflow:root.scrollWidth>root.clientWidth+1 ? root.scrollWidth : 0};
          },id),{message:id+' '+mode+' '+theme,timeout:10000,intervals:[20,50,100]}).toEqual({theme,width,overflow:0});
          if (screen.scenario?.startsWith('search')) await expect(product.locator('dialog.workspace-search')).toBeVisible();
          if (screen.scenario?.startsWith('feedback')) await expect(product.locator('[data-feedback-dock]')).toBeVisible();
          if (screen.url !== '/404') await expect(product.locator('h1').first()).not.toHaveText('Page unavailable');
          await expect(product.locator('[data-preview-error]')).toHaveCount(0);
          if (!selected && theme==='light') await comparison.inspect(product,id);
          if (shots) {
            await mkdir(output,{recursive:true});
            const preview = (await page.locator('#product').getAttribute('src'))!;
            const capture = await page.context().newPage();
            await capture.setViewportSize({width,height:900});
            await capture.goto(origin+preview);
            await capture.evaluate(async()=>{await document.fonts.ready;});
            const region = process.argv.find(v=>v.startsWith('--region='))?.slice(9);
            const path = output+'/'+id+'-'+mode+'-'+theme+(region?'-'+region:'')+'.png';
            if (region && /^[a-z-]+$/.test(region)) {
              const target = capture.locator('[data-region="'+region+'"]').first();
              if (await target.isVisible()) await target.screenshot({path,animations:'disabled'});
            } else {
              await capture.addStyleTag({content:'.site-region { max-block-size:none !important; overflow:visible !important; }'});
              await capture.screenshot({path,fullPage:true,animations:'disabled'});
            }
            await capture.close();
          }
          runs.push({direct:id,width,theme});
          if (++count%100===0) console.log(mode,theme,count,'screens');
        }
        if (!selected && theme==="light") await comparison.verify(output+"/comparison-"+mode+".json",errors);
      }
    } finally { await context.close(); }
  }));
}
