import {expect,type Page} from '@playwright/test';
export async function launch(page:Page,go:(id:string)=>Promise<void>) {
  const main=page.frameLocator('#product').locator('main');
  await go('dashboard-teams-fractalsynapse-spokes-new-03e5ec0c');
  await expect(main.locator('select[name=connection] option')).toHaveText(['Railway']);
  await main.getByRole('button',{name:'Review launch'}).click();
  await expect(main).toContainText('Install Platfolio');
  await main.getByRole('button',{name:'Launch workspace'}).click();
  await expect(main.locator('.title-status .status-chip')).toHaveText('Verified',{timeout:18000});
  await go('dashboard-teams-fractalsynapse-spokes-studio-sandbox-first-sign-in-d21f5256');
  await expect(main).toContainText('owner@studio.example');
}
