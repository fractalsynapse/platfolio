import {expect,type Page} from '@playwright/test';
export async function providers(page:Page,go:(id:string)=>Promise<void>) {
  const main=page.frameLocator('#product').locator('main');
  const approve=()=>main.getByRole('button',{name:'Verify access and continue'}).click();
  await go('dashboard-teams-workspace-apps-new-integration-github-import-scope-mismatch-893a3c12');
  const response=page.waitForEvent('framenavigated',frame=>frame.url().includes('?grant=import'));
  await approve();
  await response;
  await expect(main.getByRole('alert')).toContainText('does not match');
  await main.locator('select[name=resource]').selectOption('fractalsynapse/platfolio-starter-web');
  await approve();
  await main.getByRole('button',{name:'Run reviewed build'}).click();
  await expect(main.locator('.title-status .status-chip')).toContainText('Verified',{timeout:18000});
  await expect(main).toContainText('The source commit and image digest match');
}
