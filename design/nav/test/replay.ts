import { chromium, expect } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { dev } from 'astro';
import { fileURLToPath } from 'node:url';
import { catalog } from '../../viewer/catalog/index.ts';

const shots = process.argv.includes('--capture');
const output = fileURLToPath(new URL('../../../test-results/design/', import.meta.url));
const server = await dev({ root: fileURLToPath(new URL('../', import.meta.url)), server: { host:'127.0.0.1', port: 0 }, logLevel: 'error' });
const origin = 'http://127.0.0.1:' + server.address.port;
const runs: object[] = [];
const errors = new Set<string>();
try {
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({viewport:{width:1600,height:1100}, reducedMotion:'reduce'});
    const page = await context.newPage();
    page.setDefaultTimeout(7500);
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin === origin || ['data:', 'blob:'].includes(url.protocol)) return route.continue();
      errors.add('External connection: ' + url.origin);
      return route.abort();
    });
    page.on('pageerror', e => errors.add(e.message));
    page.on('console', msg => { if (msg.type()==='error' && !msg.text().startsWith('Failed to load resource')) errors.add(msg.text()); });
    const product = page.frameLocator('#product');
    const go = async (id:string) => {
      await page.evaluate(id => {location.hash='reviewed/'+id;},id);
      await expect(page.locator('#product')).toHaveAttribute('src',new RegExp('/'+id+'/'));
      await expect(product.locator('main')).toBeVisible();
      await expect.poll(() => page.frames()[1]?.url()).toContain('/'+id+'/');
    };
    await page.goto(origin + '/viewer');
    await expect(product.getByRole('heading',{level:1})).toContainText('Bring your apps',{timeout:20000});
    await expect(page.locator('#journey option')).toHaveCount(Object.keys(catalog.workflows).length+1);
    await product.getByRole('link',{name:'Explore platforms'}).first().click();
    await expect(product.locator('h1')).toContainText('Find your next platform');
    await expect(page.locator('#screen')).toHaveValue('marketplace-214020aa');
    await page.getByRole('button',{name:'Expand'}).click();
    await page.getByRole('link',{name:'Workspace home'}).click();
    await expect(product.locator('h1')).toHaveText('Your workspaces');
    await product.getByRole('link',{name:'Create team'}).first().click();
    await expect(product.getByLabel('Team name')).toBeVisible();
    await expect(product.locator('astro-island[ssr]')).toHaveCount(0);
    await product.getByLabel('Team name').fill('Fractal Synapse');
    await expect(product.getByLabel('Team address')).toHaveValue('fractal-synapse');
    await page.getByRole('button',{name:'Expand'}).click();
    await page.locator('#viewport').selectOption('tablet');
    await expect(product.getByLabel('Team name')).toHaveValue('Fractal Synapse');
    await page.locator('#viewport').selectOption('auto');
    await product.getByLabel('Team address').fill('fractalsynapse');
    await product.getByRole('button',{name:'Create team'}).click();
    await expect(product.getByRole('alert')).toContainText('taken');
    await product.getByLabel('Team address').fill('ink-lab');
    await product.getByLabel('Team name').fill('Ink Lab');
    await product.getByRole('button',{name:'Create team'}).click();
    await expect(product.locator('h1')).toHaveText('Overview');
    await expect(product.locator('.scope-band')).toContainText('Ink Lab');
    await page.reload();
    await expect(product.locator('.scope-band')).toContainText('Ink Lab');
    const trigger = product.getByRole('button',{name:'Search or go to'});
    await expect(product.locator('astro-island[ssr]')).toHaveCount(0);
    await trigger.click();
    await product.getByLabel('Search apps, deployments, and more').fill('Ink Lab');
    await expect(product.locator('[data-search-result]').first()).toContainText('Ink Lab');
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
    const toggle = product.locator('[data-feedback-toggle]');
    await toggle.click();
    const widget = product.frameLocator('[data-dock-app=feedback]');
    const chat = product.frameLocator('[data-dock-app=chat]');
    await widget.getByLabel('Message').fill('Fixture feedback');
    await product.getByRole('button',{name:'Chat'}).click();
    await chat.getByLabel('Message').fill('Draft');
    await product.locator('[data-dock-tab=feedback]').click();
    await expect(widget.getByLabel('Message')).toHaveValue('Fixture feedback');
    await widget.getByRole('button',{name:'Send feedback'}).click();
    await widget.getByRole('button',{name:'My feedback'}).click();
    await expect(widget.locator('[data-feedback-list]')).toContainText('Fixture feedback');
    await product.getByRole('button',{name:'Chat'}).click();
    await expect(chat.getByLabel('Message')).toHaveValue('Draft');
    await product.locator('[data-feedback-close]').click();
    await expect(toggle).toBeFocused();
    runs.push({ clicked: 'linked search, Escape, submit feedback, view report, switch dock tabs and restore focus' });
    await go('dashboard-teams-fractalsynapse-members-da19bf52');
    await expect(product.getByText('Manage invitations')).toBeVisible();
    await product.locator('details.header summary').first().click();
    await product.locator('details.header').getByText('Design Studio').first().click();
    await expect(product.locator('.scope-band')).toContainText('Design Studio');
    await expect(product.locator('h1')).toHaveText('Members');
    await expect(product.locator('select[name=role]')).toHaveCount(0);
    await go('dashboard-teams-fractalsynapse-settings-8535eb85');
    await product.getByLabel('Team name').fill('Fractal Workshop');
    await product.getByRole('button',{name:'Save team settings'}).click();
    await expect(product.locator('.scope-band')).toContainText('Fractal Workshop');
    await page.reload();
    await expect(product.locator('.scope-band')).toContainText('Fractal Workshop');
    await page.getByRole('button',{name:'Expand'}).click();
    await page.getByRole('button',{name:'Reset',exact:true}).click();
    await expect(product.locator('.scope-band')).toContainText('Fractal Synapse');
    await go('dashboard-first-sign-in-6b2cc83d');
    await expect(product.locator('main')).toContainText('Create your first team');
    runs.push({ clicked:'owner switches to member team on equivalent route',direct:'first sign-in' });
    runs.push({ clicked: 'home, marketplace, workspace, conflicting team, new team, reload' });
    await go('dashboard-invitations-expired-7e30c52a');
    await expect(product.locator('main')).toContainText(/expired/i);
    await expect(product.locator('[type=submit]:visible')).toHaveCount(0);
    await go('dashboard-invitations-continue-to-app-55930638');
    await product.getByRole('button',{name:/Accept/}).click();
    await expect(product.locator('h1')).toContainText('Workbench');
    runs.push({ clicked:'accept invitation and continue to Workbench', direct:'expired invitation' });
    await go('keycloak-sign-in');
    await expect(product.locator('#password')).toHaveAttribute('readonly','');
    await product.getByRole('link',{name:'Forgot password?'}).click();
    await expect(product.locator('#kc-reset-password-form')).toBeVisible();
    await product.locator('#kc-reset-password-form button[type=submit]').click();
    await expect(product.locator('#kc-passwd-update-form')).toBeVisible();
    await product.locator('#kc-passwd-update-form button[type=submit]').click();
    await expect(product.locator('main')).toContainText('password has been updated');
    await go('keycloak-register');
    await product.locator('#kc-register-form button[type=submit]').click();
    await expect(product.locator('h1')).toContainText('Verify your email');
    await go('keycloak-session-expired');
    await product.getByRole('link',{name:'Resume sign-in'}).click();
    await product.locator('#kc-login').click();
    await expect(product.locator('h1')).toContainText('Your workspaces');
    runs.push({ clicked:'local password recovery, registration, verification notice, expired session and sign-in' });
    const archive = Object.keys(catalog.screens).find(key=>catalog.screens[key]!.implementation==='reference')!;
    await page.evaluate(id=>{location.hash='reviewed/'+id+'/tablet-dark';},archive);
    await expect(page.locator('#notice')).toContainText('No tablet reference');
    await expect(product.locator('#product')).toHaveAttribute('data-state','reviewed/'+archive,{timeout:15000});
    await page.getByRole('button',{name:'Expand'}).click();
    await page.locator('#viewport').selectOption('auto');
    await page.locator('#theme').selectOption('light');
    await page.getByRole('link',{name:'Public home'}).click();
    await expect(product.locator('h1')).toContainText('Bring your apps');
    runs.push({direct:archive,clicked:'historical fallback, unavailable tablet artwork, return to public home'});
    if (process.argv.includes('--journey')) {
      if (errors.size) throw new Error([...errors].join('\n'));
      console.log('Journeys passed');
    } else for (const [mode,width] of [['desktop',1440],['tablet',768],['compact',360]] as const) {
      for (const theme of ['light','dark']) {
        await page.goto(origin+'/viewer?size='+mode+'&theme='+theme+'#public-home');
        await expect(product.locator('h1')).toContainText('Bring your apps');
        await page.locator('#viewport').selectOption(mode);
        await page.locator('#theme').selectOption(theme);
        for (const [id,screen] of Object.entries(catalog.screens)) {
          if (screen.implementation !== 'interactive') continue;
          await go(id);
          const root = product.locator('html');
          await expect(root).toHaveAttribute('data-theme',theme);
          const dimensions = await root.evaluate(el=>[el.clientWidth,el.scrollWidth]);
          if (dimensions[0]!==width || dimensions[1]!>width+1) errors.add(id+' '+mode+' '+dimensions);
          if (screen.scenario?.startsWith('search')) await expect(product.locator('dialog.workspace-search')).toBeVisible();
          if (screen.scenario?.startsWith('feedback')) await expect(product.locator('[data-feedback-dock]')).toBeVisible();
          if (screen.url !== '/404') await expect(product.locator('h1').first()).not.toHaveText('Page unavailable');
          await expect(product.getByText('Fixture unavailable.',{exact:false})).toHaveCount(0);
          if (shots && (!process.argv.some(v=>v.startsWith('--screen=')) || process.argv.includes('--screen='+id))) {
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
        }
      }
    }
    if(errors.size) throw new Error([...errors].join('\n'));
  } catch (error) {
    errors.add(String(error));
    throw error;
  } finally { await browser.close(); }
} finally {
  await mkdir(output,{recursive:true});
  await writeFile(output+'/replay.json',JSON.stringify({runs,errors:[...errors]},null,2));
  await server.stop();
}
console.log(runs.length+' replay checks passed.');
