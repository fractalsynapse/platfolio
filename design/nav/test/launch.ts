import {expect,type Page} from '@playwright/test';
export async function launch(page:Page,go:(id:string)=>Promise<void>) {
  const main=page.frameLocator('#product').locator('main');
  await go('dashboard-teams-fractalsynapse-spokes-new-03e5ec0c');
  await expect(main.locator('select[name=connection] option')).toHaveText(['Railway']);
  await main.getByRole('button',{name:'Review launch'}).click();
  await expect(main).toContainText('Install Platfolio');
  await main.getByRole('button',{name:'Approve and launch'}).click();
  await expect(main.getByRole('heading',{name:'Private workspace ready'})).toBeVisible({timeout:18000});
  await expect(main.getByRole('link',{name:'View private workspace'})).toBeVisible();
  await go('dashboard-teams-fractalsynapse-spokes-studio-sandbox-first-sign-in-d21f5256');
  await expect(main).toContainText('owner@studio.example');
}
