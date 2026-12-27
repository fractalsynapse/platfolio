import { expect,type Page } from '@playwright/test';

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
  // Fitting the full-size canvas changes the scroll extent of the nested dock.
  // Confirm the button is in view before using the keyboard, then check
  // both ends of the asynchronous screenshot handoff.
  const attach=product.getByRole('button',{name:'Attach screenshot'});
  await attach.scrollIntoViewIfNeeded();
  await expect(attach).toBeInViewport();
  await attach.focus();
  await expect(attach).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(product.locator('[data-feedback-dock] > [role=status]')).toHaveText('Redacted screenshot ready for your report.');
  await expect(product.locator('[data-capture-preview]')).toBeHidden();
  await expect(widget.locator('[data-feedback-screenshot]')).toBeVisible();
}
