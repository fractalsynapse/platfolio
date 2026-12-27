import {expect,type Page} from '@playwright/test';
export async function enrollment(page:Page,go:(id:string)=>Promise<void>) {
  const frame=page.frameLocator('#product');
  const base='dashboard-teams-product-engineering-apps-workbench-environments-staging-app-user-';
  const register=async()=>{
    await frame.locator('#kc-register-form button[type=submit]').click();
    await expect(frame.locator('h1')).toContainText('Verify your email');
    await frame.getByRole('button',{name:'Verify email'}).click();
  };
  await go(base+'first-time-invite-551b01c3');
  await frame.getByRole('link',{name:'Create invited account'}).click();
  await register();
  await expect(frame.locator('main')).toContainText('Join Workbench');
  await frame.getByRole('button',{name:'Accept invitation and open Workbench'}).click();
  await expect(frame.locator('h1')).toContainText('Workbench projects');
  await expect.poll(()=>page.url()).toContain(base+'projects-15b4c3aa');
  await page.reload();
  await expect(frame.locator('h1')).toContainText('Workbench projects');
  await go(base+'invitation-required-4c30b12e');
  await frame.getByRole('link',{name:'Back to Workbench'}).click();
  await frame.getByRole('link',{name:'Sign in'}).click();
  await frame.locator('#kc-login').click();
  await expect(frame.locator('h1')).toContainText('Invitation required');
  await go(base+'public-access-eb92cab6');
  await frame.getByRole('link',{name:'Create Workbench account'}).click();
  await register();
  await expect(frame.locator('h1')).toContainText('Workbench projects');
}
