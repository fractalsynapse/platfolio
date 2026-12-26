import {expect,type Page} from '@playwright/test';
export async function apps(page:Page,go:(id:string)=>Promise<void>) {
  const main=page.frameLocator('#product').locator('main');
  const click=(name:string)=>main.getByRole('button',{name,exact:true}).click();
  await go('dashboard-teams-product-engineering-apps-new-compose-bc64150e');
  await main.locator('input[name=displayName]').fill('Team site');
  await main.locator('select[name=repository]').selectOption({index:1});
  await main.locator('select[name=tag]').selectOption('v0.1.0');
  await click('Inspect Compose');
  await expect(main).toContainText('Team site');
  await go('dashboard-teams-product-engineering-apps-workbench-environments-staging-configuration-invite-app-user-dc775662');
  await click('Send invitation');
  await expect(main).toContainText('guest@studio.example');
  await go('dashboard-teams-product-engineering-apps-workbench-environments-staging-configuration-set-secret-501d1632');
  await main.locator('textarea.secret-entry').fill('example-app-secret');
  await click('Save secret');
  await expect(main).toContainText('Replace');
  await go('dashboard-teams-product-engineering-apps-studio-web-environments-staging-configuration-edit-label-4645460e');
  await click('Review change');
  await click('Apply configuration');
  await expect(main.locator('.title-status .status-chip')).toContainText('Verified',{timeout:18000});
}
