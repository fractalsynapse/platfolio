import { expect, type Page } from '@playwright/test';

export async function decisions(page:Page,go:(id:string)=>Promise<void>) {
  const product=page.frameLocator('#product');
  await go('dashboard-changes-mcp-redeploy-studio-web-staging-member-65e775c6');
  await expect(product.getByText('Only a team owner can approve this request.')).toBeVisible();
  await expect(product.getByRole('button',{name:'Approve redeploy'})).toHaveCount(0);
  await go('dashboard-changes-mcp-redeploy-studio-web-staging-stale-5f764871');
  await expect(product.getByRole('button',{name:'Approve redeploy'})).toBeDisabled();
  await go('dashboard-changes-mcp-redeploy-studio-web-staging-8444ba3f');
  await product.getByRole('button',{name:'Approve redeploy'}).click();
  await expect(product.getByText('Approval recorded for this change.')).toBeVisible();
  await expect(product.getByText('View operation')).toHaveCount(0);
  await go('dashboard-operations-mcp-redeploy-studio-web-staging-blocked-a039a13b');
  await product.getByRole('button',{name:'Retry readiness check'}).click();
  await expect(product.locator('main .title-status .status-chip')).toHaveText('Verified');
  await page.reload();
  await expect(product.locator('main .title-status .status-chip')).toHaveText('Verified');
  await go('dashboard-changes-apply-studio-web-header-label-ac499f0a');
  await product.getByRole('button',{name:'Apply header label to staging'}).click();
  await expect(product.locator('main .title-status .status-chip')).toHaveText('Verified',{timeout:15000});
  await expect(product.getByText('The running header reads Studio Field Log.')).toBeVisible();
  await product.getByRole('link',{name:'View plan'}).click();
  await expect(product.getByRole('link',{name:'View operation'})).toBeVisible();

  await go('app-removal-shared-project-disk-hold');
  await expect(product.getByText('Railway is holding 1 disk for deletion.')).toBeVisible();
  await expect(product.getByText('Review permanent project removal')).toHaveCount(0);

  await go('app-removal-dedicated-project-disk-hold');
  const checkRemoval = product.getByRole('button', { name: 'Check removal again' });
  const retryForm = product.locator('form').filter({ has: checkRemoval });
  const requestKey = retryForm.locator('input[name="requestKey"]');
  const reviewedRequest = await requestKey.inputValue();
  await checkRemoval.click();
  // The hold message is identical on the two receipts. Wait for the new form before opening its disclosure.
  await expect(requestKey).not.toHaveValue(reviewedRequest);
  await expect(product.getByText('Railway is holding 1 disk for deletion.')).toBeVisible();
  await product.getByText('Review permanent project removal', { exact: true }).click();
  const confirmation = product.getByLabel('Type the Railway project name to confirm');
  const remove = product.getByRole('button', { name: 'Permanently remove project', exact: true });
  await confirmation.fill('another-project');
  await remove.click();
  await expect(product.getByRole('alert')).toContainText('Enter the exact Railway project name');
  await confirmation.fill('field-notes');
  await remove.click();
  await expect(product.getByRole('heading', { name: 'Production removed', exact: true })).toBeVisible({ timeout: 20_000 });
  await expect(product.getByText('Railway confirmed the project is absent', { exact: true })).toBeVisible();
}
