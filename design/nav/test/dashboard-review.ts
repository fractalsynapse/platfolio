import {expect, type Browser} from '@playwright/test';
import {selectScreen} from './matrix.ts';

export async function dashboardReview(browser: Browser, origin: string) {
  const context = await browser.newContext({timezoneId:'America/New_York',viewport:{width:1600,height:1100}});
  try {
    await context.route('**/*',route=>new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    const product = page.frameLocator('#product');
    const zone = product.getByRole('combobox',{name:'Time zone',exact:true});
    const times = product.locator('.invitation-row time');
    await page.goto(origin+'/viewer#public-home');
    await page.getByRole('button',{name:'Expand'}).click();
    for (const [mode,width] of [['desktop',1440],['tablet',768],['compact',360]] as const) {
      for (const theme of ['light','dark']) {
        if (await page.getByRole('button',{name:'Expand'}).isVisible()) await page.getByRole('button',{name:'Expand'}).click();
        await page.locator('#viewport').selectOption(mode);
        await page.locator('#theme').selectOption(theme);
        await selectScreen(page,'dashboard-invited-cc4c4a25');
        await expect(product.locator('html')).toHaveAttribute('data-theme',theme);
        await expect(zone).toBeVisible();
        await expect(times.first()).toHaveText(/Dec 24, 2026.*11:30 AM EST/);
        await zone.focus();
        await zone.selectOption('Asia/Tokyo');
        await expect(times.first()).toHaveText(/Dec 25, 2026.*1:30 AM/);
        await expect(times.last()).toHaveText(/Jan 1, 2027.*1:30 AM/);
        await expect(times.first()).toHaveAttribute('datetime','2026-12-24T16:30:00Z');
        await selectScreen(page,'dashboard-private-workspace-d07e59d2');
        if (mode === "desktop" && theme === "light") await page.reload();
        await expect(zone).toHaveValue('Asia/Tokyo');
        await expect(times.first()).toHaveText(/Dec 25, 2026.*1:30 AM/);
        const box = await product.locator('.invitation-row').first().evaluate(el=>{
          const row = el.parentElement!.getBoundingClientRect();
          const sections = document.querySelector('.dashboard-sections')!.getBoundingClientRect();
          return [row.left-sections.left,row.right-sections.right,document.documentElement.scrollWidth];
        });
        expect(box).toEqual([0,0,width]);
        await zone.focus();
        await zone.selectOption('UTC');
        await expect(times.first()).toHaveText(/4:30 PM UTC/);
        await zone.selectOption('');
        await expect(times.first()).toHaveText(/11:30 AM EST/);
        await selectScreen(page,'dashboard-workspace-switcher-0ff5f0a5');
        const wide = await product.locator('.link-disclosure.header summary').isVisible();
        const menu = product.locator(wide ? '.link-disclosure.header' : '.site-menu');
        if (!await menu.evaluate(el=>el.hasAttribute('open'))) await menu.locator('summary').first().click();
        const create = menu.getByRole('link',{name:'Create team',exact:true});
        await expect(create).toBeVisible();
        await expect(create).toHaveCSS('border-top-width','1px');
        await selectScreen(page,'dashboard-invitations-4727bc95');
        const gap = await product.getByRole('navigation',{name:'Breadcrumb'}).evaluate(nav=>
          document.querySelector('main h1')!.getBoundingClientRect().top-nav.getBoundingClientRect().bottom);
        expect(gap).toBeGreaterThanOrEqual(16);
      }
    }
  } finally { await context.close(); }
}
