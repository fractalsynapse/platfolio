import { expect,type Page } from '@playwright/test';
import { attachScreenshot } from './ui-parity/ready.ts';

export async function reports(page:Page,go:(key:string)=>Promise<void>) {
  const product=page.frameLocator('#product');
  const widget=product.frameLocator('[data-dock-app=feedback]');
  await go('dashboard-teams-fractalsynapse-feedback-spoke-retry-ba389b1b');
  await expect(widget.locator('[data-feedback-status]')).toContainText('draft is still here');
  await expect(widget.getByLabel('Message')).toHaveValue(/DNS verification/);
  await widget.getByRole('button',{name:'Send feedback'}).click();
  await expect(widget.locator('[data-feedback-status]')).toHaveText('Feedback sent.');
  await go('dashboard-teams-fractalsynapse-feedback-spoke-thread-4a09f042');
  await expect(widget.locator('[data-feedback-list]')).toContainText('Support:');
  await expect(widget.locator('[data-feedback-submit]')).toBeHidden();
  await widget.getByRole('button',{name:'Review priority credits'}).click();
  const report=widget.locator('[data-feedback-list]');
  const original=await report.locator('h2').innerText();
  const preview=await page.locator('#product').getAttribute('src');
  const [review]=await Promise.all([
    page.context().waitForEvent('page',{timeout:7500}),
    widget.getByRole('link',{name:'Open credit review'}).click(),
  ]);
  try {
    await expect(review).toHaveURL(/\/preview\/[0-9a-f-]+\/dashboard-teams-fractalsynapse-feedback-spoke-thread-4a09f042\/priority-credits\/feedback\/review-dns$/);
    await expect(review.locator('main')).toContainText('Reserve 1 credits for this feedback.');
    await expect(review.locator('main')).toContainText('150 credits available');
    await expect(report).not.toContainText('reserved');
    await review.getByRole('button',{name:'Reserve from Fractal Synapse',exact:true}).click();
    await expect(review.locator('main')).toContainText('Credit review complete');
    await expect(page.locator('#product')).toHaveAttribute('src',preview!);
    await expect(report.locator('h2')).toHaveText(original);
  } finally {
    await review.close();
  }
  await report.getByRole('button',{name:'Back to my feedback'}).click();
  await report.getByRole('button',{name:original,exact:true}).click();
  await expect(report).toContainText('reserved · 1 priority credits');
  await page.reload();
  await expect(widget.locator('[data-feedback-list]')).toContainText('1 priority credits');
  await go('embed-support-platfolio-submit-team-credits-draft-screenshot-full-size-fdc66907');
  await expect(product.locator('[data-capture-preview]')).toBeVisible();
  const zoom=product.locator('[data-zoom-capture]');
  await expect(zoom).toHaveAttribute('aria-pressed','true');
  await expect(product.locator('.capture-image canvas')).toBeVisible();
  await zoom.click();
  await expect(zoom).toHaveAttribute('aria-pressed','false');
  // Reproduce a stalled main-thread encoder without introducing a timer.
  // Only this disposable preview is affected. The dock must send a real PNG.
  await product.locator('.capture-image canvas').evaluate(canvas => {
    Object.defineProperty(canvas, 'toBlob', { value() {} });
  });
  await attachScreenshot(page, product);
}
