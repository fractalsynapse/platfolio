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
  await widget.getByRole('link',{name:'Open credit review'}).click();
  await widget.getByRole('button',{name:'Reserve from Fractal Synapse'}).click();
  await expect(widget.locator('main')).toContainText('Credit review complete');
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
