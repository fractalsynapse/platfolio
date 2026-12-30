import {expect,type Page} from '@playwright/test';
export async function services(page:Page,go:(id:string)=>Promise<void>) {
  const main=page.frameLocator('#product').locator('main');
  const click=(name:string)=>main.getByRole('button',{name,exact:true}).click();
  await go('dashboard-teams-product-engineering-apps-workbench-environments-staging-dependencies-request-5c557770');
  await click('Send access request');
  await expect(main).toContainText('Refresh status');
  const frame=page.frames().find(f=>f.url().includes('/preview/'))!;
  const origin=frame.url().split('/dashboard/')[0]!;
  const consumer=frame.url();
  await frame.goto(origin+'/dashboard/teams/northline/apps/northline-identity/environments/production/dependencies?requests=identity&review=workbench');
  await click('Approve Workbench · Staging');
  await expect(main).toContainText(/approved/i);
  await frame.goto(consumer);
  await click('Review and connect');
  await click('Connect service');
  await expect(main.locator('.title-status .status-chip')).toHaveText('Verified',{timeout:17000});
  await main.locator('section').getByRole('link',{name:'Back to Dependencies',exact:true}).click();
  await expect(main).toContainText('Sign-in verified.');
  await expect(main).toContainText('Credential verified in Railway · web');
}
