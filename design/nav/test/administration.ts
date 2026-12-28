import {expect,type Page} from '@playwright/test';
export async function administration(page:Page,go:(id:string)=>Promise<void>) {
  const main=page.frameLocator('#product').locator('main');
  const click=(name:string)=>main.getByRole('button',{name,exact:true}).click();
  await go('dashboard-administration-vault-unlock-e67220c1');
  await main.locator('input[name=confirm]').check();
  await click('Unlock and verify');
  await expect(main).toContainText('The vault is open');
  await go('dashboard-teams-fractalsynapse-marketplace-pairings-workspace-access-0f502aed');
  await click('Approve marketplace access');
  await expect(main.getByRole('button',{name:'Approve marketplace access'})).toHaveCount(0);
  await go('dashboard-teams-product-engineering-settings-agent-access-new-api-key-2cbb6848');
  await click('Create API key');
  await expect(main.locator('#new-key')).toContainText('design-only-credential-');
  await main.getByRole('link',{name:'Done'}).click();
  await click('Revoke key');
  await expect(main).toContainText('revoked');
  await expect(main.locator('#new-key')).toHaveCount(0);
  await go('dashboard-teams-product-engineering-settings-agent-access-new-grant-407e57af');
  await click('Review grant');
  await expect(main).toContainText('Authorize agent');
}
