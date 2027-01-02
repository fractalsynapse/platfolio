import { expect, type Browser, type Page } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { selectScreen } from './matrix.ts';
import { catalog } from '../../viewer/catalog/index.ts';

export async function projectCreditSubscription(page: Page, go: (id: string) => Promise<void>) {
  const product = page.frameLocator('#product');
  const name = (label: string) => ({ name: label, exact: true });
  const button = (label: string) => product.getByRole('button', name(label));
  const link = (label: string) => product.getByRole('link', name(label));
  const heading = (label: string) => product.getByRole('heading', name(label));
  const quantity = product.getByLabel('Monthly paid credits', { exact: true });
  const panel = product.getByRole('region', name('Project credit subscription'));
  const budget = product.getByRole('region', name('Team budget'));
  const frame = async () => (await page.locator('#product').elementHandle())!.contentFrame();

  await go('project-credits-priorities');
  await expect(budget).toContainText('100 free · 0 paid');
  await link('Subscribe to priority credits').click();
  await expect(heading('Choose monthly credits')).toBeVisible();
  await expect(quantity).toHaveValue('');
  await quantity.fill('25');
  await button('Review subscription').click();
  await expect(heading('Review subscription')).toBeVisible();
  await expect(panel).toContainText('Harbor Studio');
  await expect(panel).toContainText('25 credits for January 2027');
  await expect(panel).toContainText('$12.50 USD');
  await link('Edit quantity').click();
  await expect(quantity).toHaveValue('25');
  await quantity.fill('17');
  await button('Review subscription').click();
  await expect(panel).toContainText('$8.50 USD');
  await link('Edit quantity').click();
  await quantity.fill('25');
  await button('Review subscription').click();
  await button('Create invoice').click();
  await expect(heading('Invoice awaiting payment')).toBeVisible();
  await expect(panel).toContainText('INV-1302');
  await expect(panel.locator('dd').last()).toHaveText('0');
  await link('Platfolio priorities').click();
  await expect(budget).toContainText('100 free · 0 paid');
  await link('View unpaid invoice').click();
  await expect(panel).toContainText('INV-1302');
  await link('Pay invoice on Stripe').click();
  await button('Simulate payment').click();
  await expect(heading('Payment verified')).toBeVisible();
  await expect(panel).toContainText('25 credits added');
  await link('Back to project priorities').click();
  await expect(budget).toContainText('100 free · 25 paid');

  await link('Project subscriptions').click();
  await expect(heading('Project subscriptions')).toBeVisible();
  await link('Shared Identity priorities').click();
  await expect(budget).toContainText('100 free · 0 paid');
  await link('Subscribe to priority credits').click();
  await expect(heading('Choose monthly credits')).toBeVisible();
  await quantity.fill('7');
  await expect(quantity).toHaveValue('7');
  await button('Review subscription').click();
  await (await frame())!.waitForURL(url => url.searchParams.get('funding') === 'review' && url.searchParams.get('quantity') === '7');
  await expect(panel).toContainText('Shared Identity');
  await expect(panel).toContainText('$3.50 USD');
  await button('Create invoice').click();
  await expect(panel).toContainText('INV-1303');
  await link('Pay invoice on Stripe').click();
  await button('Simulate payment').click();
  await expect(panel).toContainText('7 credits added');
  const paid = await frame();
  await paid!.goto(paid!.url());
  await expect(panel).toContainText('7 credits added');
  await link('Back to project priorities').click();
  await expect(budget).toContainText('100 free · 7 paid');
  await link('Project subscriptions').click();
  await link('Platfolio priorities').click();
  await expect(budget).toContainText('100 free · 25 paid');

  await link('Manage subscription').click();
  await quantity.fill('0');
  await button('Review renewal').click();
  await expect(panel).toContainText('Renewal will stop');
  await button('Review renewal change').click();
  await expect(heading('Review development renewal')).toBeVisible();
  await button('Approve renewal change').click();
  await link('Return to priorities').click();
  await expect(budget).toContainText('Next renewal · 0 paid credits');
  await expect(budget).toContainText('100 free · 25 paid');

  await go('project-credits-review');
  const source = new URL((await frame())!.url());
  const run = source.pathname.split('/dashboard/')[0]!;
  const changed = await page.request.post(source.origin + run + '/events/project-credit-review', {
    headers: { origin: source.origin }, data: 'expire',
  });
  expect(changed.status()).toBe(204);
  await expect(panel).toContainText('25 credits for January 2027');
  await button('Create invoice').click();
  await expect(panel).toContainText('Your 25 credits are still selected');
  await expect(heading('Invoice awaiting payment')).toHaveCount(0);
  await link('Review current month').click();
  await expect(panel).toContainText('25 credits for February 2027');
  await expect(panel).toContainText('$12.50 USD');
  await go('project-credits-paused');
  await expect(panel).toContainText('Checkout is paused for this project');
  await expect(button('Create invoice')).toHaveCount(0);
}

export async function projectCreditSubscriptionLayouts(browser: Browser, origin: string, output: string) {
  const widths = [['desktop', 1440], ['tablet', 768], ['compact', 360]] as const;
  const screens = catalog.workflows['9.3']!.screens.filter(id => id.startsWith('project-credits-'));
  await mkdir(output, { recursive: true });
  for (const [mode, width] of widths) {
    const context = await browser.newContext({ viewport: { width: 1600, height: 1100 }, reducedMotion: 'reduce' });
    try {
      const page = await context.newPage();
      for (const theme of ['light', 'dark']) {
        await page.goto(origin + '/viewer#reviewed/project-credits-priorities');
        await page.getByRole('button', { name: 'Expand', exact: true }).click();
        await page.locator('#viewport').selectOption(mode);
        await page.locator('#theme').selectOption(theme);
        for (const screen of screens) {
          await selectScreen(page, screen);
          await expect.poll(() => page.locator('#product').evaluate((frame, id) => {
            const doc = (frame as HTMLIFrameElement).contentDocument;
            if (!doc || !doc.location.pathname.includes('/' + id + '/')) return null;
            return {
              theme: doc.documentElement.dataset.theme,
              width: doc.documentElement.clientWidth,
              overflow: doc.documentElement.scrollWidth - doc.documentElement.clientWidth,
              ready: Boolean(doc.querySelector('[aria-label="Project credit subscription"], [aria-label="Team budget"], [aria-label="Project subscriptions"]')),
            };
          }, screen), { message: screen + ' ' + mode + ' ' + theme }).toEqual({ theme, width, overflow: 0, ready: true });
          if (screen === 'project-credits-review' || screen === 'project-credits-priorities') {
            const preview = await page.locator('#product').getAttribute('src');
            if (!preview) throw new Error('Missing preview URL for ' + screen);
            const capture = await context.newPage();
            await capture.setViewportSize({ width, height: 950 });
            await capture.goto(new URL(preview, origin).href);
            await capture.evaluate(async () => { await document.fonts.ready; });
            await capture.screenshot({ path: output + '/' + screen + '-' + mode + '-' + theme + '.png', fullPage: true });
            await capture.close();
          }
        }
      }
    } finally {
      await context.close();
    }
  }
  return screens.length * widths.length * 2;
}
