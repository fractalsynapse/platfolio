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
}
